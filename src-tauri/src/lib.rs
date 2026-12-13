pub mod capture;
mod hermes;
mod procs;
mod sidecar;

use std::path::{Path, PathBuf};
use std::sync::Arc;

use capture::detect_win::{capture_detect_config, DetectManager};
use capture::{
    capture_app_icon, capture_list_sources, capture_start, capture_status, capture_stop, native_mic_start,
    native_mic_stop, CaptureManager, NativeMicManager,
};
use hermes::{HermesStatus, HermesSupervisor};
use procs::Registry;
use sidecar::{Status, Supervisor, Which};
use tauri::{Manager, RunEvent, State};

/// Starts the local Hermes gateway of `profile` if nothing answers on `url` yet (ADR 0017). Returns at once;
/// poll `hermes_status`. Refuses the `default` profile and non-loopback addresses.
#[tauri::command]
fn hermes_ensure(
    hermes: State<'_, HermesSupervisor>,
    profile: String,
    url: String,
) -> Result<HermesStatus, String> {
    hermes.ensure(&profile, &url)
}

#[tauri::command]
fn hermes_status(hermes: State<'_, HermesSupervisor>) -> HermesStatus {
    hermes.status()
}

/// Stops the gateway this shell started (never one it did not start).
#[tauri::command]
fn hermes_stop(hermes: State<'_, HermesSupervisor>) -> HermesStatus {
    hermes.shutdown();
    hermes.status()
}

#[tauri::command]
fn sidecar_status(supervisor: State<'_, Supervisor>) -> Status {
    supervisor.status()
}

/// Restarts `core`, `voice` or `all` on the same ports and returns the status right after. Async so the kill and
/// the pause do not block the UI thread; the webview polls `sidecar_status` for the new state.
#[tauri::command]
async fn sidecar_restart(supervisor: State<'_, Supervisor>, target: String) -> Result<Status, String> {
    let targets = Which::parse(&target).ok_or_else(|| "servicio desconocido".to_string())?;
    supervisor.restart(&targets)?;
    Ok(supervisor.status())
}

#[tauri::command]
fn core_url(supervisor: State<'_, Supervisor>) -> String {
    supervisor.core_url()
}

/// Repo root = parent of `src-tauri/`. `VT_REPO_ROOT` overrides it. Packaged
/// builds do not ship the sidecars yet (see ADR 0001), so this is dev-only.
fn repo_root() -> PathBuf {
    if let Some(root) = std::env::var_os("VT_REPO_ROOT") {
        return PathBuf::from(root);
    }
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from("."))
}

pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            sidecar_status,
            sidecar_restart,
            core_url,
            hermes_ensure,
            hermes_status,
            hermes_stop,
            capture_app_icon,
            capture_list_sources,
            capture_start,
            capture_stop,
            capture_status,
            capture_detect_config,
            native_mic_start,
            native_mic_stop
        ])
        .setup(|app| {
            // Pids of everything the shell starts (ADR 0022): the next start kills what a crash left behind.
            let registry_path = app.path().app_local_data_dir().ok().map(|dir| dir.join("sidecars.json"));
            let registry = Arc::new(Registry::new(registry_path));
            app.manage(Supervisor::start(repo_root(), Arc::clone(&registry)));
            app.manage(HermesSupervisor::new(registry));
            app.manage(CaptureManager::default());
            let detect = DetectManager::default();
            detect.spawn(app.handle().clone());
            app.manage(detect);
            app.manage(NativeMicManager::default());
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building VoiceTalk");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            app_handle.state::<Supervisor>().shutdown();
            app_handle.state::<HermesSupervisor>().shutdown();
        }
    });
}
