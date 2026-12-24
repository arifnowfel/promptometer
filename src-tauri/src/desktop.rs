//! The window, the tray icon, notifications, starting with Windows, and one copy at a time.

use crate::commands::lock;
use std::sync::Mutex;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Emitter, Manager, Url, WebviewWindowBuilder, Window, WindowEvent, Wry};
use windows::Data::Xml::Dom::XmlDocument;
use windows::Foundation::TypedEventHandler;
use windows::UI::Notifications::{ToastNotification, ToastNotificationManager, ToastTemplateType};
use windows::Win32::Foundation::{
    ERROR_ALREADY_EXISTS, ERROR_FILE_NOT_FOUND, GetLastError, HANDLE, WAIT_OBJECT_0,
};
use windows::Win32::System::Registry::{
    HKEY_CURRENT_USER, REG_SZ, RRF_RT_REG_BINARY, RRF_RT_REG_SZ, RegDeleteKeyValueW, RegGetValueW,
    RegSetKeyValueW,
};
use windows::Win32::System::Threading::{CreateEventW, INFINITE, SetEvent, WaitForSingleObject};
use windows::Win32::UI::Shell::{SetCurrentProcessExplicitAppUserModelID, ShellExecuteW};
use windows::Win32::UI::WindowsAndMessaging::{
    ASFW_ANY, AllowSetForegroundWindow, MB_ICONERROR, MB_OK, MessageBoxW, SW_SHOWNORMAL,
};
use windows::core::{HSTRING, PCWSTR, w};

// One copy at a time

/// A Windows event that later copies set when they start.
pub struct OpenedAgain(HANDLE);
unsafe impl Send for OpenedAgain {}

/// None when another copy is running, which then shows its window.
pub fn first_copy(identifier: &str) -> Option<OpenedAgain> {
    unsafe {
        // The installer gives the shortcuts the same ID, so that Windows groups them with the window.
        let _ = SetCurrentProcessExplicitAppUserModelID(&HSTRING::from(identifier));
        // Per Windows session, so each signed-in user can have a copy
        let event = CreateEventW(
            None,
            false,
            false,
            &HSTRING::from(format!("Local\\{identifier}.opened-again")),
        );
        let is_second = GetLastError() == ERROR_ALREADY_EXISTS;
        let Ok(event) = event else {
            return Some(OpenedAgain(HANDLE::default()));
        };
        if is_second {
            let _ = AllowSetForegroundWindow(ASFW_ANY);
            let _ = SetEvent(event);
            return None;
        }
        Some(OpenedAgain(event))
    }
}

impl OpenedAgain {
    pub fn show_window_each_time(self, app: AppHandle) {
        std::thread::spawn(move || {
            let event = self;
            while unsafe { WaitForSingleObject(event.0, INFINITE) } == WAIT_OBJECT_0 {
                show_window(&app);
            }
        });
    }
}

// Window

pub fn open_window(app: &AppHandle) -> tauri::Result<()> {
    let config = &app.config().app.windows[0];
    WebviewWindowBuilder::from_config(app, config)?
        .on_navigation(|url| {
            let is_ours = url.scheme() == "http" && url.host_str() == Some("tauri.localhost");
            if !is_ours {
                open_in_browser(url);
            }
            is_ours
        })
        .on_new_window(|url, _| {
            open_in_browser(&url);
            NewWindowResponse::Deny
        })
        .build()?;
    Ok(())
}

fn show_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn open_in_browser(url: &Url) {
    if matches!(url.scheme(), "http" | "https") {
        let url = HSTRING::from(url.as_str());
        // Can take a while, and this is the main thread
        std::thread::spawn(move || {
            unsafe { ShellExecuteW(None, w!("open"), &url, None, None, SW_SHOWNORMAL) };
        });
    }
}

/// With the tray icon on, closing hides the window. Otherwise it quits the app.
pub fn on_window_event(window: &Window, event: &WindowEvent) {
    if let WindowEvent::CloseRequested { api, .. } = event
        && window.app_handle().tray_by_id(TRAY).is_some()
    {
        api.prevent_close();
        let _ = window.hide();
    }
}

pub fn show_start_error(error: &str) {
    let text = format!(
        "Promptometer could not open its window. Restart your PC and try again. If it keeps happening, install Microsoft Edge WebView2 Runtime from Microsoft's website, then reinstall Promptometer.\n\nDetails: {error}"
    );
    unsafe {
        MessageBoxW(
            None,
            &HSTRING::from(text),
            w!("Promptometer"),
            MB_OK | MB_ICONERROR,
        )
    };
}

#[tauri::command]
pub async fn quit(app: AppHandle) {
    app.exit(0);
}

// Tray

const TRAY: &str = "tray";

/// The menu line with today's usage, while the tray icon is on.
#[derive(Default)]
pub struct Tray(Mutex<Option<MenuItem<Wry>>>);

/// `today` is ready to show, such as "at least $1.20, 3.4M tokens".
#[tauri::command]
pub async fn set_tray(app: AppHandle, enabled: bool, today: String) -> Result<(), String> {
    let today = usage_line(&today);
    let state = app.state::<Tray>();
    let mut line = lock(&state.0);
    if !enabled {
        *line = None;
        app.remove_tray_by_id(TRAY);
        return Ok(());
    }
    let result = if let (Some(line), Some(tray)) = (&*line, app.tray_by_id(TRAY)) {
        line.set_text(&today)
            .and_then(|()| tray.set_tooltip(Some(tooltip(&today))))
    } else {
        add_tray(&app, &today).map(|item| *line = Some(item))
    };
    result.map_err(|e| e.to_string())
}

