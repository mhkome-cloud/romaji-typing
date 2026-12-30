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
fn save_external_wordset_json(name: String, content: String) -> Result<String, String> {
    let safe_name = sanitize_wordset_name(&name)?;
    let dir = wordsets_dir().ok_or_else(|| "保存先フォルダを取得できませんでした".to_string())?;
    fs::create_dir_all(&dir).map_err(|e| format!("wordsets フォルダを作成できませんでした: {e}"))?;
    let target = dir.join(format!("{safe_name}.json"));
    fs::write(&target, content.as_bytes())
        .map_err(|e| format!("JSON ファイルの保存に失敗しました: {e}"))?;
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
fn open_windows_camera_settings() -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        std::process::Command::new("cmd")
            .args(["/C", "start", "", "ms-settings:privacy-webcam"])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("Windows のカメラ設定を開けませんでした: {e}"))?;
        return Ok(());
    }
    #[cfg(not(target_os = "windows"))]
    {
        Err("Windows 環境でのみ利用できます".to_string())
    }
}

#[tauri::command]
fn reset_camera_permission(app: tauri::AppHandle, origin: String) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use tauri::Manager;
        use webview2_com::Microsoft::Web::WebView2::Win32::{
            ICoreWebView2Controller3, ICoreWebView2Profile4, ICoreWebView2_13,
            COREWEBVIEW2_PERMISSION_KIND_CAMERA, COREWEBVIEW2_PERMISSION_STATE_DEFAULT,
        };
        use windows_core::{Interface, HSTRING};

        let window = app
            .get_webview_window("main")
            .ok_or_else(|| "メインウィンドウが見つかりませんでした".to_string())?;

        let target_origin = if origin.trim().is_empty() {
            "http://tauri.localhost".to_string()
        } else {
            origin
        };

        window
            .with_webview(move |webview| {
                if let Ok(controller3) = webview.controller().cast::<ICoreWebView2Controller3>() {
                    if let Ok(webview2) = unsafe { controller3.CoreWebView2() } {
                        if let Ok(webview13) = webview2.cast::<ICoreWebView2_13>() {
                            if let Ok(profile) = unsafe { webview13.Profile() } {
                                if let Ok(profile4) = profile.cast::<ICoreWebView2Profile4>() {
                                    let uri = HSTRING::from(target_origin);
                                    unsafe {
                                        let _ = profile4.SetPermissionState(
                                            COREWEBVIEW2_PERMISSION_KIND_CAMERA,
                                            &uri,
                                            COREWEBVIEW2_PERMISSION_STATE_DEFAULT,
                                            None,
                                        );
                                    }
                                }
                            }
                        }
                    }
                }
            })
            .map_err(|e| format!("カメラ権限のリセットに失敗しました: {e}"))?;
        return Ok(());
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (app, origin);
        Err("Windows 環境でのみ利用できます".to_string())
    }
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
            save_external_wordset_json,
            read_wordset_file,
            delete_external_wordset,
            open_windows_camera_settings,
            reset_camera_permission
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
