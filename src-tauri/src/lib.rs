use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};

const USB_DATA_DIR_NAME: &str = ".romaji-typing";
const USB_DATA_FILE_NAME: &str = "personal_data.json";
const USB_BACKUP_FILE_NAME: &str = "personal_data.bak.json";
const USB_WORDSETS_DIR_NAME: &str = "wordsets";

#[derive(Serialize)]
struct ExternalWordSetFile {
    name: String,
    ext: String,
    content: String,
}

#[derive(Serialize)]
struct UsbDriveInfo {
    drive_letter: String,
    root_path: String,
    volume_name: String,
    serial_number: String,
    has_personal_data: bool,
}

#[cfg(target_os = "windows")]
mod win_usb {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::path::Path;

    pub const DRIVE_REMOVABLE: u32 = 2;
    pub const FILE_ATTRIBUTE_HIDDEN: u32 = 0x2;
    pub const MOVEFILE_REPLACE_EXISTING: u32 = 0x1;
    pub const MOVEFILE_WRITE_THROUGH: u32 = 0x8;

    #[link(name = "kernel32")]
    extern "system" {
        pub fn GetLogicalDrives() -> u32;
        pub fn GetDriveTypeW(lpRootPathName: *const u16) -> u32;
        pub fn GetVolumeInformationW(
            lpRootPathName: *const u16,
            lpVolumeNameBuffer: *mut u16,
            nVolumeNameSize: u32,
            lpVolumeSerialNumber: *mut u32,
            lpMaximumComponentLength: *mut u32,
            lpFileSystemFlags: *mut u32,
            lpFileSystemNameBuffer: *mut u16,
            nFileSystemNameSize: u32,
        ) -> i32;
        pub fn SetFileAttributesW(lpFileName: *const u16, dwFileAttributes: u32) -> i32;
        pub fn MoveFileExW(
            lpExistingFileName: *const u16,
            lpNewFileName: *const u16,
            dwFlags: u32,
        ) -> i32;
    }

    pub fn to_wide_null(s: &OsStr) -> Vec<u16> {
        s.encode_wide().chain(std::iter::once(0)).collect()
    }

    pub fn is_removable_drive(root: &str) -> bool {
        let wide = to_wide_null(OsStr::new(root));
        unsafe { GetDriveTypeW(wide.as_ptr()) == DRIVE_REMOVABLE }
    }

    pub fn get_volume_info(root: &str) -> Option<(String, String)> {
        let wide = to_wide_null(OsStr::new(root));
        let mut vol_buf = [0u16; 261];
        let mut serial: u32 = 0;
        let ok = unsafe {
            GetVolumeInformationW(
                wide.as_ptr(),
                vol_buf.as_mut_ptr(),
                vol_buf.len() as u32,
                &mut serial,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                0,
            )
        };
        if ok == 0 {
            return None;
        }
        let len = vol_buf.iter().position(|&c| c == 0).unwrap_or(vol_buf.len());
        let label = String::from_utf16_lossy(&vol_buf[..len]).trim().to_string();
        Some((label, format!("{serial:08X}")))
    }

    pub fn set_hidden_attribute(path: &Path) {
        let wide = to_wide_null(path.as_os_str());
        unsafe {
            let _ = SetFileAttributesW(wide.as_ptr(), FILE_ATTRIBUTE_HIDDEN);
        }
    }

    pub fn atomic_replace_file(src: &Path, dst: &Path) -> Result<(), String> {
        let src_wide = to_wide_null(src.as_os_str());
        let dst_wide = to_wide_null(dst.as_os_str());
        let ok = unsafe {
            MoveFileExW(
                src_wide.as_ptr(),
                dst_wide.as_ptr(),
                MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
            )
        };
        if ok == 0 {
            return Err("ファイルの安全な上書きに失敗しました".to_string());
        }
        Ok(())
    }
}

fn validate_removable_drive_root(drive_root: &str) -> Result<PathBuf, String> {
    let trimmed = drive_root.trim();
    let bytes = trimmed.as_bytes();
    let valid_shape = (bytes.len() == 3
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && (bytes[2] == b'\\' || bytes[2] == b'/'))
        || (bytes.len() == 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':');
    if !valid_shape {
        return Err("USBドライブの指定が正しくありません".to_string());
    }
    let normalized = format!("{}:\\", (bytes[0] as char).to_ascii_uppercase());
    #[cfg(target_os = "windows")]
    {
        if !win_usb::is_removable_drive(&normalized) {
            return Err("指定されたドライブはUSBメモリではありません".to_string());
        }
    }
    let path = PathBuf::from(&normalized);
    if !path.exists() {
        return Err("USBメモリが見つかりませんでした".to_string());
    }
    Ok(path)
}

