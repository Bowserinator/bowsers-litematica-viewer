#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod library;
mod nbt;
mod thumbnail;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::Manager;
use tauri_plugin_dialog::DialogExt;

/// Files requested from outside the app (command line, "Open with") that the UI has not picked up yet.
#[derive(Default)]
struct PendingOpen(Mutex<Vec<String>>);

impl PendingOpen {
    fn push(&self, path: String) {
        if let Ok(mut queue) = self.0.lock() {
            queue.push(path);
        }
    }

    fn take(&self) -> Vec<String> {
        self.0
            .lock()
            .map(|mut queue| std::mem::take(&mut *queue))
            .unwrap_or_default()
    }
}

#[tauri::command]
fn take_pending_open_paths(pending: tauri::State<'_, PendingOpen>) -> Vec<String> {
    pending.take()
}

#[tauri::command]
async fn read_binary_file(path: String) -> Result<tauri::ipc::Response, String> {
    let bytes = tauri::async_runtime::spawn_blocking(move || {
        fs::read(&path).map_err(|e| format!("Could not read file '{}': {}", path, e))
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
async fn pick_file(
    app: tauri::AppHandle,
    title: String,
    filter_name: String,
    extensions: Vec<String>,
) -> Result<Option<String>, String> {
    let picked = tauri::async_runtime::spawn_blocking(move || {
        let exts: Vec<String> = extensions
            .iter()
            .map(|e| e.trim_start_matches('.').to_string())
            .collect();
        let ext_refs: Vec<&str> = exts.iter().map(String::as_str).collect();
        app.dialog()
            .file()
            .set_title(title)
            .add_filter(filter_name, &ext_refs)
            .blocking_pick_file()
    })
    .await
    .map_err(|e| e.to_string())?;

    picked
        .map(|p| {
            p.into_path()
                .map(|path| path.to_string_lossy().into_owned())
                .map_err(|e| e.to_string())
        })
        .transpose()
}

#[tauri::command]
async fn pick_folder(app: tauri::AppHandle, title: String) -> Result<Option<String>, String> {
    let picked = tauri::async_runtime::spawn_blocking(move || {
        app.dialog().file().set_title(title).blocking_pick_folder()
    })
    .await
    .map_err(|e| e.to_string())?;

    picked
        .map(|p| {
            p.into_path()
                .map(|path| path.to_string_lossy().into_owned())
                .map_err(|e| e.to_string())
        })
        .transpose()
}

#[tauri::command]
async fn pick_save_file(
    app: tauri::AppHandle,
    title: String,
    default_name: String,
    filter_name: String,
    extensions: Vec<String>,
) -> Result<Option<String>, String> {
    let picked = tauri::async_runtime::spawn_blocking(move || {
        let exts: Vec<String> = extensions
            .iter()
            .map(|e| e.trim_start_matches('.').to_string())
            .collect();
        let ext_refs: Vec<&str> = exts.iter().map(String::as_str).collect();
        app.dialog()
            .file()
            .set_title(title)
            .set_file_name(default_name)
            .add_filter(filter_name, &ext_refs)
            .blocking_save_file()
    })
    .await
    .map_err(|e| e.to_string())?;

    picked
        .map(|p| {
            p.into_path()
                .map(|path| path.to_string_lossy().into_owned())
                .map_err(|e| e.to_string())
        })
        .transpose()
}

#[tauri::command]
async fn write_text_file(path: String, content: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        fs::write(&path, content).map_err(|e| format!("Could not write file '{}': {}", path, e))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn write_binary_file(path: String, bytes: Vec<u8>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        fs::write(&path, bytes).map_err(|e| format!("Could not write file '{}': {}", path, e))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn scan_folder(
    root: String,
    extensions: Vec<String>,
) -> Result<library::LibraryScan, String> {
    tauri::async_runtime::spawn_blocking(move || {
        library::scan_folder(Path::new(&root), &extensions)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn read_schematic_preview(path: String) -> Result<library::SchematicPreview, String> {
    tauri::async_runtime::spawn_blocking(move || library::read_preview(Path::new(&path)))
        .await
        .map_err(|e| e.to_string())?
}

fn settings_file_path() -> Result<PathBuf, String> {
    dirs::config_dir()
        .map(|dir| dir.join("litematic-viewer").join("settings.json"))
        .ok_or_else(|| "Could not determine the user config directory.".to_string())
}

#[tauri::command]
fn load_settings() -> Result<Option<String>, String> {
    let path = settings_file_path()?;
    match fs::read_to_string(&path) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Could not read settings '{}': {}", path.display(), e)),
    }
}

#[tauri::command]
fn save_settings(json: String) -> Result<(), String> {
    serde_json::from_str::<serde_json::Value>(&json)
        .map_err(|e| format!("Refusing to save invalid settings: {}", e))?;
    let path = settings_file_path()?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Could not create '{}': {}", parent.display(), e))?;
    }
    let tmp_path = path.with_extension("json.tmp");
    fs::write(&tmp_path, json)
        .map_err(|e| format!("Could not write '{}': {}", tmp_path.display(), e))?;
    fs::rename(&tmp_path, &path)
        .map_err(|e| format!("Could not replace '{}': {}", path.display(), e))
}

/// Handles `--thumbnail <input> <output> [size]`, writing the preview embedded in the
/// input as a PNG. Returns the process exit code, or `None` when not in thumbnail mode.
fn maybe_run_thumbnailer(args: &[String]) -> Option<i32> {
    if args.len() < 4 || args[1] != "--thumbnail" {
        return None;
    }
    let input = Path::new(&args[2]);
    let output = Path::new(&args[3]);
    let png = thumbnail::read_embedded_file(input)
        .and_then(|image| thumbnail::encode_png(&image));
    let Some(png) = png else {
        eprintln!("No preview image in {}", input.display());
        return Some(1);
    };
    match fs::write(output, png) {
        Ok(()) => Some(0),
        Err(e) => {
            eprintln!("Could not write {}: {}", output.display(), e);
            Some(1)
        }
    }
}

/// Returns the first non-option argument, made absolute against `cwd`.
fn file_argument(args: &[String], cwd: &Path) -> Option<String> {
    let arg = args.iter().skip(1).find(|a| !a.starts_with('-'))?;
    let path = Path::new(arg);
    let absolute = if path.is_absolute() {
        path.to_path_buf()
    } else {
        cwd.join(path)
    };
    Some(absolute.to_string_lossy().into_owned())
}

/// Prefer shared-memory rendering on NVIDIA Linux systems where WebKitGTK DMA-BUF fails.
#[cfg(target_os = "linux")]
fn configure_linux_rendering() {
    let override_renderer = std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_some()
        || std::env::var_os("WEBKIT_DISABLE_COMPOSITING_MODE").is_some();
    let nvidia_present = Path::new("/proc/driver/nvidia/version").exists()
        || Path::new("/dev/nvidia0").exists();
    if !override_renderer && nvidia_present {
        std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
    }
}

fn main() {
    #[cfg(target_os = "linux")]
    configure_linux_rendering();

    let args: Vec<String> = std::env::args().collect();
    if let Some(code) = maybe_run_thumbnailer(&args) {
        std::process::exit(code);
    }

    let cwd = std::env::current_dir().unwrap_or_default();
    let pending = PendingOpen::default();
    if let Some(path) = file_argument(&args, &cwd) {
        pending.push(path);
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            if let Some(path) = file_argument(&argv, Path::new(&cwd)) {
                if let Some(pending) = app.try_state::<PendingOpen>() {
                    pending.push(path);
                }
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.eval("window.dispatchEvent(new Event('litematic:open-requested'))");
                }
            }
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.unminimize();
                let _ = win.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .manage(pending)
        .invoke_handler(tauri::generate_handler![
            read_binary_file,
            pick_file,
            pick_folder,
            pick_save_file,
            write_text_file,
            write_binary_file,
            scan_folder,
            read_schematic_preview,
            take_pending_open_paths,
            load_settings,
            save_settings
        ])
        .run(tauri::generate_context!())
        .expect("error while running Litematic Viewer");
}
