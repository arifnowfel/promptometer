//! The commands that match `Host` in core/host.ts one to one. All work happens off the main thread.

use crate::ccusage::{self, RunResult};
use crate::files::{self, Configs};
use crate::history::{History, ReportChange, StoredReport, Wanted};
use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::Duration;
use tauri::{AppHandle, Manager};

pub struct AppState {
    data_dir: PathBuf,
    configs: Mutex<Configs>,
    settings: Mutex<()>,
    /// Opened by the first command that needs it
    history: Mutex<Option<History>>,
}

impl AppState {
    pub fn new(data_dir: PathBuf) -> Self {
        Self {
            data_dir,
            configs: Mutex::default(),
            settings: Mutex::default(),
            history: Mutex::default(),
        }
    }

    fn with_history<T>(
        &self,
        work: impl FnOnce(&mut History) -> rusqlite::Result<T>,
    ) -> Result<T, String> {
        let mut history = lock(&self.history);
        work(history.get_or_insert_with(|| History::open(&self.data_dir.join("history.db"))))
            .map_err(text)
    }
}

pub fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

fn text(error: impl ToString) -> String {
    error.to_string()
}

async fn off_main_thread<T: Send + 'static>(
    app: AppHandle,
    work: impl FnOnce(&AppState) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || work(&app.state::<AppState>()))
        .await
        .map_err(text)?
}

#[tauri::command]
pub async fn run_ccusage(
    app: AppHandle,
    args: Vec<String>,
    timeout_ms: u64,
) -> Result<RunResult, String> {
    off_main_thread(app, move |state| {
        if !ccusage::is_allowed(&args, |path| lock(&state.configs).wrote(path)) {
            return Err("These ccusage options are not allowed.".into());
        }
        // 10 minutes is far above what the page asks for.
        let timeout = Duration::from_millis(timeout_ms.min(600_000));
        Ok(ccusage::run(&ccusage::program(), &args, timeout))
    })
    .await
}

#[tauri::command]
pub async fn ccusage_version() -> Option<&'static str> {
    Some(env!("CCUSAGE_VERSION"))
}

#[tauri::command]
pub async fn read_user_configs(app: AppHandle) -> Result<Vec<String>, String> {
    off_main_thread(app, |_| Ok(files::read_user_configs())).await
}

#[tauri::command]
pub async fn write_config(app: AppHandle, text: String) -> Result<String, String> {
    off_main_thread(app, move |state| {
        files::check_json_object(&text)?;
        lock(&state.configs).write(&state.data_dir, &text)
    })
    .await
}

#[tauri::command]
pub async fn read_settings(app: AppHandle) -> Result<Option<String>, String> {
    off_main_thread(app, |state| {
        let _guard = lock(&state.settings);
        files::read_settings(&state.data_dir).map_err(text)
    })
    .await
}

#[tauri::command]
pub async fn write_settings(app: AppHandle, text: String) -> Result<(), String> {
    off_main_thread(app, move |state| {
        files::check_json_object(&text)?;
        let _guard = lock(&state.settings);
        files::write_settings(&state.data_dir, &text).map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn set_settings_aside(app: AppHandle) -> Result<String, String> {
    off_main_thread(app, |state| {
        let _guard = lock(&state.settings);
        files::set_settings_aside(&state.data_dir).map_err(text)
    })
    .await
}

#[tauri::command]
pub async fn history_notice(app: AppHandle) -> Result<Option<String>, String> {
    off_main_thread(app, |state| {
        state.with_history(|history| Ok(history.notice.clone()))
    })
    .await
}

#[tauri::command]
pub async fn load_history(
    app: AppHandle,
    wanted: Vec<Wanted>,
) -> Result<Vec<StoredReport>, String> {
    off_main_thread(app, move |state| {
        state.with_history(|history| history.load(&wanted))
    })
    .await
}

/// "saved" or "changed"
#[tauri::command]
pub async fn save_history(
    app: AppHandle,
    changes: Vec<ReportChange>,
) -> Result<&'static str, String> {
    off_main_thread(app, move |state| {
        let saved = state.with_history(|history| history.save(&changes))?;
        Ok(if saved { "saved" } else { "changed" })
    })
    .await
}

#[tauri::command]
pub async fn clear_history(app: AppHandle) -> Result<(), String> {
    off_main_thread(app, |state| {
        state.with_history(History::clear)?;
        state
            .with_history(|history| Ok(history.delete_damaged_copies()))?
            .map_err(text)
    })
    .await
}