fn add_tray(app: &AppHandle, today: &str) -> tauri::Result<MenuItem<Wry>> {
    let line = MenuItem::with_id(app, "today", today, false, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[
            &line,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "open", "Open Promptometer", true, None::<&str>)?,
            &MenuItem::with_id(app, "refresh", "Refresh", true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?,
        ],
    )?;
    let mut tray = TrayIconBuilder::with_id(TRAY)
        .tooltip(tooltip(today))
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => show_window(app),
            "refresh" => {
                let _ = app.emit_to("main", "tray-refresh", ());
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_window(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(line)
}

fn usage_line(today: &str) -> String {
    format!("Today: {}", today.chars().take(80).collect::<String>())
}

fn tooltip(today: &str) -> String {
    format!("Promptometer\n{today}")
}

// Notifications

#[tauri::command]
pub async fn notify(app: AppHandle, title: String, body: String) -> Result<(), String> {
    show_notification(&app, &title, &body).map_err(|e| e.message())
}

/// Windows shows it only when a Start menu shortcut has the app's identifier, which the installer sees to.
fn show_notification(app: &AppHandle, title: &str, body: &str) -> windows::core::Result<()> {
    let notification = ToastNotification::CreateToastNotification(&notification_xml(title, body)?)?;
    let app_handle = app.clone();
    notification.Activated(&TypedEventHandler::new(move |_, _| {
        show_window(&app_handle);
        Ok(())
    }))?;
    ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(&app.config().identifier))?
        .Show(&notification)
}

fn notification_xml(title: &str, body: &str) -> windows::core::Result<XmlDocument> {
    let xml = ToastNotificationManager::GetTemplateContent(ToastTemplateType::ToastText02)?;
    let lines = xml.GetElementsByTagName(&HSTRING::from("text"))?;
    for (index, line) in [title, body].into_iter().enumerate() {
        lines
            .Item(index as u32)?
            .AppendChild(&xml.CreateTextNode(&HSTRING::from(line))?)?;
    }
    Ok(xml)
}

// Start with Windows. The uninstaller deletes a value with the product's name.

const RUN: PCWSTR = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run");
/// Where Windows remembers what was turned off in Task Manager or Settings
const APPROVED: PCWSTR =
    w!("Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run");

/// The quoted path of this program
fn start_command() -> Result<String, String> {
    let program = std::env::current_exe().map_err(|e| e.to_string())?;
    Ok(format!(
        "\"{}\"",
        program
            .to_str()
            .ok_or("The app folder has a name that cannot be used.")?
    ))
}

#[tauri::command]
pub async fn get_autostart(app: AppHandle) -> Result<bool, String> {
    let name = HSTRING::from(&app.package_info().name);
    Ok(read_text(RUN, &name)
        .is_some_and(|value| start_command().is_ok_and(|command| command == value))
        && !is_turned_off(&name))
}

#[tauri::command]
pub async fn set_autostart(app: AppHandle, enabled: bool) -> Result<(), String> {
    let name = HSTRING::from(&app.package_info().name);
    if enabled {
        let value = HSTRING::from(start_command()?);
        // Includes the ending zero, which HSTRING has but does not count
        let size = (value.len() as u32 + 1) * 2;
        unsafe {
            RegSetKeyValueW(
                HKEY_CURRENT_USER,
                RUN,
                &name,
                REG_SZ.0,
                Some(value.as_ptr().cast()),
                size,
            )
        }
        .ok()
        .map_err(|e| e.message())?;
        return delete(APPROVED, &name);
    }
    delete(RUN, &name)
}

fn delete(key: PCWSTR, name: &HSTRING) -> Result<(), String> {
    let result = unsafe { RegDeleteKeyValueW(HKEY_CURRENT_USER, key, name) };
    if result == ERROR_FILE_NOT_FOUND {
        Ok(())
    } else {
        result.ok().map_err(|e| e.message())
    }
}

fn read_text(key: PCWSTR, name: &HSTRING) -> Option<String> {
    let mut buffer = vec![0u16; 1024];
    let mut size = (buffer.len() * 2) as u32;
    unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            key,
            name,
            RRF_RT_REG_SZ,
            None,
            Some(buffer.as_mut_ptr().cast()),
            Some(&mut size),
        )
    }
    .ok()
    .ok()?;
    buffer.truncate((size as usize / 2).saturating_sub(1));
    String::from_utf16(&buffer).ok()
}

/// The first byte is odd when the entry was turned off.
fn is_turned_off(name: &HSTRING) -> bool {
    let mut value = [0u8; 64];
    let mut size = value.len() as u32;
    let result = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            APPROVED,
            name,
            RRF_RT_REG_BINARY,
            None,
            Some(value.as_mut_ptr().cast()),
            Some(&mut size),
        )
    };
    result.is_ok() && value[0] % 2 == 1
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn describes_todays_usage() {
        assert_eq!(
            usage_line("at least $1.20, 3.4M tokens"),
            "Today: at least $1.20, 3.4M tokens"
        );
        assert!(tooltip(&usage_line(&"x".repeat(500))).len() < 128); // the most Windows shows
    }

    #[test]
    fn notification_text_cannot_add_markup() {
        let xml = notification_xml("80% & <b>", "</text><image src=\"x\"/>")
            .unwrap()
            .GetXml()
            .unwrap()
            .to_string();
        assert!(
            xml.contains("80% &amp; &lt;b&gt;") && xml.contains("&lt;/text&gt;&lt;image"),
            "{xml}"
        );
    }
}
