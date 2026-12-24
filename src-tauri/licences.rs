//! Used by build.rs: gathers the licences of everything in the installer into one text file.

use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};
use std::fmt::Write;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

/// For packages that name their licence without including its text
const NO_TEXT: &str = "\
The source code of the packages above is at the addresses given.
The Mozilla Public License 2.0 (MPL-2.0) is at https://mozilla.org/MPL/2.0/.
The MIT licence:

Copyright (c) the authors of the package

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the \"Software\"), to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software.

THE SOFTWARE IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.";

struct Package {
    name: String,
    licence: String,
    homepage: String,
    folder: PathBuf,
}

pub fn read_json(file: impl AsRef<Path>) -> Value {
    let file = file.as_ref();
    println!("cargo:rerun-if-changed={}", file.display());
    let text = fs::read(file)
        .unwrap_or_else(|e| panic!("{}: {e}. Run npm install first.", file.display()));
    serde_json::from_slice(&text).unwrap_or_else(|e| panic!("{}: {e}", file.display()))
}

pub fn write(file: &str, ccusage_version: &str) {
    println!("cargo:rerun-if-changed=Cargo.lock");
    println!("cargo:rerun-if-changed=licences.rs");
    let mut packages = npm_packages();
    packages.extend(crates());

    // Many packages share one text, so each text is printed once, under the names of its packages.
    let mut texts: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for package in &packages {
        let found = licence_texts(&package.folder, package.licence.contains(" AND "));
        let title = format!(
            "{} ({}) {}",
            package.name, package.licence, package.homepage
        );
        if found.is_empty() {
            texts.entry(String::new()).or_default().push(title);
        } else {
            for text in found {
                texts.entry(text).or_default().push(title.clone());
            }
        }
    }

    let mut out = String::from(
        "Promptometer includes the software below. Thank you to its authors.\r\n\
         SQLite (public domain, https://sqlite.org) is also included.\r\n",
    );
    for (text, mut titles) in texts {
        titles.sort();
        let note = if text.is_empty() { NO_TEXT } else { &text };
        write!(
            out,
            "\r\n{}\r\n{}\r\n\r\n{}\r\n",
            "=".repeat(80),
            titles.join("\r\n"),
            note.replace('\n', "\r\n")
        )
        .unwrap();
    }
    // What is linked in without being a package of its own, and what is inside ccusage.exe
    for name in ["webview2", "rust", "ccusage"] {
        let path = format!("licences/{name}.txt");
        println!("cargo:rerun-if-changed={path}");
        let text = fs::read_to_string(&path).unwrap().replace("\r\n", "\n");
        assert!(
            name != "ccusage" || text.starts_with(&format!("ccusage.exe {ccusage_version} ")),
            "{path} is for another version: run scripts/ccusage-licences.mjs"
        );
        let text = text.trim().replace('\n', "\r\n");
        write!(out, "\r\n{}\r\n{text}\r\n", "=".repeat(80)).unwrap();
    }
    if fs::read_to_string(file).is_ok_and(|old| old == out) {
        return;
    }
    fs::create_dir_all(Path::new(file).parent().unwrap()).unwrap();
    fs::write(file, out).unwrap();
}

/// ccusage, and the packages in the page with their own dependencies.
fn npm_packages() -> Vec<Package> {
    let modules = Path::new("../node_modules");
    let root = read_json("../package.json");
    let mut waiting: Vec<String> = root["dependencies"]
        .as_object()
        .unwrap()
        .keys()
        .cloned()
        .collect();
    waiting.push("@ccusage/ccusage-win32-x64".into());
    let mut seen = BTreeSet::new();
    let mut packages = vec![];
    while let Some(name) = waiting.pop() {
        if !seen.insert(name.clone()) {
            continue;
        }
        let folder = modules.join(&name);
        let json = read_json(folder.join("package.json"));
        if let Some(more) = json["dependencies"].as_object() {
            waiting.extend(more.keys().cloned());
        }
        // Only a starter for the program in @ccusage/..., which is what the installer has
        if name != "ccusage" {
            packages.push(package(&json, folder));
        }
    }
    packages
}

/// The crates compiled into the app, without those used only while building.
fn crates() -> Vec<Package> {
    let output = Command::new(std::env::var("CARGO").unwrap())
        .args([
            "metadata",
            "--format-version=1",
            "--locked",
            "--offline",
            "--filter-platform",
        ])
        .arg(std::env::var("TARGET").unwrap())
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "cargo metadata: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    let json: Value = serde_json::from_slice(&output.stdout).unwrap();
    let by_id = |list: &Value| -> BTreeMap<String, Value> {
        list.as_array()
            .unwrap()
            .iter()
            .map(|item| (item["id"].as_str().unwrap().to_owned(), item.clone()))
            .collect()
    };
    let (all, nodes) = (by_id(&json["packages"]), by_id(&json["resolve"]["nodes"]));
    let root = json["resolve"]["root"].as_str().unwrap();
    let mut waiting = vec![root.to_owned()];
    let mut seen = BTreeSet::new();
    let mut packages = vec![];
    while let Some(id) = waiting.pop() {
        let krate = &all[&id];
        let is_macro = krate["targets"]
            .as_array()
            .unwrap()
            .iter()
            .any(|t| t["kind"][0] == "proc-macro");
        if is_macro || !seen.insert(id.clone()) {
            continue;
        }
        for dep in nodes[&id]["deps"].as_array().unwrap() {
            if dep["dep_kinds"]
                .as_array()
                .unwrap()
                .iter()
                .any(|kind| kind["kind"].is_null())
            {
                waiting.push(dep["pkg"].as_str().unwrap().to_owned());
            }
        }
        if id != root {
            let manifest = Path::new(krate["manifest_path"].as_str().unwrap());
            packages.push(package(krate, manifest.parent().unwrap().into()));
        }
    }
    packages
}

fn package(json: &Value, folder: PathBuf) -> Package {
    let text = |key: &str| json[key].as_str().unwrap_or_default().to_owned();
    let homepage = [
        text("repository"),
        text("homepage"),
        json["repository"]["url"]
            .as_str()
            .unwrap_or_default()
            .to_owned(),
    ];
    Package {
        name: format!("{} {}", text("name"), text("version")),
        licence: text("license"),
        homepage: homepage
            .into_iter()
            .find(|url| !url.is_empty())
            .unwrap_or_default(),
        folder,
    }
}

/// Where a package offers a choice, the MIT licence is enough. With "AND" in its licence, all texts are needed.
fn licence_texts(folder: &Path, all: bool) -> Vec<String> {
    let mut files: Vec<PathBuf> = fs::read_dir(folder)
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .collect();
    files.retain(|file| {
        let name = file.file_name().unwrap().to_string_lossy().to_uppercase();
        file.is_file()
            && ["LICENSE", "LICENCE", "COPYING", "NOTICE", "UNLICENSE"]
                .iter()
                .any(|start| name.starts_with(start))
    });
    files.sort();
    if !all
        && let Some(mit) = files.iter().find(|file| {
            file.file_name()
                .unwrap()
                .to_string_lossy()
                .to_uppercase()
                .contains("MIT")
        })
    {
        files = vec![mit.clone()];
    }
    files
        .iter()
        .map(|file| {
            String::from_utf8_lossy(&fs::read(file).unwrap())
                .replace("\r\n", "\n")
                .trim()
                .to_owned()
        })
        .collect()
}
