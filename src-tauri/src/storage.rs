//! Holatni diskda saqlash: atomar yozish (tmp + rename) va zaxira nusxadan tiklash.
use serde::Serialize;
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub struct Storage {
    dir: PathBuf,
    lock: Mutex<()>,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Loaded {
    pub data: Option<String>,
    /// Asosiy fayl buzilgan bo'lib, zaxiradan tiklandi
    pub recovered: bool,
}

impl Storage {
    pub fn new(dir: PathBuf) -> Self {
        Self { dir, lock: Mutex::new(()) }
    }
    fn file(&self, name: &str) -> PathBuf {
        self.dir.join(name)
    }

    /// Fayl yo'q bo'lsa `data: None`. O'qib bo'lmasa xato qaytadi — "ma'lumot yo'q" deb
    /// hisoblansa, keyingi saqlash foydalanuvchi ma'lumotini ustidan yozib yuborardi.
    pub fn load_state(&self) -> Result<Loaded, String> {
        let _g = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        let main = self.file("state.json");
        let bak = self.file("state.bak.json");
        let existed = main.exists();
        if let Some(s) = read_json(&main)? {
            let _ = fs::copy(&main, &bak);
            return Ok(Loaded { data: Some(s), recovered: false });
        }
        if existed {
            let ts = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_secs())
                .unwrap_or(0);
            let _ = fs::rename(&main, self.file(&format!("state.corrupt-{ts}.json")));
        }
        let data = read_json(&bak)?;
        Ok(Loaded { recovered: data.is_some(), data })
    }

    pub fn save(&self, name: &str, contents: &[u8]) -> Result<(), String> {
        let _g = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        write_atomic(&self.file(name), contents)
            .map_err(|e| format!("{}: {e}", self.file(name).display()))
    }

    pub fn read(&self, name: &str) -> Option<Vec<u8>> {
        fs::read(self.file(name)).ok()
    }
}

/// Ok(None) — fayl yo'q yoki ichidagi JSON buzilgan
fn read_json(path: &Path) -> Result<Option<String>, String> {
    let bytes = match fs::read(path) {
        Ok(b) => b,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(format!("{}: {e}", path.display())),
    };
    let Ok(s) = String::from_utf8(bytes) else { return Ok(None) };
    Ok(serde_json::from_str::<serde::de::IgnoredAny>(&s).is_ok().then_some(s))
}

fn write_atomic(path: &Path, contents: &[u8]) -> io::Result<()> {
    if let Some(d) = path.parent() {
        fs::create_dir_all(d)?;
    }
    let tmp = path.with_extension("tmp");
    let mut f = fs::File::create(&tmp)?;
    f.write_all(contents)?;
    f.sync_all()?;
    drop(f);
    fs::rename(&tmp, path)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> Storage {
        let d = std::env::temp_dir().join(format!("neopost-test-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        Storage::new(d)
    }

    #[test]
    fn roundtrip_and_empty() {
        let s = temp("rt");
        assert!(s.load_state().unwrap().data.is_none());
        s.save("state.json", br#"{"a":1}"#).unwrap();
        s.save("state.json", br#"{"a":2}"#).unwrap();
        assert_eq!(s.load_state().unwrap().data.unwrap(), r#"{"a":2}"#);
        fs::remove_dir_all(&s.dir).unwrap();
    }

    #[test]
    fn recovers_from_corruption() {
        let s = temp("bad");
        s.save("state.json", br#"{"ok":true}"#).unwrap();
        s.load_state().unwrap(); // zaxira yaratiladi
        fs::write(s.file("state.json"), "{\"ok\":tr").unwrap();
        let l = s.load_state().unwrap();
        assert!(l.recovered);
        assert_eq!(l.data.unwrap(), r#"{"ok":true}"#);
        assert!(fs::read_dir(&s.dir).unwrap().any(|e| e.unwrap().file_name().to_string_lossy().contains("corrupt")));
        fs::remove_dir_all(&s.dir).unwrap();
    }
}
