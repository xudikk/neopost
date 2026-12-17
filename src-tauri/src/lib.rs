use base64::Engine;
use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use reqwest::multipart;
use reqwest_cookie_store::{CookieStore, CookieStoreMutex};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

#[derive(Deserialize)]
struct Kv {
    key: String,
    value: String,
}

#[derive(Deserialize)]
struct FormField {
    key: String,
    value: String,
    /// "text" yoki "file" (file bo'lsa value = fayl yo'li)
    #[serde(rename = "type", default)]
    kind: String,
    #[serde(rename = "contentType", default)]
    content_type: String,
}

#[derive(Deserialize)]
#[serde(tag = "mode", rename_all = "lowercase")]
enum Body {
    None,
    Raw { content: String },
    Urlencoded { fields: Vec<Kv> },
    Formdata { fields: Vec<FormField> },
    Binary { path: String },
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct HttpRequest {
    id: String,
    method: String,
    url: String,
    headers: Vec<Kv>,
    body: Body,
    timeout_ms: u64,
    follow_redirects: bool,
    verify_ssl: bool,
    #[serde(default)]
    max_redirects: Option<usize>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct HttpResponse {
    status: u16,
    status_text: String,
    headers: Vec<(String, String)>,
    body: String,
    is_base64: bool,
    content_type: String,
    size: usize,
    headers_size: usize,
    time_ms: u128,
    ttfb_ms: u128,
    download_ms: u128,
    final_url: String,
    http_version: String,
    remote_addr: String,
    sent_body_size: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CookieInfo {
    name: String,
    value: String,
    domain: String,
    path: String,
    expires: String,
    http_only: bool,
    secure: bool,
    host_only: bool,
}

struct AppState {
    cookies: Arc<CookieStoreMutex>,
    running: Mutex<HashMap<String, tokio::task::AbortHandle>>,
}

fn error_chain(e: &dyn std::error::Error) -> String {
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

async fn do_request(cookies: Arc<CookieStoreMutex>, req: HttpRequest) -> Result<HttpResponse, String> {
    let method = reqwest::Method::from_bytes(req.method.trim().to_uppercase().as_bytes())
        .map_err(|_| format!("Invalid method: {}", req.method))?;

    let mut builder = reqwest::Client::builder()
        .cookie_provider(cookies)
        .danger_accept_invalid_certs(!req.verify_ssl)
        .redirect(if req.follow_redirects {
            reqwest::redirect::Policy::limited(req.max_redirects.unwrap_or(10))
        } else {
            reqwest::redirect::Policy::none()
        });
    if req.timeout_ms > 0 {
        builder = builder.timeout(Duration::from_millis(req.timeout_ms));
    }
    let client = builder.build().map_err(|e| error_chain(&e))?;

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
    rb = match req.body {
        Body::None => rb,
        Body::Raw { content } => {
            sent_body_size = content.len();
            rb.body(content)
        }
        Body::Urlencoded { fields } => {
            let pairs: Vec<(String, String)> =
                fields.into_iter().map(|f| (f.key, f.value)).collect();
            rb.form(&pairs)
        }
        Body::Formdata { fields } => {
            let mut form = multipart::Form::new();
            for f in fields {
                if f.kind == "file" {
                    let path = std::path::Path::new(&f.value);
                    let bytes = std::fs::read(path)
                        .map_err(|e| format!("Could not read file ({}): {e}", f.value))?;
                    sent_body_size += bytes.len();
                    let name = path
                        .file_name()
                        .map(|n| n.to_string_lossy().to_string())
                        .unwrap_or_else(|| "file".into());
                    let mut part = multipart::Part::bytes(bytes).file_name(name);
                    if !f.content_type.is_empty() {
                        part = part.mime_str(&f.content_type).map_err(|e| e.to_string())?;
                    }
                    form = form.part(f.key, part);
                } else {
                    sent_body_size += f.value.len();
                    let mut part = multipart::Part::text(f.value);
                    if !f.content_type.is_empty() {
                        part = part.mime_str(&f.content_type).map_err(|e| e.to_string())?;
                    }
                    form = form.part(f.key, part);
                }
            }
            rb.multipart(form)
        }
        Body::Binary { path } => {
            let bytes = std::fs::read(&path)
                .map_err(|e| format!("Could not read file ({path}): {e}"))?;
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

    let (body, is_base64) = match std::str::from_utf8(&bytes) {
        Ok(s) if looks_textual(&content_type) || content_type.is_empty() || !s.contains('\0') => {
            (s.to_string(), false)
        }
        Err(_) if looks_textual(&content_type) => (String::from_utf8_lossy(&bytes).to_string(), false),
        _ => (base64::engine::general_purpose::STANDARD.encode(&bytes), true),
    };

    Ok(HttpResponse {
        status: status.as_u16(),
        status_text: status.canonical_reason().unwrap_or("").to_string(),
        headers,
        body,
        is_base64,
        content_type,
        size: bytes.len(),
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

#[tauri::command]
async fn send_request(
    state: tauri::State<'_, AppState>,
    req: HttpRequest,
) -> Result<HttpResponse, String> {
    let id = req.id.clone();
    let cookies = state.cookies.clone();
    let task = tokio::spawn(do_request(cookies, req));
    if let Ok(mut m) = state.running.lock() {
        m.insert(id.clone(), task.abort_handle());
    }
    let res = task.await;
    if let Ok(mut m) = state.running.lock() {
        m.remove(&id);
    }
    match res {
        Ok(r) => r,
        Err(e) if e.is_cancelled() => Err("Request cancelled".into()),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
fn cancel_request(state: tauri::State<'_, AppState>, id: String) {
    if let Ok(mut m) = state.running.lock() {
        if let Some(h) = m.remove(&id) {
            h.abort();
        }
    }
}

#[tauri::command]
fn cookies_list(state: tauri::State<'_, AppState>) -> Vec<CookieInfo> {
    let store = state.cookies.lock().unwrap();
    store
        .iter_unexpired()
        .map(|c| {
            let (domain, host_only) = match &c.domain {
                cookie_store::CookieDomain::HostOnly(d) => (d.clone(), true),
                cookie_store::CookieDomain::Suffix(d) => (d.clone(), false),
                _ => (String::new(), true),
            };
            let expires = match &c.expires {
                cookie_store::CookieExpiration::AtUtc(t) => t.to_string(),
                _ => "Session".to_string(),
            };
            CookieInfo {
                name: c.name().to_string(),
                value: c.value().to_string(),
                domain,
                path: String::from(&c.path as &str),
                expires,
                http_only: c.http_only().unwrap_or(false),
                secure: c.secure().unwrap_or(false),
                host_only,
            }
        })
        .collect()
}

#[tauri::command]
fn cookie_set(state: tauri::State<'_, AppState>, url: String, raw: String) -> Result<(), String> {
    let url = url::Url::parse(&url).map_err(|e| e.to_string())?;
    let mut store = state.cookies.lock().unwrap();
    store.parse(&raw, &url).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn cookie_delete(state: tauri::State<'_, AppState>, domain: String, path: String, name: String) {
    let mut store = state.cookies.lock().unwrap();
    store.remove(&domain, &path, &name);
}

#[tauri::command]
fn cookies_clear(state: tauri::State<'_, AppState>, domain: Option<String>) {
    let mut store = state.cookies.lock().unwrap();
    match domain {
        None => store.clear(),
        Some(d) => {
            let keys: Vec<(String, String, String)> = store
                .iter_any()
                .filter(|c| match &c.domain {
                    cookie_store::CookieDomain::HostOnly(x) | cookie_store::CookieDomain::Suffix(x) => x == &d,
                    _ => false,
                })
                .map(|c| (d.clone(), String::from(&c.path as &str), c.name().to_string()))
                .collect();
            for (dd, p, n) in keys {
                store.remove(&dd, &p, &n);
            }
        }
    }
}

#[tauri::command]
async fn pick_file(json_only: bool) -> Option<String> {
    let mut d = rfd::AsyncFileDialog::new();
    if json_only {
        d = d.add_filter("JSON / CSV", &["json", "csv"]);
    }
    d.pick_file()
        .await
        .map(|f| f.path().to_string_lossy().to_string())
}

#[tauri::command]
async fn save_file_dialog(default_name: String) -> Option<String> {
    rfd::AsyncFileDialog::new()
        .set_file_name(&default_name)
        .save_file()
        .await
        .map(|f| f.path().to_string_lossy().to_string())
}

#[tauri::command]
async fn read_text_file(path: String) -> Result<String, String> {
    std::fs::read_to_string(&path).map_err(|e| e.to_string())
}

#[tauri::command]
async fn write_file(path: String, contents: String, is_base64: bool) -> Result<(), String> {
    let data = if is_base64 {
        base64::engine::general_purpose::STANDARD
            .decode(contents)
            .map_err(|e| e.to_string())?
    } else {
        contents.into_bytes()
    };
    std::fs::write(&path, data).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(AppState {
            cookies: Arc::new(CookieStoreMutex::new(CookieStore::default())),
            running: Mutex::new(HashMap::new()),
        })
        .invoke_handler(tauri::generate_handler![
            send_request,
            cancel_request,
            cookies_list,
            cookie_set,
            cookie_delete,
            cookies_clear,
            pick_file,
            save_file_dialog,
            read_text_file,
            write_file
        ])
        .run(tauri::generate_context!())
        .expect("NeoPost failed to start");
}
