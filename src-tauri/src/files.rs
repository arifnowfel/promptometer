//! The data folder, settings.json, and ccusage's config files. Must behave like server/config.ts and server/nodeHost.ts.

use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::env;
use std::ffi::{OsStr, OsString};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use std::{fs, io};

type Env<'a> = &'a dyn Fn(&str) -> Option<OsString>;

pub fn data_dir() -> PathBuf {
    #[cfg(debug_assertions)]
    if let Some(folder) = env_or_none(&|name| env::var_os(name), "AUD_DATA_DIR") {
        return folder.into();
    }
    let base = env_or_none(&|name| env::var_os(name), "APPDATA").map(PathBuf::from);
    base.unwrap_or_else(|| {
        env::home_dir()
            .unwrap_or_default()
            .join("AppData")
            .join("Roaming")
    })
    .join("ai-usage-dashboard")
}

fn env_or_none(env: Env, name: &str) -> Option<OsString> {
    env(name).filter(|value| !value.is_empty())
}

fn milliseconds() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis()
}

pub fn damaged_name(file: &Path) -> String {
    format!(
        "{}.damaged-{}",
        file.file_name().unwrap_or_default().to_string_lossy(),
        milliseconds()
    )
}

/// The page can only save what the files are for.
pub fn check_json_object(text: &str) -> Result<(), String> {
    let is_object = text.len() <= 1024 * 1024
        && serde_json::from_str::<serde_json::Map<String, serde_json::Value>>(text).is_ok();
    if is_object {
        Ok(())
    } else {
        Err("This is not a valid settings file.".into())
    }
}

/// The file is always complete, even if the app is closed while it is written.
fn replace(file: &Path, text: &str) -> io::Result<()> {
    let mut temporary = file.as_os_str().to_owned();
    temporary.push(format!(".{}.tmp", std::process::id()));
    fs::write(&temporary, text)?;
    fs::rename(&temporary, file)
}

