use std::fs;
use std::path::PathBuf;

fn external_phrases_path() -> Option<PathBuf> {
    let exe_path = std::env::current_exe().ok()?;
    let exe_dir = exe_path.parent()?;
    Some(exe_dir.join("phrases.json"))
}

#[tauri::command]
fn load_external_phrases() -> Option<String> {
    let path = external_phrases_path()?;
    if path.exists() {
        fs::read_to_string(path).ok()
    } else {
        None
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![load_external_phrases])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
