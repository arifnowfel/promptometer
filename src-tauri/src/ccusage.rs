//! Runs the bundled ccusage: only the four reports of core/refresh.ts, without a shell or a window.

use serde::Serialize;
use std::io::Read;
use std::os::windows::io::AsRawHandle;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};
use windows::Win32::Foundation::{CloseHandle, HANDLE, WAIT_OBJECT_0};
use windows::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JobObjectExtendedLimitInformation,
    SetInformationJobObject,
};
use windows::Win32::System::Threading::{CREATE_NO_WINDOW, WaitForSingleObject};

const MAX_OUTPUT: u64 = 256 * 1024 * 1024;

#[derive(Debug, PartialEq, Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum RunResult {
    Done {
        code: i32,
        stdout: String,
        stderr: String,
    },
    Timeout,
    Missing,
    TooLarge,
}

/// `is_our_config`: whether a path came from write_config.
pub fn is_allowed(args: &[String], is_our_config: impl Fn(&str) -> bool) -> bool {
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let [
        report @ ..,
        "--timezone",
        timezone,
        "--offline" | "--no-offline",
        "--config",
        config,
    ] = args.as_slice()
    else {
        return false;
    };
    let is_mode = |mode: &str| matches!(mode, "auto" | "calculate" | "display");
    let is_hours = |hours: &str| (1..=24).any(|n: u8| n.to_string() == hours);
    let report_allowed = match report {
        [
            "daily",
            "--json",
            "--by-agent",
            "--sections",
            "daily,session",
        ]
        | ["claude", "session", "--json"] => true,
        ["claude", "daily", "--instances", "--json", "--mode", mode] => is_mode(mode),
        [
            "blocks",
            "--json",
            "--mode",
            mode,
            "--session-length",
            hours,
        ] => is_mode(mode) && is_hours(hours),
        _ => false,
    };
    report_allowed && is_timezone(timezone) && is_our_config(config)
}

/// Such as UTC, America/Port-au-Prince or Etc/GMT+5
fn is_timezone(name: &str) -> bool {
    name.len() <= 64
        && name.starts_with(|c: char| c.is_ascii_alphabetic())
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"/_+-".contains(&b))
}

pub fn program() -> PathBuf {
    #[cfg(debug_assertions)]
    if let Some(program) = std::env::var_os("AUD_CCUSAGE_BIN").filter(|program| !program.is_empty())
    {
        return program.into();
    }
    std::env::current_exe()
        .unwrap_or_default()
        .with_file_name("ccusage.exe")
}

pub fn run(program: &Path, args: &[String], timeout: Duration) -> RunResult {
    let deadline = Instant::now() + timeout;
    let mut command = Command::new(program);
    #[cfg(debug_assertions)]
    if program
        .extension()
        .is_some_and(|extension| extension == "mjs")
    {
        command = Command::new("node");
        command.arg(program);
    }
    command
        .args(args)
        .env("CCUSAGE_TELEMETRY_DISABLED", "1")
        .env("DO_NOT_TRACK", "1")
        .env("NO_COLOR", "1")
        // Makes ccusage say on stderr when it could not fetch live prices.
        .env("LOG_LEVEL", "5")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .creation_flags(CREATE_NO_WINDOW.0);
    // Ends the program when dropped, and with this process, however that ends.
    let Ok(job) = Job::new() else {
        return RunResult::Missing;
    };
    let Ok(mut child) = command.spawn() else {
        return RunResult::Missing;
    };
    if job.add(&child).is_err() {
        let _ = child.kill();
        return RunResult::Missing;
    }

    let (sender, receiver) = mpsc::channel();
    let pipes: [Box<dyn Read + Send>; 2] = [
        Box::new(child.stdout.take().unwrap()),
        Box::new(child.stderr.take().unwrap()),
    ];
    for (index, pipe) in pipes.into_iter().enumerate() {
        let sender = sender.clone();
        std::thread::spawn(move || {
            let mut bytes = Vec::new();
            let _ = pipe.take(MAX_OUTPUT + 1).read_to_end(&mut bytes);
            let _ = sender.send((index, bytes));
        });
    }
    let time_left = || deadline.saturating_duration_since(Instant::now());
    let mut output = [Vec::new(), Vec::new()];
    for _ in 0..2 {
        match receiver.recv_timeout(time_left()) {
            Ok((_, bytes)) if bytes.len() as u64 > MAX_OUTPUT => return RunResult::TooLarge,
            Ok((index, bytes)) => output[index] = bytes,
            Err(_) => return RunResult::Timeout,
        }
    }
    let wait = unsafe {
        WaitForSingleObject(
            HANDLE(child.as_raw_handle()),
            time_left().as_millis() as u32,
        )
    };
    if wait != WAIT_OBJECT_0 {
        return RunResult::Timeout;
    }
    let code = child
        .wait()
        .ok()
        .and_then(|status| status.code())
        .unwrap_or(-1);
    let [stdout, stderr] = output.map(|bytes| match String::from_utf8(bytes) {
        Ok(text) => text,
        Err(error) => String::from_utf8_lossy(error.as_bytes()).into_owned(),
    });
    RunResult::Done {
        code,
        stdout,
        stderr,
    }
}

