#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::PathBuf;
use std::sync::Mutex;
use tauri::Manager;

struct PythonServer(Mutex<Option<std::process::Child>>);

fn resolve_backend_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    if let Ok(res_dir) = app.path().resource_dir() {
        let candidate = res_dir.join("python-backend");
        if candidate.exists() {
            return Ok(candidate);
        }
    }

    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(exe_dir) = exe_path.parent() {
            let candidate = exe_dir.join("python-backend");
            if candidate.exists() {
                return Ok(candidate);
            }
            // During `tauri dev`, exe is in src-tauri/target/debug/
            let dev_candidate = exe_dir.join("../../python-backend");
            if dev_candidate.exists() {
                return Ok(dev_candidate);
            }
        }
    }

    Err("python-backend directory not found".to_string())
}

#[tauri::command]
async fn start_python_server(
    app: tauri::AppHandle,
    state: tauri::State<'_, PythonServer>,
) -> Result<String, String> {
    let mut guard = state.0.lock().unwrap();
    if let Some(child) = guard.as_mut() {
        if let Ok(None) = child.try_wait() {
            return Ok("already running".to_string());
        }
    }

    let backend_dir = resolve_backend_dir(&app)?;
    let python_exe = std::env::var("PYTHON_EXE").unwrap_or_else(|_| "python".to_string());

    let mut cmd = std::process::Command::new(&python_exe);
    cmd.arg("-m")
        .arg("uvicorn")
        .arg("face_auth.main:app")
        .arg("--host")
        .arg("127.0.0.1")
        .arg("--port")
        .arg("8000")
        .current_dir(&backend_dir)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null());

    // Store SQLite DB in user's writable app data directory
    if let Ok(app_data) = app.path().app_data_dir() {
        let _ = std::fs::create_dir_all(&app_data);
        cmd.env("FACE_AUTH_DB_PATH", app_data.join("face_auth.db"));
    }

    if cfg!(target_os = "windows") {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }

    let child = cmd
        .spawn()
        .map_err(|e| format!("failed to spawn python server: {}", e))?;
    *guard = Some(child);

    Ok("ws://127.0.0.1:8000".to_string())
}

#[tauri::command]
fn stop_python_server(state: tauri::State<'_, PythonServer>) -> Result<(), String> {
    let mut guard = state.0.lock().unwrap();
    if let Some(mut child) = guard.take() {
        let _ = child.kill();
        let _ = child.wait();
    }
    Ok(())
}

#[tauri::command]
fn lock_window(window: tauri::Window) -> Result<(), String> {
    window.set_always_on_top(true).map_err(|e| e.to_string())?;
    window.set_fullscreen(true).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn unlock_window(window: tauri::Window) -> Result<(), String> {
    window.set_always_on_top(false).map_err(|e| e.to_string())?;
    window.set_fullscreen(false).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn lock_pc() -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        #[link(name = "user32")]
        extern "system" {
            fn LockWorkStation() -> i32;
        }
        let ok = unsafe { LockWorkStation() };
        if ok == 0 {
            return Err("LockWorkStation failed".to_string());
        }
    }
    Ok(())
}

#[tauri::command]
fn launch_windows12() -> Result<String, String> {
    let mut candidates: Vec<PathBuf> = vec![
        PathBuf::from(r"C:\Dev\Git\Windows12\apps\windows-12\src-tauri\target\release\windows-12.exe"),
    ];
    if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        candidates.push(PathBuf::from(local_app_data).join("Windows 12").join("windows-12.exe"));
    }

    for path in candidates {
        if path.exists() {
            std::process::Command::new(&path)
                .spawn()
                .map_err(|e| format!("Failed to launch Windows 12: {}", e))?;
            return Ok(path.to_string_lossy().to_string());
        }
    }

    Err("Windows 12 executable not found".to_string())
}

fn main() {
    tauri::Builder::default()
        .manage(PythonServer(Mutex::new(None)))
        .invoke_handler(tauri::generate_handler![
            start_python_server,
            stop_python_server,
            lock_window,
            unlock_window,
            lock_pc,
            launch_windows12
        ])
        .on_window_event(|window, event| {
            if matches!(event, tauri::WindowEvent::Destroyed) {
                let app = window.app_handle();
                if let Some(state) = app.try_state::<PythonServer>() {
                    if let Some(mut child) = state.0.lock().unwrap().take() {
                        let _ = child.kill();
                        let _ = child.wait();
                    }
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