fn atomic_write_usb_personal_json(drive_root: &Path, content: &str) -> Result<(), String> {
    let data_dir = drive_root.join(USB_DATA_DIR_NAME);
    let wordsets_dir = data_dir.join(USB_WORDSETS_DIR_NAME);
    fs::create_dir_all(&wordsets_dir)
        .map_err(|e| format!("USB内に記録フォルダを作成できませんでした: {e}"))?;
    #[cfg(target_os = "windows")]
    {
        win_usb::set_hidden_attribute(&data_dir);
    }

    let target = data_dir.join(USB_DATA_FILE_NAME);
    let backup = data_dir.join(USB_BACKUP_FILE_NAME);
    let tmp = data_dir.join("personal_data.json.tmp");

    if target.is_file() {
        let _ = fs::copy(&target, &backup);
    }

    fs::write(&tmp, content.as_bytes())
        .map_err(|e| format!("USBへの一時ファイル書き込みに失敗しました: {e}"))?;

    #[cfg(target_os = "windows")]
    {
        win_usb::atomic_replace_file(&tmp, &target)?;
    }
    #[cfg(not(target_os = "windows"))]
    {
        fs::rename(&tmp, &target)
            .map_err(|e| format!("USBへのファイル保存に失敗しました: {e}"))?;
    }

    Ok(())
}

#[tauri::command]
fn list_usb_drives() -> Vec<UsbDriveInfo> {
    #[cfg(target_os = "windows")]
    {
        let mut drives = Vec::new();
        let mask = unsafe { win_usb::GetLogicalDrives() };
        for i in 0..26u32 {
            if (mask & (1 << i)) == 0 {
                continue;
            }
            let letter = (b'A' + i as u8) as char;
            // Skip A: and B: (legacy floppy drives)
            if letter == 'A' || letter == 'B' {
                continue;
            }
            let root = format!("{letter}:\\");
            if !win_usb::is_removable_drive(&root) {
                continue;
            }
            let Some((label, serial)) = win_usb::get_volume_info(&root) else {
                // Skip unmounted card readers with no media inserted
                continue;
            };
            let data_dir = PathBuf::from(&root).join(USB_DATA_DIR_NAME);
            let has_personal_data = data_dir.join(USB_DATA_FILE_NAME).is_file()
                || data_dir.join(USB_BACKUP_FILE_NAME).is_file();
            drives.push(UsbDriveInfo {
                drive_letter: format!("{letter}:"),
                root_path: root,
                volume_name: if label.is_empty() {
                    "USBメモリ".to_string()
                } else {
                    label
                },
                serial_number: serial,
                has_personal_data,
            });
        }
        return drives;
    }
    #[cfg(not(target_os = "windows"))]
    {
        Vec::new()
    }
}

#[tauri::command]
fn init_usb_personal_storage(drive_root: String, initial_json: String) -> Result<(), String> {
    let root = validate_removable_drive_root(&drive_root)?;
    atomic_write_usb_personal_json(&root, &initial_json)
}

#[tauri::command]
fn load_usb_personal_data(drive_root: String) -> Result<String, String> {
    let root = validate_removable_drive_root(&drive_root)?;
    let data_dir = root.join(USB_DATA_DIR_NAME);
    let primary = data_dir.join(USB_DATA_FILE_NAME);
    let backup = data_dir.join(USB_BACKUP_FILE_NAME);

    if let Ok(text) = fs::read_to_string(&primary) {
        if serde_json::from_str::<serde_json::Value>(&text).is_ok() {
            return Ok(text);
        }
    }
    if let Ok(text) = fs::read_to_string(&backup) {
        if serde_json::from_str::<serde_json::Value>(&text).is_ok() {
            return Ok(text);
        }
    }
    Err("USB内の記録ファイルを読み込めませんでした".to_string())
}

#[tauri::command]
fn save_usb_personal_data(drive_root: String, content: String) -> Result<(), String> {
    let root = validate_removable_drive_root(&drive_root)?;
    atomic_write_usb_personal_json(&root, &content)
}

#[tauri::command]
fn load_usb_wordsets(drive_root: String) -> Vec<ExternalWordSetFile> {
    let Ok(root) = validate_removable_drive_root(&drive_root) else {
        return Vec::new();
    };
    let dir = root.join(USB_DATA_DIR_NAME).join(USB_WORDSETS_DIR_NAME);
    if !dir.is_dir() {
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
fn save_usb_wordset_json(drive_root: String, name: String, content: String) -> Result<String, String> {
    let root = validate_removable_drive_root(&drive_root)?;
    let safe_name = sanitize_wordset_name(&name)?;
    let data_dir = root.join(USB_DATA_DIR_NAME);
    let dir = data_dir.join(USB_WORDSETS_DIR_NAME);
    fs::create_dir_all(&dir)
        .map_err(|e| format!("USB内のwordsetsフォルダを作成できませんでした: {e}"))?;
    #[cfg(target_os = "windows")]
    {
        win_usb::set_hidden_attribute(&data_dir);
    }
    let target = dir.join(format!("{safe_name}.json"));
    fs::write(&target, content.as_bytes())
        .map_err(|e| format!("USBへの特訓メニュー保存に失敗しました: {e}"))?;
    Ok(target.to_string_lossy().to_string())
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
            reset_camera_permission,
            list_usb_drives,
            init_usb_personal_storage,
            load_usb_personal_data,
            save_usb_personal_data,
            load_usb_wordsets,
            save_usb_wordset_json
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
