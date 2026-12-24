//! In-app updates from the GitHub releases. Tauri refuses files that are not signed with our key.

use crate::commands::lock;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};

/// The newer version found by the last check
#[derive(Default)]
pub struct Found(Mutex<Option<Update>>);

/// The number of a newer version, if there is one.
#[tauri::command]
pub async fn check_update(app: AppHandle) -> Result<Option<String>, String> {
    let updater = app.updater_builder().timeout(Duration::from_secs(30));
    let updater = updater.build().map_err(|e| e.to_string())?;
    let mut update = updater.check().await.map_err(|e| e.to_string())?;
    if let Some(update) = &mut update {
        // For the download, which a slow connection may need
        update.timeout = Some(Duration::from_secs(15 * 60));
    }
    let version = update.as_ref().map(|u| u.version.clone());
    *lock(&app.state::<Found>().0) = update;
    Ok(version)
}

/// On success this does not return: the app closes, and the installer opens the new version.
#[tauri::command]
pub async fn install_update(app: AppHandle) -> Result<(), String> {
    let update = lock(&app.state::<Found>().0).clone();
    let update = update.ok_or("There is no update to install.")?;
    let result = update.download_and_install(|_, _| {}, || {}).await;
    result.map_err(|e| e.to_string())
}
