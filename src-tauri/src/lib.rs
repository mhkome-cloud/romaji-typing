use serde::Serialize;
use std::fs;
use std::path::PathBuf;

#[derive(Serialize)]
struct ExternalWordSetFile {
    name: String,
    ext: String,
    content: String,
}

fn exe_dir() -> Option<PathBuf> {
    let exe_path = std::env::current_exe().ok()?;
    exe_path.parent().map(|p| p.to_path_buf())
}

fn wordsets_dir() -> Option<PathBuf> {
    Some(exe_dir()?.join("wordsets"))
}

fn sanitize_wordset_name(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("セット名を入力してください".to_string());
    }
    let forbidden = ['\\', '/', ':', '*', '?', '"', '<', '>', '|'];
    if trimmed.chars().any(|c| forbidden.contains(&c)) || trimmed.contains("..") {
        return Err("ファイル名に使えない記号が含まれています".to_string());
    }
    Ok(trimmed.to_string())
}

#[tauri::command]
fn is_editor_launch() -> bool {
    std::env::args().any(|a| a == "--editor")
}

#[tauri::command]
fn get_wordsets_dir() -> String {
    wordsets_dir()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_default()
}

#[tauri::command]
fn load_external_wordsets() -> Vec<ExternalWordSetFile> {
    let Some(dir) = wordsets_dir() else {
        return Vec::new();
    };
    if !dir.exists() {
        let _ = fs::create_dir_all(&dir);
        return Vec::new();
    }

    let mut entries: Vec<(String, String, PathBuf)> = Vec::new();
    if let Ok(read_dir) = fs::read_dir(&dir) {
        for entry in read_dir.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let ext = path
                .extension()
                .and_then(|e| e.to_str())
                .map(|s| s.to_lowercase())
                .unwrap_or_default();
            if ext != "csv" && ext != "txt" && ext != "json" {
                continue;
            }
            let stem = path
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or_default()
                .to_string();
            if stem.is_empty() || stem.eq_ignore_ascii_case("readme") {
                continue;
            }
            entries.push((stem, ext, path));
        }
    }

    entries.sort_by(|a, b| a.0.cmp(&b.0));

    let mut result = Vec::new();
    for (name, ext, path) in entries {
        if let Ok(content) = fs::read_to_string(&path) {
            result.push(ExternalWordSetFile { name, ext, content });
        }
    }
    result
}

#[tauri::command]
fn save_external_wordset(name: String, content: String) -> Result<String, String> {
    let safe_name = sanitize_wordset_name(&name)?;
    let dir = wordsets_dir().ok_or_else(|| "保存先フォルダを取得できませんでした".to_string())?;
    fs::create_dir_all(&dir).map_err(|e| format!("wordsets フォルダを作成できませんでした: {e}"))?;
    let target = dir.join(format!("{safe_name}.csv"));
    fs::write(&target, content.as_bytes())
        .map_err(|e| format!("ファイルの保存に失敗しました: {e}"))?;
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
fn read_wordset_file(path: String) -> Result<ExternalWordSetFile, String> {
    let p = PathBuf::from(&path);
    if !p.is_file() {
        return Err("ファイルが見つかりませんでした".to_string());
    }
    let ext = p
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_lowercase())
        .unwrap_or_default();
    if ext != "csv" && ext != "txt" && ext != "json" {
        return Err("対応形式は .csv / .txt / .json のみです".to_string());
    }
    let name = p
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or_default()
        .to_string();
    let content =
        fs::read_to_string(&p).map_err(|e| format!("ファイルの読み込みに失敗しました: {e}"))?;
    Ok(ExternalWordSetFile { name, ext, content })
}

#[tauri::command]
fn delete_external_wordset(name: String) -> Result<(), String> {
    let safe_name = sanitize_wordset_name(&name)?;
    let dir = wordsets_dir().ok_or_else(|| "フォルダを取得できませんでした".to_string())?;
    for ext in ["csv", "txt", "json"] {
        let p = dir.join(format!("{safe_name}.{ext}"));
        if p.exists() {
            fs::remove_file(&p).map_err(|e| format!("削除に失敗しました: {e}"))?;
        }
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            is_editor_launch,
            get_wordsets_dir,
            load_external_wordsets,
            save_external_wordset,
            read_wordset_file,
            delete_external_wordset
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
