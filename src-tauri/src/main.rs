//! The desktop side of Promptometer: what core/host.ts needs from Windows, plus the tray, alerts and autostart.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod ccusage;
mod commands;
mod desktop;
mod files;
mod history;
#[cfg(test)]
mod testing;
mod updates;

fn main() {
    let context = tauri::generate_context!();
    let Some(opened_again) = desktop::first_copy(&context.config().identifier) else {
        return;
    };
    let result = tauri::Builder::default()
        .manage(commands::AppState::new(files::data_dir()))
        .manage(desktop::Tray::default())
        .manage(updates::Found::default())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            commands::run_ccusage,
            commands::ccusage_version,
            commands::read_user_configs,
            commands::write_config,
            commands::read_settings,
            commands::write_settings,
            commands::set_settings_aside,
            commands::history_notice,
            commands::load_history,
            commands::save_history,
            commands::clear_history,
            desktop::set_tray,
            desktop::notify,
            desktop::get_autostart,
            desktop::set_autostart,
            desktop::quit,
            updates::check_update,
            updates::install_update,
        ])
        .setup(move |app| {
            if let Err(error) = desktop::open_window(app.handle()) {
                desktop::show_start_error(&error.to_string());
                std::process::exit(1);
            }
            opened_again.show_window_each_time(app.handle().clone());
            Ok(())
        })
        .on_window_event(desktop::on_window_event)
        .run(context);
    if let Err(error) = result {
        desktop::show_start_error(&error.to_string());
    }
}