struct Job(HANDLE);

impl Job {
    fn new() -> windows::core::Result<Self> {
        let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        unsafe {
            let job = Self(CreateJobObjectW(None, None)?);
            SetInformationJobObject(
                job.0,
                JobObjectExtendedLimitInformation,
                (&raw const limits).cast(),
                size_of_val(&limits) as u32,
            )?;
            Ok(job)
        }
    }

    fn add(&self, child: &Child) -> windows::core::Result<()> {
        unsafe { AssignProcessToJobObject(self.0, HANDLE(child.as_raw_handle())) }
    }
}

impl Drop for Job {
    fn drop(&mut self) {
        let _ = unsafe { CloseHandle(self.0) };
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::TempDir;
    use std::fs;

    const CONFIG: &str = "C:\\Users\\Zoë K\\ccusage-config-1.json";
    const TAIL: [&str; 5] = [
        "--timezone",
        "Asia/Taipei",
        "--no-offline",
        "--config",
        CONFIG,
    ];
    const REPORTS: [&[&str]; 4] = [
        &[
            "daily",
            "--json",
            "--by-agent",
            "--sections",
            "daily,session",
        ],
        &["claude", "session", "--json"],
        &["claude", "daily", "--instances", "--json", "--mode", "auto"],
        &[
            "blocks",
            "--json",
            "--mode",
            "display",
            "--session-length",
            "24",
        ],
    ];

    fn allowed(args: &[&str]) -> bool {
        let args: Vec<String> = args.iter().map(|arg| arg.to_string()).collect();
        is_allowed(&args, |path| path == CONFIG)
    }
    fn strings(args: &[&str]) -> Vec<String> {
        args.iter().map(|arg| arg.to_string()).collect()
    }

    #[test]
    fn allows_the_four_reports() {
        for report in REPORTS {
            assert!(allowed(&[report, &TAIL].concat()), "{report:?}");
        }
        for timezone in [
            "UTC",
            "America/Port-au-Prince",
            "Etc/GMT+5",
            "America/Argentina/Buenos_Aires",
            "EST5EDT",
        ] {
            assert!(
                allowed(
                    &[
                        REPORTS[1],
                        &["--timezone", timezone, "--offline", "--config", CONFIG]
                    ]
                    .concat()
                ),
                "{timezone}"
            );
        }
    }

    #[test]
    fn refuses_everything_else() {
        let good = [REPORTS[3], &TAIL].concat();
        // any single argument that is missing, repeated or changed
        for i in 0..good.len() {
            let mut args = good.clone();
            args.remove(i);
            assert!(!allowed(&args), "without {}", good[i]);
            args = good.clone();
            args.insert(i, good[i]);
            assert!(!allowed(&args), "twice {}", good[i]);
            for bad in [
                "",
                "--help",
                "--jq",
                "C:\\x.json",
                "1 & calc",
                "--mode=auto",
                "AUTO",
                "0",
                "25",
                "05",
                "+5",
                "-1",
                "5.0",
                "../x y",
            ] {
                if good[i] == "Asia/Taipei" && bad == "AUTO" {
                    continue; // could be a timezone
                }
                args = good.clone();
                args[i] = bad;
                assert!(!allowed(&args), "{bad} instead of {}", good[i]);
            }
        }
        assert!(!allowed(&[]));
        assert!(!allowed(&TAIL));
        assert!(!allowed(&[&["statusline"], &TAIL[..]].concat()));
        let long = format!("A{}", "a".repeat(64));
        for timezone in [
            "Europe/London;x",
            "-x",
            "+05:30",
            "UTC\n",
            "Zoë",
            long.as_str(),
        ] {
            assert!(
                !allowed(
                    &[
                        REPORTS[1],
                        &["--timezone", timezone, "--offline", "--config", CONFIG]
                    ]
                    .concat()
                ),
                "{timezone:?}"
            );
        }
    }

    #[test]
    fn json_matches_the_host_contract() {
        let json = |result| serde_json::to_string(&result).unwrap();
        let done = RunResult::Done {
            code: 1,
            stdout: "a".into(),
            stderr: "b".into(),
        };
        assert_eq!(
            json(done),
            r#"{"status":"done","code":1,"stdout":"a","stderr":"b"}"#
        );
        assert_eq!(json(RunResult::Timeout), r#"{"status":"timeout"}"#);
        assert_eq!(json(RunResult::Missing), r#"{"status":"missing"}"#);
        assert_eq!(json(RunResult::TooLarge), r#"{"status":"tooLarge"}"#);
    }

    #[test]
    fn returns_output_and_exit_code_with_its_variables_set() {
        let folder = TempDir::new("run 日本 folder");
        let script = folder.path().join("fake cc.mjs");
        fs::write(
            &script,
            "const e = process.env
             console.log(JSON.stringify([process.argv.slice(2), e.CCUSAGE_TELEMETRY_DISABLED, e.DO_NOT_TRACK, e.NO_COLOR, e.LOG_LEVEL]))
             console.error('ü warning')
             process.exitCode = 3",
        )
        .unwrap();
        let result = run(
            &script,
            &strings(&["a b", "\"q\"", "é"]),
            Duration::from_secs(20),
        );
        let stdout = "[[\"a b\",\"\\\"q\\\"\",\"é\"],\"1\",\"1\",\"1\",\"5\"]\n".into();
        assert_eq!(
            result,
            RunResult::Done {
                code: 3,
                stdout,
                stderr: "ü warning\n".into()
            }
        );
    }

    #[test]
    fn runs_the_real_program_from_a_folder_with_unusual_letters() {
        let folder = TempDir::new("Пользователь ü 1");
        let program = folder.path().join("ccusage.exe");
        let packaged = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../node_modules/@ccusage/ccusage-win32-x64/bin/ccusage.exe");
        fs::copy(packaged, &program).unwrap();
        let config = folder.path().join("ccusage-config.json");
        fs::write(&config, "{}").unwrap();
        let args = strings(&[
            "blocks",
            "--json",
            "--offline",
            "--config",
            config.to_str().unwrap(),
        ]);
        // no logs of the person running the tests are read
        unsafe { std::env::set_var("CLAUDE_CONFIG_DIR", folder.path()) };
        fs::create_dir(folder.path().join("projects")).unwrap();
        let result = run(&program, &args, Duration::from_secs(60));
        let RunResult::Done {
            code,
            stdout,
            stderr,
        } = result
        else {
            panic!("{result:?}")
        };
        assert_eq!(code, 0, "{stderr}");
        assert!(
            serde_json::from_str::<serde_json::Value>(&stdout).unwrap()["blocks"].is_array(),
            "{stdout}"
        );
    }

    #[test]
    fn reports_a_missing_program() {
        assert_eq!(
            run(
                Path::new("C:\\no such\\ccusage.exe"),
                &[],
                Duration::from_secs(5)
            ),
            RunResult::Missing
        );
        let folder = TempDir::new("not a program");
        let file = folder.path().join("ccusage.exe");
        fs::write(&file, "text").unwrap();
        assert_eq!(run(&file, &[], Duration::from_secs(5)), RunResult::Missing);
    }

    #[test]
    fn stops_a_slow_program_and_what_it_started() {
        let folder = TempDir::new("slow");
        let (script, beats) = (folder.path().join("slow.mjs"), folder.path().join("beats"));
        // starts another process that writes to a file five times a second
        fs::write(
            &script,
            "import { spawn } from 'node:child_process'
             import { appendFileSync } from 'node:fs'
             if (process.argv[3]) setInterval(() => appendFileSync(process.argv[2], '.'), 200)
             else { spawn(process.execPath, [process.argv[1], process.argv[2], 'child'], { stdio: 'inherit' }); setInterval(() => {}, 1000) }",
        )
        .unwrap();
        let started = Instant::now();
        assert_eq!(
            run(
                &script,
                &strings(&[beats.to_str().unwrap()]),
                Duration::from_secs(3)
            ),
            RunResult::Timeout
        );
        assert!(started.elapsed() < Duration::from_secs(4));
        std::thread::sleep(Duration::from_millis(300));
        let size = fs::metadata(&beats)
            .expect("the inner process should have started")
            .len();
        assert!(size > 0);
        std::thread::sleep(Duration::from_millis(1000));
        assert_eq!(fs::metadata(&beats).unwrap().len(), size);
    }

    #[test]
    fn stops_a_program_that_writes_too_much() {
        let folder = TempDir::new("large");
        let script = folder.path().join("large.mjs");
        fs::write(&script, "const text = 'x'.repeat(1 << 20); const more = () => { while (process.stdout.write(text)); process.stdout.once('drain', more) }; more()").unwrap();
        assert_eq!(
            run(&script, &[], Duration::from_secs(60)),
            RunResult::TooLarge
        );
    }
}
