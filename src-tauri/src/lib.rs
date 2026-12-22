mod net;
mod storage;

use base64::Engine;
use net::{do_request, Clients, HttpRequest, HttpResponse};
use reqwest_cookie_store::{CookieStore, CookieStoreMutex};
use serde::Serialize;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use storage::{Loaded, Storage};
use tauri::{Emitter, Manager};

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
    clients: Arc<Clients>,
    storage: Arc<Storage>,
    /// Oxirgi yozilgan cookie'lar: o'zgarmagan bo'lsa diskka tegilmaydi
    saved_cookies: Arc<Mutex<Vec<u8>>>,
    running: Mutex<HashMap<String, tokio::task::AbortHandle>>,
    closing: AtomicBool,
}

impl AppState {
    fn new(storage: Storage) -> Self {
        let raw = storage.read("cookies.json").unwrap_or_default();
        let store = cookie_store::serde::json::load_all(raw.as_slice()).unwrap_or_else(|_| CookieStore::default());
        let cookies = Arc::new(CookieStoreMutex::new(store));
        Self {
            clients: Arc::new(Clients::new(cookies.clone())),
            cookies,
            storage: Arc::new(storage),
            saved_cookies: Arc::new(Mutex::new(raw)),
            running: Mutex::new(HashMap::new()),
            closing: AtomicBool::new(false),
        }
    }

    fn persist_cookies(&self) {
        let (cookies, storage, saved) =
            (self.cookies.clone(), self.storage.clone(), self.saved_cookies.clone());
        tauri::async_runtime::spawn_blocking(move || {
            let mut last = saved.lock().unwrap_or_else(|e| e.into_inner());
            let mut buf = Vec::new();
            {
                let store = cookies.lock().unwrap_or_else(|e| e.into_inner());
                if cookie_store::serde::json::save_incl_expired_and_nonpersistent(&store, &mut buf).is_err() {
                    return;
                }
            }
            if *last != buf && storage.save("cookies.json", &buf).is_ok() {
                *last = buf;
            }
        });
    }
}

#[tauri::command]
async fn send_request(
    state: tauri::State<'_, AppState>,
    req: HttpRequest,
) -> Result<HttpResponse, String> {
    let id = req.id.clone();
    let clients = state.clients.clone();
    let task = tokio::spawn(async move { do_request(&clients, req).await });
    if let Ok(mut m) = state.running.lock() {
        m.insert(id.clone(), task.abort_handle());
    }
    let res = task.await;
    if let Ok(mut m) = state.running.lock() {
        m.remove(&id);
    }
    state.persist_cookies();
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
async fn state_load(state: tauri::State<'_, AppState>) -> Result<Loaded, String> {
    state.storage.load_state()
}

#[tauri::command]
async fn state_save(state: tauri::State<'_, AppState>, data: String) -> Result<(), String> {
    state.storage.save("state.json", data.as_bytes())
}

#[tauri::command]
fn exit_app(app: tauri::AppHandle) {
    app.exit(0);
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
    drop(store);
    state.persist_cookies();
    Ok(())
}

#[tauri::command]
fn cookie_delete(state: tauri::State<'_, AppState>, domain: String, path: String, name: String) {
    let mut store = state.cookies.lock().unwrap();
    store.remove(&domain, &path, &name);
    drop(store);
    state.persist_cookies();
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
    drop(store);
    state.persist_cookies();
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
        // Ikkinchi nusxa bir xil state.json ustiga yozmasin: mavjud oynani oldinga chiqaramiz
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .setup(|app| {
            let dir = match std::env::var_os("NEOPOST_DATA_DIR") {
                Some(d) => d.into(),
                None => app.path().app_data_dir()?,
            };
            app.manage(AppState::new(Storage::new(dir)));
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let state = window.state::<AppState>();
                if state.closing.swap(true, Ordering::SeqCst) {
                    return;
                }
                // Interfeys oxirgi o'zgarishlarni saqlab, exit_app chaqiradi.
                // Javob bermasa (muzlagan bo'lsa) baribir yopamiz.
                api.prevent_close();
                let _ = window.hide();
                let _ = window.emit("app-closing", ());
                let app = window.app_handle().clone();
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_secs(4));
                    app.exit(0);
                });
            }
        })
        .invoke_handler(tauri::generate_handler![
            send_request,
            cancel_request,
            state_load,
            state_save,
            exit_app,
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
