//! HTTP so'rovlar: klientlar keshi (keep-alive), cookie, body va kodirovkalar.
use base64::Engine;
use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use reqwest::multipart;
use reqwest_cookie_store::CookieStoreMutex;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

#[derive(Deserialize)]
pub struct Kv {
    pub key: String,
    pub value: String,
}

#[derive(Deserialize)]
pub struct FormField {
    pub key: String,
    pub value: String,
    /// "text" yoki "file" (file bo'lsa value = fayl yo'li)
    #[serde(rename = "type", default)]
    pub kind: String,
    #[serde(rename = "contentType", default)]
    pub content_type: String,
}

#[derive(Deserialize)]
#[serde(tag = "mode", rename_all = "lowercase")]
pub enum Body {
    None,
    Raw { content: String },
    Urlencoded { fields: Vec<Kv> },
    Formdata { fields: Vec<FormField> },
    Binary { path: String },
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpRequest {
    pub id: String,
    pub method: String,
    pub url: String,
    pub headers: Vec<Kv>,
    pub body: Body,
    pub timeout_ms: u64,
    pub follow_redirects: bool,
    pub verify_ssl: bool,
    #[serde(default)]
    pub max_redirects: Option<usize>,
    /// Bo'sh bo'lsa — tizim proksisi
    #[serde(default)]
    pub proxy: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpResponse {
    pub status: u16,
    pub status_text: String,
    pub headers: Vec<(String, String)>,
    pub body: String,
    pub is_base64: bool,
    pub content_type: String,
    pub size: usize,
    pub headers_size: usize,
    pub time_ms: u128,
    pub ttfb_ms: u128,
    pub download_ms: u128,
    pub final_url: String,
    pub http_version: String,
    pub remote_addr: String,
    pub sent_body_size: usize,
}

/// Bir xil sozlamali so'rovlar bitta klientni ishlatadi: ulanish va TLS sessiyasi qayta
/// ishlatiladi, har safar noldan ochilmaydi.
#[derive(Clone, PartialEq, Eq, Hash)]
struct ClientKey {
    verify_ssl: bool,
    /// None — redirect'ga ergashilmaydi
    redirects: Option<usize>,
    proxy: String,
}

pub struct Clients {
    cookies: Arc<CookieStoreMutex>,
    cache: Mutex<HashMap<ClientKey, reqwest::Client>>,
}

impl Clients {
    pub fn new(cookies: Arc<CookieStoreMutex>) -> Self {
        Self { cookies, cache: Mutex::new(HashMap::new()) }
    }

    fn get(&self, req: &HttpRequest) -> Result<reqwest::Client, String> {
        let key = ClientKey {
            verify_ssl: req.verify_ssl,
            redirects: req.follow_redirects.then(|| req.max_redirects.unwrap_or(10)),
            proxy: req.proxy.trim().to_string(),
        };
        let mut cache = self.cache.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(c) = cache.get(&key) {
            return Ok(c.clone());
        }
        let client = build_client(self.cookies.clone(), &key)?;
        if cache.len() >= 8 {
            cache.clear();
        }
        cache.insert(key, client.clone());
        Ok(client)
    }
}

fn build_client(cookies: Arc<CookieStoreMutex>, key: &ClientKey) -> Result<reqwest::Client, String> {
    // Windows "localhost" uchun avval ::1 ni beradi; server faqat 127.0.0.1 da tinglasa
    // (Django, Flask...) har bir ulanish ~300 ms kutadi. Shuning uchun IPv4 ni birinchi qo'yamiz.
    let localhost = [
        SocketAddr::new(IpAddr::V4(Ipv4Addr::LOCALHOST), 0),
        SocketAddr::new(IpAddr::V6(Ipv6Addr::LOCALHOST), 0),
    ];
    let mut b = reqwest::Client::builder()
        .cookie_provider(cookies)
        .danger_accept_invalid_certs(!key.verify_ssl)
        .resolve_to_addrs("localhost", &localhost)
        .pool_idle_timeout(Duration::from_secs(60))
        .redirect(match key.redirects {
            Some(n) => reqwest::redirect::Policy::limited(n),
            None => reqwest::redirect::Policy::none(),
        });
    if !key.proxy.is_empty() {
        let proxy = reqwest::Proxy::all(&key.proxy)
            .map_err(|e| format!("Invalid proxy URL ({}): {}", key.proxy, error_chain(&e)))?
            .no_proxy(reqwest::NoProxy::from_string("localhost,127.0.0.1,::1"));
        b = b.proxy(proxy);
    }
    b.build().map_err(|e| error_chain(&e))
}

pub fn error_chain(e: &dyn std::error::Error) -> String {
    let mut msg = e.to_string();
    let mut src = e.source();
    while let Some(s) = src {
        let t = s.to_string();
        if !msg.contains(&t) {
            msg.push_str(": ");
            msg.push_str(&t);
        }
        src = s.source();
    }
    msg
}

fn looks_textual(ct: &str) -> bool {
    let ct = ct.to_ascii_lowercase();
    ct.starts_with("text/")
        || ct.contains("json")
        || ct.contains("xml")
        || ct.contains("javascript")
        || ct.contains("x-www-form-urlencoded")
        || ct.contains("graphql")
        || ct.contains("yaml")
        || ct.contains("csv")
}

fn charset_label(s: &str) -> Option<String> {
    let low = s.to_ascii_lowercase();
    let rest = &low[low.find("charset=")? + 8..];
    let label: String = rest
        .trim_start_matches(['"', '\'', ' '])
        .chars()
        .take_while(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | ':' | '.'))
        .collect();
    (!label.is_empty()).then_some(label)
}

/// Javob tanasini matnga aylantiradi; ikkilik bo'lsa base64. Kodirovka Content-Type'dan,
/// u yerda bo'lmasa HTML/XML boshidagi `charset=` dan olinadi (masalan windows-1251).
fn decode_body(bytes: Vec<u8>, content_type: &str) -> (String, bool) {
    let textual = looks_textual(content_type);
    let from_header = charset_label(content_type);
    if textual || from_header.is_some() {
        if let Some(enc) = from_header.and_then(|l| encoding_rs::Encoding::for_label(l.as_bytes())) {
            if enc != encoding_rs::UTF_8 {
                return (enc.decode(&bytes).0.into_owned(), false);
            }
        }
    }
    let bytes = match String::from_utf8(bytes) {
        Ok(s) if textual || content_type.is_empty() || !s.contains('\0') => return (s, false),
        Ok(s) => s.into_bytes(),
        Err(e) => e.into_bytes(),
    };
    if textual {
        let head = String::from_utf8_lossy(&bytes[..bytes.len().min(1024)]).into_owned();
        let enc = charset_label(&head)
            .and_then(|l| encoding_rs::Encoding::for_label(l.as_bytes()))
            .unwrap_or(encoding_rs::UTF_8);
        return (enc.decode(&bytes).0.into_owned(), false);
    }
    (base64::engine::general_purpose::STANDARD.encode(&bytes), true)
}

async fn read_file(path: &str) -> Result<Vec<u8>, String> {
    let p = path.to_string();
    tokio::task::spawn_blocking(move || {
        std::fs::read(&p).map_err(|e| format!("Could not read file ({p}): {e}"))
    })
    .await
    .map_err(|e| e.to_string())?
}

pub async fn do_request(clients: &Clients, req: HttpRequest) -> Result<HttpResponse, String> {
    let method = reqwest::Method::from_bytes(req.method.trim().to_uppercase().as_bytes())
        .map_err(|_| format!("Invalid method: {}", req.method))?;
    let client = clients.get(&req)?;

    let mut headers = HeaderMap::new();
    for h in &req.headers {
        let key = h.key.trim();
        if key.is_empty() {
            continue;
        }
        let name = HeaderName::from_bytes(key.as_bytes())
            .map_err(|_| format!("Invalid header name: {key}"))?;
        let value = HeaderValue::from_str(h.value.trim())
            .map_err(|_| format!("Invalid header value for: {key}"))?;
        headers.append(name, value);
    }

    let mut sent_body_size = 0usize;
    let mut rb = client.request(method, req.url.trim()).headers(headers);
    if req.timeout_ms > 0 {
        rb = rb.timeout(Duration::from_millis(req.timeout_ms));
    }
    rb = match req.body {
        Body::None => rb,
        Body::Raw { content } => {
            sent_body_size = content.len();
            rb.body(content)
        }
        Body::Urlencoded { fields } => {
            let mut ser = url::form_urlencoded::Serializer::new(String::new());
            for f in &fields {
                ser.append_pair(&f.key, &f.value);
            }
            sent_body_size = ser.finish().len();
            let pairs: Vec<(String, String)> =
                fields.into_iter().map(|f| (f.key, f.value)).collect();
            rb.form(&pairs)
        }
        Body::Formdata { fields } => {
            let mut form = multipart::Form::new();
            for f in fields {
                let mut part = if f.kind == "file" {
                    let bytes = read_file(&f.value).await?;
                    sent_body_size += bytes.len();
                    let name = std::path::Path::new(&f.value)
                        .file_name()
                        .map(|n| n.to_string_lossy().to_string())
                        .unwrap_or_else(|| "file".into());
                    multipart::Part::bytes(bytes).file_name(name)
                } else {
                    sent_body_size += f.value.len();
                    multipart::Part::text(f.value)
                };
                if !f.content_type.is_empty() {
                    part = part.mime_str(&f.content_type).map_err(|e| e.to_string())?;
                }
                form = form.part(f.key, part);
            }
            rb.multipart(form)
        }
        Body::Binary { path } => {
            let bytes = read_file(&path).await?;
            sent_body_size = bytes.len();
            rb.body(bytes)
        }
    };

    let started = Instant::now();
    let resp = rb.send().await.map_err(|e| error_chain(&e))?;
    let ttfb_ms = started.elapsed().as_millis();
    let status = resp.status();
    let http_version = match resp.version() {
        reqwest::Version::HTTP_09 => "HTTP/0.9",
        reqwest::Version::HTTP_10 => "HTTP/1.0",
        reqwest::Version::HTTP_11 => "HTTP/1.1",
        reqwest::Version::HTTP_2 => "HTTP/2",
        reqwest::Version::HTTP_3 => "HTTP/3",
        _ => "HTTP",
    }
    .to_string();
    let final_url = resp.url().to_string();
    let remote_addr = resp.remote_addr().map(|a| a.to_string()).unwrap_or_default();
    let mut headers_size = 0usize;
    let headers: Vec<(String, String)> = resp
        .headers()
        .iter()
        .map(|(k, v)| {
            let v = String::from_utf8_lossy(v.as_bytes()).to_string();
            headers_size += k.as_str().len() + v.len() + 4;
            (k.as_str().to_string(), v)
        })
        .collect();
    let content_type = resp
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();
    let bytes = resp.bytes().await.map_err(|e| error_chain(&e))?;
    let time_ms = started.elapsed().as_millis();
    let size = bytes.len();
    let (body, is_base64) = decode_body(bytes.into(), &content_type);

    Ok(HttpResponse {
        status: status.as_u16(),
        status_text: status.canonical_reason().unwrap_or("").to_string(),
        headers,
        body,
        is_base64,
        content_type,
        size,
        headers_size,
        time_ms,
        ttfb_ms,
        download_ms: time_ms.saturating_sub(ttfb_ms),
        final_url,
        http_version,
        remote_addr,
        sent_body_size,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::atomic::{AtomicUsize, Ordering};

    fn clients() -> Clients {
        Clients::new(Arc::new(CookieStoreMutex::new(Default::default())))
    }
    fn get(url: String) -> HttpRequest {
        HttpRequest {
            id: "t".into(), method: "GET".into(), url, headers: vec![], body: Body::None,
            timeout_ms: 5000, follow_redirects: true, verify_ssl: true, max_redirects: None, proxy: String::new(),
        }
    }
    /// Faqat 127.0.0.1 da tinglaydigan keep-alive server; qabul qilingan ulanishlar sonini beradi
    fn server(head: &'static str, body: &'static [u8]) -> (u16, Arc<AtomicUsize>) {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        let n = Arc::new(AtomicUsize::new(0));
        let n2 = n.clone();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let mut s = s.unwrap();
                n2.fetch_add(1, Ordering::SeqCst);
                std::thread::spawn(move || {
                    let mut buf = [0u8; 4096];
                    while let Ok(k) = s.read(&mut buf) {
                        if k == 0 { break; }
                        let h = format!("HTTP/1.1 200 OK\r\n{head}Content-Length: {}\r\n\r\n", body.len());
                        if s.write_all(h.as_bytes()).and_then(|_| s.write_all(body)).is_err() { break; }
                    }
                });
            }
        });
        (port, n)
    }

