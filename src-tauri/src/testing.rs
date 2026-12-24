use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicU32, Ordering};
use std::{env, fs};

pub struct TempDir(PathBuf);

impl TempDir {
    pub fn new(name: &str) -> Self {
        static COUNT: AtomicU32 = AtomicU32::new(0);
        let unique = format!(
            "promptometer-test-{}-{}",
            std::process::id(),
            COUNT.fetch_add(1, Ordering::Relaxed)
        );
        let folder = env::temp_dir().join(unique).join(name);
        fs::create_dir_all(&folder).unwrap();
        Self(folder)
    }
    pub fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(self.0.parent().unwrap());
    }
}

/// The real web version's Node code with a history file open, in its own process.
pub struct WebVersion(Child, BufReader<std::process::ChildStdout>);

impl WebVersion {
    pub fn start(data_dir: &Path) -> Self {
        let script = "
            import { createInterface } from 'node:readline'
            const { createNodeHost } = await import(process.env.NODE_HOST)
            const host = createNodeHost({ dataDir: process.env.DATA_DIR })
            const wanted = { kind: 'daily', context: 'UTC' }
            for await (const line of createInterface({ input: process.stdin })) {
                const request = JSON.parse(line)
                console.log(request.save
                    ? await host.saveHistory([{ ...wanted, ...request.save }])
                    : (await host.loadHistory([wanted]))[0].rows.map(r => r.key).sort().join())
            }";
        let host = Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap()
            .join("server")
            .join("nodeHost.ts");
        let mut child = Command::new("node")
            .args(["--input-type=module", "-e", script])
            .env(
                "NODE_HOST",
                format!("file:///{}", host.to_str().unwrap().replace('\\', "/")),
            )
            .env("DATA_DIR", data_dir)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .expect("the tests need Node.js");
        let output = BufReader::new(child.stdout.take().unwrap());
        Self(child, output)
    }

    fn ask(&mut self, request: &str) -> String {
        writeln!(self.0.stdin.as_mut().unwrap(), "{request}").unwrap();
        let mut answer = String::new();
        self.1.read_line(&mut answer).unwrap();
        answer.trim().to_owned()
    }

    pub fn save(&mut self, based_on: &str, saved_at: &str, key: &str) -> String {
        self.ask(&format!(
            r#"{{"save":{{"basedOn":{based_on},"savedAt":"{saved_at}","put":[{{"key":"{key}","live":true,"data":"{{\"n\":\"ü\"}}"}}],"remove":[]}}}}"#
        ))
    }

    pub fn keys(&mut self) -> String {
        self.ask("{}")
    }
}

impl Drop for WebVersion {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}
