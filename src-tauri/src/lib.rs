use base64::Engine;
use reqwest::cookie::Jar;
use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use reqwest::multipart;
use serde::{Deserialize, Serialize};
use std::sync::Arc;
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
    method: String,
    url: String,
    headers: Vec<Kv>,
    body: Body,
    timeout_ms: u64,
    follow_redirects: bool,
    verify_ssl: bool,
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
    final_url: String,
    http_version: String,
}

/// Ilova davomida cookie'lar saqlanib turadi (sessiyaga asoslangan login uchun).
struct AppState {
    jar: std::sync::Mutex<Arc<Jar>>,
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
}

#[tauri::command]
async fn send_request(
    state: tauri::State<'_, AppState>,
    req: HttpRequest,
) -> Result<HttpResponse, String> {
    let method = reqwest::Method::from_bytes(req.method.trim().to_uppercase().as_bytes())
        .map_err(|_| format!("Noto'g'ri method: {}", req.method))?;

    let mut builder = reqwest::Client::builder()
        .cookie_provider(state.jar.lock().map_err(|e| e.to_string())?.clone())
        .user_agent(concat!("Kuryer/", env!("CARGO_PKG_VERSION")))
        .danger_accept_invalid_certs(!req.verify_ssl)
        .redirect(if req.follow_redirects {
            reqwest::redirect::Policy::limited(10)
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
            .map_err(|_| format!("Noto'g'ri header nomi: {key}"))?;
        let value = HeaderValue::from_str(h.value.trim())
            .map_err(|_| format!("Noto'g'ri header qiymati: {key}"))?;
        headers.append(name, value);
    }
    if !headers.contains_key("accept") {
        headers.insert("accept", HeaderValue::from_static("*/*"));
    }

    let mut rb = client.request(method, req.url.trim()).headers(headers);
    rb = match req.body {
        Body::None => rb,
        Body::Raw { content } => rb.body(content),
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
                        .map_err(|e| format!("Faylni o'qib bo'lmadi ({}): {e}", f.value))?;
                    let name = path
                        .file_name()
                        .map(|n| n.to_string_lossy().to_string())
                        .unwrap_or_else(|| "file".into());
                    form = form.part(f.key, multipart::Part::bytes(bytes).file_name(name));
                } else {
                    form = form.text(f.key, f.value);
                }
            }
            rb.multipart(form)
        }
        Body::Binary { path } => {
            let bytes = std::fs::read(&path)
                .map_err(|e| format!("Faylni o'qib bo'lmadi ({path}): {e}"))?;
            rb.body(bytes)
        }
    };

    let started = Instant::now();
    let resp = rb.send().await.map_err(|e| error_chain(&e))?;
    let status = resp.status();
    let http_version = format!("{:?}", resp.version());
    let final_url = resp.url().to_string();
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

    let (body, is_base64) = if looks_textual(&content_type) || content_type.is_empty() {
        match std::str::from_utf8(&bytes) {
            Ok(s) => (s.to_string(), false),
            Err(_) if looks_textual(&content_type) => {
                (String::from_utf8_lossy(&bytes).to_string(), false)
            }
            Err(_) => (base64::engine::general_purpose::STANDARD.encode(&bytes), true),
        }
    } else {
        (base64::engine::general_purpose::STANDARD.encode(&bytes), true)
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
        final_url,
        http_version,
    })
}

#[tauri::command]
async fn pick_file(json_only: bool) -> Option<String> {
    let mut d = rfd::AsyncFileDialog::new();
    if json_only {
        d = d.add_filter("JSON", &["json"]);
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

#[tauri::command]
fn clear_cookies(state: tauri::State<'_, AppState>) {
    if let Ok(mut jar) = state.jar.lock() {
        *jar = Arc::new(Jar::default());
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(AppState {
            jar: std::sync::Mutex::new(Arc::new(Jar::default())),
        })
        .invoke_handler(tauri::generate_handler![
            send_request,
            pick_file,
            save_file_dialog,
            read_text_file,
            write_file,
            clear_cookies
        ])
        .run(tauri::generate_context!())
        .expect("Kuryer ishga tushmadi");
}