    #[tokio::test]
    async fn reuses_connection() {
        let (port, n) = server("Content-Type: application/json\r\n", b"{}");
        let c = clients();
        for _ in 0..5 {
            do_request(&c, get(format!("http://127.0.0.1:{port}/"))).await.unwrap();
        }
        assert_eq!(n.load(Ordering::SeqCst), 1);
    }

    #[tokio::test]
    async fn localhost_prefers_ipv4() {
        let (port, _) = server("", b"ok");
        let r = do_request(&clients(), get(format!("http://localhost:{port}/"))).await.unwrap();
        assert_eq!(r.body, "ok");
        assert!(r.ttfb_ms < 200, "localhost sekin: {} ms", r.ttfb_ms);
    }

    #[tokio::test]
    async fn sends_stored_cookies() {
        let (port, _) = server("Set-Cookie: sid=1; Path=/\r\n", b"ok");
        let store = Arc::new(CookieStoreMutex::new(Default::default()));
        let c = Clients::new(store.clone());
        do_request(&c, get(format!("http://127.0.0.1:{port}/"))).await.unwrap();
        assert_eq!(store.lock().unwrap().iter_any().count(), 1);
    }

    #[test]
    fn decodes_charsets() {
        let cp1251 = vec![0xCF, 0xF0, 0xE8, 0xE2, 0xE5, 0xF2];
        assert_eq!(decode_body(cp1251.clone(), "text/html; charset=windows-1251"), ("Привет".into(), false));
        let mut html = b"<meta charset=\"windows-1251\">".to_vec();
        html.extend(&cp1251);
        assert!(decode_body(html, "text/html").0.ends_with("Привет"));
        assert_eq!(decode_body("o‘zbek".as_bytes().to_vec(), "application/json").0, "o‘zbek");
        assert!(decode_body(vec![0x89, 0x50, 0, 0xff], "image/png").1);
        assert_eq!(decode_body(b"oddiy".to_vec(), "application/octet-stream"), ("oddiy".into(), false));
    }

    #[tokio::test]
    async fn bad_proxy_is_reported() {
        let mut r = get("http://example.com/".into());
        r.proxy = "http://".into();
        assert!(do_request(&clients(), r).await.err().unwrap().contains("proxy"));
    }
}
