//! Timing and resource metrics. An unavailable metric says why; it is not zero.

use std::{
    alloc::{GlobalAlloc, Layout, System},
    hint::black_box,
    sync::atomic::{AtomicBool, AtomicU64, Ordering::Relaxed},
    time::Instant,
};

use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(untagged)]
pub enum Metric {
    Value { value: u64 },
    Unavailable { unavailable: &'static str },
}

#[derive(Debug, Clone, Serialize)]
pub struct Measurement {
    /// Wall time of each `execute` call, in order.
    pub samples_ns: Vec<u64>,
    /// Process CPU time over the whole loop, preparation and drops included.
    pub cpu_ns: Metric,
    /// Peak resident memory of the whole process, not of the kernel alone.
    pub peak_rss_bytes: Metric,
    /// Allocations during `execute`: the median over samples. Counters are
    /// process-wide, so the runner measures on one thread.
    pub allocations: Metric,
    pub allocated_bytes: Metric,
    /// The same for building the state and for dropping state and output.
    pub prepare_allocations: Metric,
    pub drop_allocations: Metric,
}

static ALLOCATIONS: AtomicU64 = AtomicU64::new(0);
static ALLOCATED: AtomicU64 = AtomicU64::new(0);
static INSTALLED: AtomicBool = AtomicBool::new(false);

/// Install as `#[global_allocator]` in a measurement build only: the counters
/// slow allocation down, so timings from such a build are not comparable.
pub struct CountingAllocator;

// SAFETY: every operation is delegated to `System` with unchanged arguments.
unsafe impl GlobalAlloc for CountingAllocator {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        count(layout.size());
        unsafe { System.alloc(layout) }
    }
    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        unsafe { System.dealloc(ptr, layout) }
    }
    unsafe fn realloc(&self, ptr: *mut u8, layout: Layout, size: usize) -> *mut u8 {
        count(size);
        unsafe { System.realloc(ptr, layout, size) }
    }
}

fn count(bytes: usize) {
    INSTALLED.store(true, Relaxed);
    ALLOCATIONS.fetch_add(1, Relaxed);
    ALLOCATED.fetch_add(bytes as u64, Relaxed);
}

/// A field of `/proc/self/status` given in kB.
fn status_kb(name: &str) -> Metric {
    std::fs::read_to_string("/proc/self/status")
        .ok()
        .and_then(|text| {
            let line = text.lines().find(|line| line.starts_with(name))?;
            line.split_whitespace().nth(1)?.parse::<u64>().ok()
        })
        .map_or(
            Metric::Unavailable {
                unavailable: "no /proc/self/status",
            },
            |kb| Metric::Value { value: kb * 1024 },
        )
}

/// Nanoseconds this process has run, from the scheduler's accounting.
fn cpu_ns() -> Option<u64> {
    let text = std::fs::read_to_string("/proc/self/schedstat").ok()?;
    text.split_whitespace().next()?.parse().ok()
}

fn counters() -> (u64, u64) {
    (ALLOCATIONS.load(Relaxed), ALLOCATED.load(Relaxed))
}

fn median(mut values: Vec<u64>) -> u64 {
    values.sort_unstable();
    values.get(values.len() / 2).copied().unwrap_or_default()
}

/// Only `execute` is timed. `prepare` runs once per sample, so state is never
/// reused; output and state are dropped after the timer stops.
pub fn run<S, O>(
    warmup: u32,
    iterations: u32,
    mut prepare: impl FnMut() -> S,
    mut execute: impl FnMut(&mut S) -> O,
) -> Measurement {
    for _ in 0..warmup {
        black_box(execute(&mut prepare()));
    }
    let count = iterations as usize;
    let mut samples_ns = Vec::with_capacity(count);
    let [mut prepared, mut calls, mut bytes, mut dropped] =
        std::array::from_fn(|_| Vec::with_capacity(count));
    let cpu_before = cpu_ns();
    for _ in 0..iterations {
        let start_prepare = counters();
        let mut state = prepare();
        let before = counters();
        let start = Instant::now();
        let output = black_box(execute(&mut state));
        let elapsed = start.elapsed();
        let after = counters();
        drop(output);
        drop(state);
        let end = counters();
        samples_ns.push(u64::try_from(elapsed.as_nanos()).unwrap_or(u64::MAX));
        prepared.push(before.0 - start_prepare.0);
        calls.push(after.0 - before.0);
        bytes.push(after.1 - before.1);
        dropped.push(end.0 - after.0);
    }
    let counted = |values| {
        if INSTALLED.load(Relaxed) {
            Metric::Value {
                value: median(values),
            }
        } else {
            Metric::Unavailable {
                unavailable: "built without allocation counting",
            }
        }
    };
    Measurement {
        samples_ns,
        cpu_ns: match (cpu_before, cpu_ns()) {
            (Some(before), Some(after)) => Metric::Value {
                value: after.saturating_sub(before),
            },
            _ => Metric::Unavailable {
                unavailable: "no /proc/self/schedstat",
            },
        },
        peak_rss_bytes: status_kb("VmHWM:"),
        allocations: counted(calls),
        allocated_bytes: counted(bytes),
        prepare_allocations: counted(prepared),
        drop_allocations: counted(dropped),
    }
}
