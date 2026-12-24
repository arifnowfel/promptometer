#[path = "licences.rs"]
mod licences;

const COMMANDS: &[&str] = &[
    "run_ccusage",
    "ccusage_version",
    "read_user_configs",
    "write_config",
    "read_settings",
    "write_settings",
    "set_settings_aside",
    "history_notice",
    "load_history",
    "save_history",
    "clear_history",
    "set_tray",
    "notify",
    "get_autostart",
    "set_autostart",
    "quit",
    "check_update",
    "install_update",
];

fn main() {
    // ccusage.exe itself is copied next to the app by tauri.conf.json > bundle > resources.
    let package = licences::read_json("../node_modules/@ccusage/ccusage-win32-x64/package.json");
    let version = package["version"].as_str().expect("ccusage has no version");
    println!("cargo:rustc-env=CCUSAGE_VERSION={version}");

    licences::write("gen/LICENSES.txt", version);

    let manifest = tauri_build::AppManifest::new().commands(COMMANDS);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest)).unwrap();
}
