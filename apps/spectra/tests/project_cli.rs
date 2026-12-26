//! The project commands through the executable.

use std::{fs, path::Path, process::Command};

const EXAMPLE: &str = concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../migration/configs/crypto-example"
);

fn copy(from: &Path, to: &Path) {
    fs::create_dir_all(to).unwrap();
    for entry in fs::read_dir(from).unwrap() {
        let entry = entry.unwrap();
        let target = to.join(entry.file_name());
        if entry.file_name() == "results" {
            continue;
        } else if entry.file_type().unwrap().is_dir() {
            copy(&entry.path(), &target);
        } else {
            fs::copy(entry.path(), target).unwrap();
        }
    }
}

fn spectra(args: &[&str], config: &Path) -> (bool, String) {
    let output = Command::new(env!("CARGO_BIN_EXE_spectra"))
        .args(args)
        .arg("--config")
        .arg(config)
        .output()
        .unwrap();
    let text = [output.stdout, output.stderr].concat();
    (output.status.success(), String::from_utf8(text).unwrap())
}

#[test]
fn a_project_can_be_inspected_and_run() {
    let dir = tempfile::tempdir().unwrap();
    copy(Path::new(EXAMPLE), dir.path());
    let config = dir.path().join("spectra.toml");
    for (args, expected) in [
        (
            &["config", "explain", "merge.implementation"][..],
            "pipeline file config/pipeline.toml",
        ),
        (&["config", "resolve"], "tick_size = \"0.01\""),
        (&["config", "validate"], "valid"),
        (&["validate"], "valid"),
        (
            &["plan", "--set", "execution.mode=materialized"],
            "event passes: 3",
        ),
        (&["run"], "5 events"),
    ] {
        let (success, text) = spectra(args, &config);
        assert!(success && text.contains(expected), "{args:?}: {text}");
    }
    assert!(dir.path().join("results/output/manifest.json").is_file());
    let (success, text) = spectra(&["run"], &config);
    assert!(!success && text.contains("never overwritten"), "{text}");
}