pub fn read_settings(data_dir: &Path) -> io::Result<Option<String>> {
    match fs::read(data_dir.join("settings.json")) {
        Ok(bytes) => Ok(Some(String::from_utf8_lossy(&bytes).into_owned())),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}

pub fn write_settings(data_dir: &Path, text: &str) -> io::Result<()> {
    fs::create_dir_all(data_dir)?;
    replace(&data_dir.join("settings.json"), text)
}

pub fn set_settings_aside(data_dir: &Path) -> io::Result<String> {
    let file = data_dir.join("settings.json");
    let kept = damaged_name(&file);
    fs::rename(&file, file.with_file_name(&kept))?;
    Ok(kept)
}

/// The files ccusage looks for, first match first (found by experiment with 20.1.2).
fn config_files(env: Env, cwd: &Path) -> Vec<PathBuf> {
    let get = |name| env_or_none(env, name);
    let home = get("HOME")
        .or_else(|| get("USERPROFILE"))
        .map(PathBuf::from)
        .or_else(env::home_dir)
        .unwrap_or_default();
    let mut folders: Vec<PathBuf> = get("CLAUDE_CONFIG_DIR")
        .unwrap_or_default()
        .to_string_lossy()
        .split(',')
        .map(str::trim)
        .filter(|folder| !folder.is_empty())
        .map(|folder| match folder.strip_prefix('~') {
            Some("") => home.clone(),
            Some(rest) if rest.starts_with(['/', '\\']) => {
                home.join(rest.trim_start_matches(['/', '\\']))
            }
            _ => folder.into(),
        })
        .map(|folder| match folder.parent() {
            Some(parent) if folder.file_name() == Some(OsStr::new("projects")) => parent.into(),
            _ => folder,
        })
        .collect();
    if folders.is_empty() {
        let config_home =
            get("XDG_CONFIG_HOME").map_or_else(|| home.join(".config"), PathBuf::from);
        folders = vec![config_home.join("claude"), home.join(".claude")];
    }
    folders.insert(0, cwd.join(".ccusage"));
    folders
        .into_iter()
        .map(|folder| folder.join("ccusage.json"))
        .collect()
}

/// Contents of the user's own config files, in that order. ccusage skips missing and unreadable ones too.
pub fn read_user_configs() -> Vec<String> {
    let files = config_files(
        &|name| env::var_os(name),
        &env::current_dir().unwrap_or_default(),
    );
    files
        .iter()
        .filter_map(|file| fs::read(file).ok())
        .map(|bytes| String::from_utf8_lossy(&bytes).into_owned())
        .collect()
}

/// The configs of ours for --config.
#[derive(Default)]
pub struct Configs {
    /// Used when the data folder cannot be written; one per run
    spare_folder: Option<PathBuf>,
    written: HashSet<String>,
}

impl Configs {
    pub fn wrote(&self, path: &str) -> bool {
        self.written.contains(path)
    }

    /// Writes a config and returns its path.
    pub fn write(&mut self, data_dir: &Path, text: &str) -> Result<String, String> {
        // Named by content, so that dashboards started in different folders do not overwrite each other's.
        let hash = Sha256::digest(text.as_bytes());
        let start: String = hash[..6].iter().map(|byte| format!("{byte:02x}")).collect();
        let name = format!("ccusage-config-{start}.json");
        let in_data_dir =
            fs::create_dir_all(data_dir).and_then(|()| write_config(&data_dir.join(&name), text));
        let file = match in_data_dir {
            Ok(file) => {
                let _ = remove_old_copies(data_dir, &name); // tried again next time
                file
            }
            Err(_) => {
                let folder = match &self.spare_folder {
                    Some(folder) => folder.clone(),
                    None => {
                        let folder = env::temp_dir().join(format!(
                            "ai-usage-dashboard-{}-{}",
                            std::process::id(),
                            milliseconds()
                        ));
                        fs::create_dir(&folder).map_err(|e| e.to_string())?;
                        self.spare_folder.insert(folder).clone()
                    }
                };
                write_config(&folder.join(&name), text).map_err(|e| e.to_string())?
            }
        };
        let path = file
            .into_os_string()
            .into_string()
            .map_err(|_| "The data folder has a name that cannot be used.")?;
        self.written.insert(path.clone());
        Ok(path)
    }
}

fn write_config(file: &Path, text: &str) -> io::Result<PathBuf> {
    if !fs::read(file).is_ok_and(|old| old == text.as_bytes()) {
        replace(file, text)?;
    }
    Ok(file.into())
}

/// Copies of earlier versions of the user's config. One a day old is not in use by another dashboard's run.
fn remove_old_copies(folder: &Path, current: &str) -> io::Result<()> {
    for entry in fs::read_dir(folder)? {
        let entry = entry?;
        let name = entry.file_name().to_string_lossy().into_owned();
        let is_copy = name
            .strip_prefix("ccusage-config-")
            .and_then(|rest| rest.strip_suffix(".json"))
            .is_some_and(|id| {
                !id.is_empty() && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
            });
        let age = entry.metadata()?.modified()?.elapsed().unwrap_or_default();
        if is_copy && name != current && age > Duration::from_secs(86_400) {
            fs::remove_file(entry.path())?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::TempDir;

    fn found(vars: &[(&str, &str)]) -> Vec<String> {
        let env = |name: &str| {
            vars.iter()
                .find(|(key, _)| *key == name)
                .map(|(_, value)| (*value).into())
        };
        config_files(&env, Path::new("C:\\work"))
            .iter()
            .map(|file| file.to_string_lossy().replace('/', "\\"))
            .collect()
    }

    #[test]
    fn looks_for_configs_where_ccusage_does() {
        assert_eq!(
            found(&[("USERPROFILE", "C:\\Users\\Zoë K")]),
            [
                "C:\\work\\.ccusage\\ccusage.json",
                "C:\\Users\\Zoë K\\.config\\claude\\ccusage.json",
                "C:\\Users\\Zoë K\\.claude\\ccusage.json",
            ]
        );
        // HOME wins, an empty value counts as missing, and XDG_CONFIG_HOME replaces .config
        assert_eq!(
            found(&[
                ("HOME", "C:\\h"),
                ("USERPROFILE", "C:\\u"),
                ("XDG_CONFIG_HOME", "C:\\x"),
                ("CLAUDE_CONFIG_DIR", "")
            ])[1..],
            [
                "C:\\x\\claude\\ccusage.json",
                "C:\\h\\.claude\\ccusage.json",
            ]
        );
        assert_eq!(
            found(&[("HOME", ""), ("USERPROFILE", "C:\\u")])[2],
            "C:\\u\\.claude\\ccusage.json"
        );
    }

    #[test]
    fn follows_claude_config_dir() {
        let vars = [
            ("USERPROFILE", "C:\\u"),
            (
                "CLAUDE_CONFIG_DIR",
                " ~\\a , , D:\\b\\projects,~,~x, C:/c/projects/ ",
            ),
        ];
        assert_eq!(
            found(&vars)[1..],
            [
                "C:\\u\\a\\ccusage.json",
                "D:\\b\\ccusage.json",
                "C:\\u\\ccusage.json",
                "~x\\ccusage.json",
                "C:\\c\\ccusage.json",
            ]
        );
        assert_eq!(
            found(&[("USERPROFILE", "C:\\u"), ("CLAUDE_CONFIG_DIR", " , ")]).len(),
            3
        );
    }

    #[test]
    fn writes_configs_named_by_content_and_removes_old_ones() {
        let folder = TempDir::new("mit Leerzeichen 日本");
        let data = folder.path().join("data");
        let mut configs = Configs::default();
        let first = configs.write(&data, "{}").unwrap();
        // the name the web version gives the same text
        assert_eq!(
            Path::new(&first),
            data.join("ccusage-config-44136fa355b3.json")
        );
        assert_eq!(configs.write(&data, "{}").unwrap(), first);

        let old = SystemTime::now() - Duration::from_secs(90_000);
        for name in [
            "ccusage-config-44136fa355b3.json",
            "ccusage-config-my copy.json",
            "other.json",
        ] {
            fs::write(data.join(name), "{}").unwrap();
            fs::File::options()
                .write(true)
                .open(data.join(name))
                .unwrap()
                .set_modified(old)
                .unwrap();
        }
        fs::write(data.join("ccusage-config-new.json"), "{}").unwrap();
        let second = configs.write(&data, "{\"speed\":\"fast\"}").unwrap();
        let mut names: Vec<_> = fs::read_dir(&data)
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .collect();
        names.sort();
        let current = Path::new(&second).file_name().unwrap().to_str().unwrap();
        let mut expected = vec![
            current,
            "ccusage-config-my copy.json",
            "ccusage-config-new.json",
            "other.json",
        ];
        expected.sort();
        assert_eq!(names, expected);
        assert!(configs.wrote(&second) && !configs.wrote("C:\\other.json"));
    }

    #[test]
    fn uses_one_spare_folder_when_the_data_folder_cannot_be_written() {
        let folder = TempDir::new("spare");
        let blocked = folder.path().join("file");
        fs::write(&blocked, "").unwrap();
        let mut configs = Configs::default();
        let (a, b) = (
            configs.write(&blocked, "{}").unwrap(),
            configs.write(&blocked, "{\"a\":{}}").unwrap(),
        );
        assert_eq!(fs::read_to_string(&b).unwrap(), "{\"a\":{}}");
        assert_eq!(Path::new(&a).parent(), Path::new(&b).parent());
        assert!(configs.wrote(&a) && configs.wrote(&b));
        fs::remove_dir_all(Path::new(&a).parent().unwrap()).unwrap();
    }

    #[test]
    fn reads_replaces_and_sets_aside_settings() {
        let folder = TempDir::new("Настройки 1");
        let data = folder.path().join("made when needed");
        assert_eq!(read_settings(&data).unwrap(), None);
        write_settings(&data, "{\"theme\":\"dark\"}").unwrap();
        write_settings(&data, "{\"theme\":\"light\"}").unwrap();
        assert_eq!(
            read_settings(&data).unwrap().unwrap(),
            "{\"theme\":\"light\"}"
        );
        assert_eq!(fs::read_dir(&data).unwrap().count(), 1); // no temporary file left

        let kept = set_settings_aside(&data).unwrap();
        assert!(kept.starts_with("settings.json.damaged-"));
        assert!(data.join(kept).is_file());
        assert_eq!(read_settings(&data).unwrap(), None);
        assert!(set_settings_aside(&data).is_err());
        fs::create_dir(data.join("settings.json")).unwrap();
        assert!(read_settings(&data).is_err());
    }

    #[test]
    fn saves_only_json_objects() {
        assert!(check_json_object("{\"a\":[1]}").is_ok());
        for bad in [
            "",
            "[]",
            "1",
            "{",
            "@echo off",
            &format!("{{\"a\":\"{}\"}}", "x".repeat(1024 * 1024)),
        ] {
            assert!(check_json_object(bad).is_err());
        }
    }
}
