//! history.db, shared with the web version. Must behave like server/history.ts; both may have the file open.

use rusqlite::types::ValueRef;
use rusqlite::{Connection, ErrorCode, OptionalExtension, Row, TransactionBehavior};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::Duration;
use std::{fs, io};

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Daily,
    Sessions,
    Projects,
    Blocks,
}

impl Kind {
    fn name(self) -> &'static str {
        match self {
            Kind::Daily => "daily",
            Kind::Sessions => "sessions",
            Kind::Projects => "projects",
            Kind::Blocks => "blocks",
        }
    }
}

#[derive(Deserialize)]
pub struct Wanted {
    pub kind: Kind,
    pub context: String,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct StoredRow {
    pub key: String,
    pub live: bool,
    pub data: String,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredReport {
    pub rows: Vec<StoredRow>,
    pub saved_at: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportChange {
    pub kind: Kind,
    pub context: String,
    pub based_on: Option<String>,
    pub saved_at: String,
    pub put: Vec<StoredRow>,
    pub remove: Vec<String>,
}

pub struct History {
    connection: Connection,
    file: PathBuf,
    /// Set when saved history could not be used on opening.
    pub notice: Option<String>,
    /// The file could not be opened. Every use tries again, since it may only have been busy.
    in_memory: bool,
}

enum OpenError {
    Damaged,
    Other,
}

impl From<rusqlite::Error> for OpenError {
    fn from(error: rusqlite::Error) -> Self {
        match error.sqlite_error_code() {
            Some(ErrorCode::DatabaseCorrupt | ErrorCode::NotADatabase) => Self::Damaged,
            _ => Self::Other,
        }
    }
}

impl History {
    pub fn open(file: &Path) -> Self {
        let history = |connection, notice| Self {
            connection,
            file: file.into(),
            notice,
            in_memory: false,
        };
        if let Some(folder) = file.parent() {
            let _ = fs::create_dir_all(folder); // opening the file reports the problem
        }
        match open_database(file) {
            Ok(connection) => return history(connection, None),
            Err(OpenError::Damaged) => {
                let kept = crate::files::damaged_name(file);
                if fs::rename(file, file.with_file_name(&kept)).is_ok()
                    && let Ok(connection) = open_database(file)
                {
                    let notice = format!(
                        "Your saved history could not be read, so a new one was started. The old file was kept as {kept}."
                    );
                    return history(connection, Some(notice));
                }
            }
            Err(OpenError::Other) => {}
        }
        let Ok(connection) = open_database(Path::new(":memory:")) else {
            panic!("SQLite could not start")
        };
        let notice = "Your saved history could not be opened. Promptometer keeps trying, but new usage is not kept until it can be. Close other copies of Promptometer, and check that its data folder can be written to.";
        Self {
            in_memory: true,
            ..history(connection, Some(notice.into()))
        }
    }

    /// What was kept in memory comes back with the next refresh, which reads all logs.
    fn retry_file(&mut self) {
        if self.in_memory {
            let opened = Self::open(&self.file);
            if !opened.in_memory {
                *self = opened;
            }
        }
    }

    pub fn load(&mut self, wanted: &[Wanted]) -> rusqlite::Result<Vec<StoredReport>> {
        self.retry_file();
        // One transaction, so that saved_at belongs to the rows
        let transaction = self.connection.transaction()?;
        let mut select = transaction
            .prepare("SELECT key, live, data FROM rows WHERE kind = ? AND context = ?")?;
        wanted
            .iter()
            .map(|Wanted { kind, context }| {
                let rows = select.query_map((kind.name(), context), |row| {
                    Ok(StoredRow {
                        key: text(row, 0)?,
                        live: matches!(row.get_ref(1)?, ValueRef::Integer(1)),
                        data: text(row, 2)?,
                    })
                })?;
                Ok(StoredReport {
                    rows: rows.collect::<Result<_, _>>()?,
                    saved_at: saved_at(&transaction, *kind, context)?,
                })
            })
            .collect()
    }

    /// Saves all changes, or none (false) when another copy has saved since they were loaded.
    pub fn save(&mut self, changes: &[ReportChange]) -> rusqlite::Result<bool> {
        self.retry_file();
        // Rolls back when dropped
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        for change in changes {
            if saved_at(&transaction, change.kind, &change.context)? != change.based_on {
                return Ok(false);
            }
        }
        {
            let mut remove = transaction
                .prepare("DELETE FROM rows WHERE kind = ? AND context = ? AND key = ?")?;
            let mut put =
                transaction.prepare("INSERT OR REPLACE INTO rows (kind, context, key, live, data) VALUES (?, ?, ?, ?, ?)")?;
            let mut save = transaction
                .prepare("INSERT OR REPLACE INTO saves (kind, context, at) VALUES (?, ?, ?)")?;
            for ReportChange {
                kind,
                context,
                saved_at,
                put: rows,
                remove: keys,
                ..
            } in changes
            {
                for key in keys {
                    remove.execute((kind.name(), context, key))?;
                }
                for row in rows {
                    put.execute((kind.name(), context, &row.key, row.live, &row.data))?;
                }
                save.execute((kind.name(), context, saved_at))?;
            }
        }
        transaction.commit()?;
        Ok(true)
    }

    pub fn clear(&mut self) -> rusqlite::Result<()> {
        self.retry_file();
        if self.in_memory && self.file.exists() {
            // Not deleted, so do not say it was
            return Err(rusqlite::Error::InvalidPath(self.file.clone()));
        }
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        transaction.execute_batch("DELETE FROM rows; DELETE FROM saves;")?;
        transaction.commit()
    }

    /// They may hold project names.
    pub fn delete_damaged_copies(&mut self) -> io::Result<()> {
        let (Some(folder), Some(name)) = (self.file.parent(), self.file.file_name()) else {
            return Ok(());
        };
        let start = format!("{}.damaged-", name.to_string_lossy());
        for entry in fs::read_dir(folder)? {
            let entry = entry?;
            if entry.file_name().to_string_lossy().starts_with(&start) {
                fs::remove_file(entry.path())?;
                self.notice = None;
            }
        }
        Ok(())
    }
}

fn open_database(file: &Path) -> Result<Connection, OpenError> {
    let connection = Connection::open(file)?;
    connection.busy_timeout(Duration::from_secs(1))?;
    connection.execute_batch(
        "PRAGMA secure_delete = ON;
         CREATE TABLE IF NOT EXISTS rows (
           kind TEXT, context TEXT, key TEXT, live INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (kind, context, key)
         ) WITHOUT ROWID;
         CREATE TABLE IF NOT EXISTS saves (kind TEXT, context TEXT, at TEXT NOT NULL, PRIMARY KEY (kind, context)) WITHOUT ROWID;",
    )?;
    let check: String = connection.query_row("PRAGMA quick_check(1)", (), |row| row.get(0))?;
    if check == "ok" {
        Ok(connection)
    } else {
        Err(OpenError::Damaged)
    }
}

fn saved_at(
    connection: &Connection,
    kind: Kind,
    context: &str,
) -> rusqlite::Result<Option<String>> {
    connection
        .query_row(
            "SELECT at FROM saves WHERE kind = ? AND context = ?",
            (kind.name(), context),
            |row| text(row, 0),
        )
        .optional()
}

/// A damaged value becomes text that core/ rejects as a row, instead of making every row unreadable.
fn text(row: &Row, column: usize) -> rusqlite::Result<String> {
    Ok(match row.get_ref(column)? {
        ValueRef::Text(bytes) | ValueRef::Blob(bytes) => {
            String::from_utf8_lossy(bytes).into_owned()
        }
        _ => String::new(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::{TempDir, WebVersion};
    use std::time::Instant;

    const NOW: &str = "2026-12-25T10:00:00.000Z";

    fn row(key: &str, data: &str) -> StoredRow {
        StoredRow {
            key: key.into(),
            live: true,
            data: data.into(),
        }
    }
    fn change(based_on: Option<&str>, saved_at: &str, put: Vec<StoredRow>) -> ReportChange {
        ReportChange {
            kind: Kind::Daily,
            context: "UTC".into(),
            based_on: based_on.map(Into::into),
            saved_at: saved_at.into(),
            put,
            remove: vec![],
        }
    }
    fn load(history: &mut History) -> StoredReport {
        history
            .load(&[Wanted {
                kind: Kind::Daily,
                context: "UTC".into(),
            }])
            .unwrap()
            .remove(0)
    }

    #[test]
    fn saves_loads_replaces_and_removes_rows_in_key_order() {
        let folder = TempDir::new("новая папка 用户");
        let file = folder.path().join("history.db");
        let mut history = History::open(&file);
        assert_eq!(history.notice, None);
        assert_eq!(
            load(&mut history),
            StoredReport {
                rows: vec![],
                saved_at: None
            }
        );
        assert!(
            history
                .save(&[change(
                    None,
                    NOW,
                    vec![row("b", "{}"), row("a", "{\"é\":1}")]
                )])
                .unwrap()
        );

        let mut second = change(
            Some(NOW),
            "later",
            vec![StoredRow {
                live: false,
                ..row("a", "{\"x\":2}")
            }],
        );
        second.remove = vec!["b".into()];
        assert!(history.save(&[second]).unwrap());
        drop(history);
        let report = load(&mut History::open(&file));
        assert_eq!(
            report,
            StoredReport {
                rows: vec![StoredRow {
                    live: false,
                    ..row("a", "{\"x\":2}")
                }],
                saved_at: Some("later".into())
            }
        );
    }

    #[test]
    fn keeps_kinds_and_contexts_apart() {
        let folder = TempDir::new("contexts");
        let mut history = History::open(&folder.path().join("history.db"));
        let other = ReportChange {
            kind: Kind::Blocks,
            context: "5|auto".into(),
            ..change(None, NOW, vec![row("k", "{}")])
        };
        assert!(history.save(&[other]).unwrap());
        assert!(load(&mut history).rows.is_empty());
        let wanted = [
            Wanted {
                kind: Kind::Blocks,
                context: "5|auto".into(),
            },
            Wanted {
                kind: Kind::Blocks,
                context: "4|auto".into(),
            },
        ];
        let reports = history.load(&wanted).unwrap();
        assert_eq!((reports[0].rows.len(), reports[1].rows.len()), (1, 0));
    }

    #[test]
    fn saves_nothing_when_any_report_has_changed() {
        let folder = TempDir::new("changed");
        let file = folder.path().join("history.db");
        let (mut first, mut second) = (History::open(&file), History::open(&file));
        assert!(
            first
                .save(&[change(None, NOW, vec![row("first", "{}")])])
                .unwrap()
        );

        let fine = ReportChange {
            kind: Kind::Sessions,
            context: String::new(),
            ..change(None, "x", vec![row("s", "{}")])
        };
        assert!(
            !second
                .save(&[fine, change(None, "x", vec![row("lost", "{}")])])
                .unwrap()
        );
        assert_eq!(load(&mut second).rows, [row("first", "{}")]);
        assert_eq!(
            second
                .load(&[Wanted {
                    kind: Kind::Sessions,
                    context: String::new()
                }])
                .unwrap()[0]
                .saved_at,
            None
        );
        // and works again after loading
        assert!(
            second
                .save(&[change(Some(NOW), "x", vec![row("second", "{}")])])
                .unwrap()
        );
        assert_eq!(load(&mut first).rows.len(), 2);
    }

    #[test]
    fn waits_about_a_second_for_a_lock() {
        let folder = TempDir::new("lock");
        let file = folder.path().join("history.db");
        let (mut history, other) = (History::open(&file), History::open(&file));
        other.connection.execute_batch("BEGIN IMMEDIATE").unwrap();
        let started = Instant::now();
        let error = history.save(&[change(None, NOW, vec![])]).unwrap_err();
        assert!(error.to_string().contains("locked"), "{error}");
        assert!(
            (900..4000).contains(&started.elapsed().as_millis()),
            "{:?}",
            started.elapsed()
        );

        // a short lock is no problem
        let release = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(300));
            other.connection.execute_batch("COMMIT").unwrap();
        });
        assert!(history.save(&[change(None, NOW, vec![])]).unwrap());
        release.join().unwrap();
    }

    #[test]
    fn two_copies_saving_at_once_lose_no_rows() {
        let folder = TempDir::new("race");
        let file = folder.path().join("history.db");
        History::open(&file);
        let copies: Vec<_> = (0..2)
            .map(|copy| {
                let file = file.clone();
                std::thread::spawn(move || {
                    let mut history = History::open(&file);
                    assert_eq!(history.notice, None);
                    for i in 0..20 {
                        loop {
                            let based_on = load(&mut history).saved_at;
                            let name = format!("{copy}-{i}");
                            if history
                                .save(&[change(based_on.as_deref(), &name, vec![row(&name, "{}")])])
                                .unwrap()
                            {
                                break;
                            }
                        }
                    }
                })
            })
            .collect();
        copies.into_iter().for_each(|copy| copy.join().unwrap());
        assert_eq!(load(&mut History::open(&file)).rows.len(), 40);
    }

    #[test]
    fn shares_the_file_with_the_web_version() {
        let folder = TempDir::new("both versions ü");
        // The web version creates the file and keeps it open.
        let mut web = WebVersion::start(folder.path());
        web.save("null", "web-1", "from-web");
        let mut history = History::open(&folder.path().join("history.db"));
        assert_eq!(history.notice, None);
        assert_eq!(
            load(&mut history),
            StoredReport {
                rows: vec![row("from-web", "{\"n\":\"ü\"}")],
                saved_at: Some("web-1".into())
            }
        );

        assert!(
            history
                .save(&[change(
                    Some("web-1"),
                    "app-1",
                    vec![row("from-app", "{\"n\":\"ü\"}")]
                )])
                .unwrap()
        );
        assert_eq!(web.save("\"web-1\"", "web-2", "stale"), "changed");
        assert_eq!(web.save("\"app-1\"", "web-2", "again"), "saved");
        assert!(
            !history
                .save(&[change(Some("app-1"), "app-2", vec![])])
                .unwrap()
        );
        assert_eq!(web.keys(), "again,from-app,from-web");
        assert_eq!(load(&mut history).rows.len(), 3);
    }

    #[test]
    fn sets_a_damaged_file_aside_and_deletes_it_on_clear() {
        let folder = TempDir::new("damaged");
        let file = folder.path().join("history.db");
        fs::write(
            &file,
            "this is not a database, and is long enough to be noticed".repeat(100),
        )
        .unwrap();
        let mut history = History::open(&file);
        let notice = history.notice.clone().unwrap();
        let damaged = || {
            fs::read_dir(folder.path())
                .unwrap()
                .filter_map(|e| e.unwrap().file_name().into_string().ok())
                .find(|n| n.contains(".damaged-"))
        };
        let kept = damaged().unwrap();
        assert_eq!(
            notice,
            format!(
                "Your saved history could not be read, so a new one was started. The old file was kept as {kept}."
            )
        );
        assert!(
            history
                .save(&[change(None, NOW, vec![row("a", "{}")])])
                .unwrap()
        );

        history.clear().unwrap();
        history.delete_damaged_copies().unwrap();
        assert_eq!((history.notice.clone(), damaged()), (None, None));
        assert_eq!(
            load(&mut history),
            StoredReport {
                rows: vec![],
                saved_at: None
            }
        );
    }

    #[test]
    fn notices_damage_inside_the_file() {
        let folder = TempDir::new("damaged inside");
        let file = folder.path().join("history.db");
        let rows = (0..500)
            .map(|i| row(&format!("{i:04}"), &"x".repeat(100)))
            .collect();
        assert!(
            History::open(&file)
                .save(&[change(None, NOW, rows)])
                .unwrap()
        );
        let mut bytes = fs::read(&file).unwrap();
        let middle = bytes.len() / 2;
        bytes[middle..middle + 8192].fill(0xAA);
        fs::write(&file, bytes).unwrap();
        assert!(
            History::open(&file)
                .notice
                .unwrap()
                .contains("The old file was kept as history.db.damaged-")
        );
    }

    #[test]
    fn uses_memory_when_the_file_cannot_be_opened() {
        let folder = TempDir::new("blocked");
        fs::create_dir(folder.path().join("history.db")).unwrap();
        let mut history = History::open(&folder.path().join("history.db"));
        assert!(
            history
                .notice
                .as_ref()
                .unwrap()
                .starts_with("Your saved history could not be opened.")
        );
        assert!(
            history
                .save(&[change(None, NOW, vec![row("a", "{}")])])
                .unwrap()
        );
        assert_eq!(load(&mut history).rows.len(), 1);
        assert!(history.clear().is_err()); // the file is still there
        assert!(history.notice.is_some());
    }

    #[test]
    fn uses_the_file_again_once_it_is_no_longer_busy() {
        let folder = TempDir::new("busy at start");
        let file = folder.path().join("history.db");
        let mut other = History::open(&file);
        other
            .save(&[change(None, NOW, vec![row("old", "{}")])])
            .unwrap();
        other.connection.execute_batch("BEGIN EXCLUSIVE").unwrap();
        let mut history = History::open(&file);
        assert!(history.notice.is_some());
        assert!(history.clear().is_err());
        other.connection.execute_batch("COMMIT").unwrap();

        assert_eq!(load(&mut history).rows, [row("old", "{}")]);
        assert_eq!(history.notice, None);
        history.clear().unwrap();
        assert!(load(&mut other).rows.is_empty());
    }

    #[test]
    fn deleted_rows_leave_no_trace_in_the_file() {
        let folder = TempDir::new("secure");
        let file = folder.path().join("history.db");
        let mut history = History::open(&file);
        history
            .save(&[change(None, NOW, vec![row("a", "secret-project-name")])])
            .unwrap();
        let has_secret = || {
            fs::read(&file)
                .unwrap()
                .windows(19)
                .any(|w| w == b"secret-project-name")
        };
        assert!(has_secret());
        history.clear().unwrap();
        assert!(!has_secret());
    }

    #[test]
    fn json_matches_the_host_contract() {
        let changes = r#"[{"kind":"projects","context":"UTC|auto","basedOn":null,"savedAt":"t","put":[{"key":"k","live":false,"data":"{}"}],"remove":["x"]}]"#;
        let change = serde_json::from_str::<Vec<ReportChange>>(changes)
            .unwrap()
            .remove(0);
        assert_eq!(
            (change.kind.name(), change.based_on, change.remove.len()),
            ("projects", None, 1)
        );
        let report = StoredReport {
            rows: change.put,
            saved_at: None,
        };
        assert_eq!(
            serde_json::to_string(&report).unwrap(),
            r#"{"rows":[{"key":"k","live":false,"data":"{}"}],"savedAt":null}"#
        );
    }
}
