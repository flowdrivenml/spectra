//! What a result was measured on. No user names, host names or absolute paths.

use std::{path::Path, process::Command};

use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use spectra_bench_support::suite::hex;

const ROOT: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../..");

fn git(args: &[&str]) -> Option<Vec<u8>> {
    let output = Command::new("git")
        .args(["-C", ROOT])
        .args(args)
        .output()
        .ok()?;
    output.status.success().then_some(output.stdout)
}

fn digest_file(path: &Path) -> Option<String> {
    Some(hex(&Sha256::digest(std::fs::read(path).ok()?)))
}

fn field(file: &str, name: &str) -> Option<String> {
    let text = std::fs::read_to_string(file).ok()?;
    let line = text.lines().find(|line| line.starts_with(name))?;
    Some(line.split_once(':')?.1.trim().to_owned())
}

/// Source and build identity. Unknown values are `null`.
pub fn build() -> Value {
    let commit =
        git(&["rev-parse", "HEAD"]).map(|out| String::from_utf8_lossy(&out).trim().to_owned());
    let status = git(&["status", "--porcelain"]);
    let dirty = status.as_ref().map(|out| !out.is_empty());
    // Tracked modifications; untracked files are covered by the executable digest.
    let diff = git(&["diff", "HEAD"]).map(|out| hex(&Sha256::digest(out)));
    json!({
        "git_commit": commit,
        "dirty": dirty,
        "source_diff_sha256": diff,
        "cargo_lock_sha256": digest_file(&Path::new(ROOT).join("Cargo.lock")),
        "executable_sha256": std::env::current_exe().ok().and_then(|p| digest_file(&p)),
        "rustc": env!("SPECTRA_RUSTC"),
        "profile": env!("SPECTRA_BUILD_PROFILE"),
        "opt_level": env!("SPECTRA_BUILD_OPT_LEVEL"),
        "target": env!("SPECTRA_BUILD_TARGET"),
        "rustflags": env!("SPECTRA_BUILD_RUSTFLAGS"),
        "count_allocations": cfg!(feature = "count-allocations"),
        "bench_domains": crate::suites::DOMAINS,
        "instrumentation": false,
    })
}

pub fn machine() -> Value {
    let kernel = std::fs::read_to_string("/proc/sys/kernel/osrelease")
        .ok()
        .map(|text| text.trim().to_owned());
    json!({
        "cpu": field("/proc/cpuinfo", "model name"),
        "cores": std::thread::available_parallelism().ok().map(std::num::NonZero::get),
        "os": std::env::consts::OS,
        "arch": std::env::consts::ARCH,
        "kernel": kernel,
        "memory": field("/proc/meminfo", "MemTotal"),
    })
}
