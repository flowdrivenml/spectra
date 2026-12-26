//! The infrastructure itself.
#![cfg(all(feature = "bench-merging", feature = "bench-normalize-depth"))]
use std::sync::Arc;

use spectra_bench::{
    all,
    suites::{merge, selftest},
    trial::{self, Request, Status},
};
use spectra_bench_support::{
    DynSuite, Params, SuiteSet, Value, spectra_compare, testing,
    verify::{Tolerance, exact, exact_sequence, logical},
};

fn request(json: serde_json::Value) -> Request {
    serde_json::from_value(json).unwrap()
}

fn selftest_request(implementation: &str) -> Request {
    request(serde_json::json!({
        "schema_version": 1, "suite": "framework.selftest",
        "implementation": implementation, "warmup": 0, "iterations": 3
    }))
}

#[test]
fn a_wrong_candidate_is_reported_and_never_measured() {
    let suites = all().unwrap();
    let record = trial::execute(&suites, &selftest_request("drops_last"), true);
    assert_eq!(record["status"], serde_json::json!(Status::Incorrect));
    assert_eq!(record["verification"]["mismatch"]["field"], "length");
    assert_eq!(record["verification"]["mismatch"]["position"], 15);
    assert!(record["measurement"].is_null());
    let record = trial::execute(&suites, &selftest_request("panics"), true);
    assert_eq!(record["status"], "failed");
    assert!(
        record["reason"]
            .as_str()
            .unwrap()
            .contains("intentional failure")
    );
    let record = trial::execute(&suites, &selftest_request("copy"), true);
    assert_eq!(record["status"], "verified");
    assert_eq!(
        record["measurement"]["samples_ns"]
            .as_array()
            .unwrap()
            .len(),
        3
    );
}

#[test]
#[should_panic(expected = "reproduce: cargo run -p spectra-bench -- verify")]
fn a_failing_suite_test_says_how_to_reproduce_it() {
    testing::check_suite(&selftest::suite(), &["drops_last"], &[], 1);
}

#[test]
fn requests_are_validated_before_any_work() {
    let suites = all().unwrap();
    let base = serde_json::json!({"schema_version": 1, "suite": "merge.head_selection",
        "implementation": "binary_heap"});
    let with = |key: &str, value: serde_json::Value| {
        let mut request_json = base.clone();
        request_json[key] = value;
        trial::validate(&suites, &request(request_json))
    };
    assert!(trial::validate(&suites, &request(base.clone())).is_ok());
    for (key, value, expected) in [
        ("schema_version", 2.into(), "schema_version"),
        ("suite", "nope".into(), "available:"),
        (
            "implementation",
            "nope".into(),
            "available: binary_heap, linear_scan",
        ),
        ("workload", "nope".into(), "unknown workload"),
        ("parameters", serde_json::json!({"streams": 0}), "outside"),
        (
            "parameters",
            serde_json::json!({"streams": "many"}),
            "wrong type",
        ),
        (
            "parameters",
            serde_json::json!({"speed": 1}),
            "unknown parameter",
        ),
        (
            "parameters",
            serde_json::json!({"activity": "bursty"}),
            "one of",
        ),
        ("iterations", 0.into(), "positive"),
    ] {
        let error = with(key, value).unwrap_err();
        assert!(error.contains(expected), "{key}: {error}");
    }
    assert!(serde_json::from_value::<Request>(serde_json::json!({"suite": "x"})).is_err());
}

#[test]
fn inputs_are_deterministic_and_identified() {
    let suite = merge::suite();
    let digest = |params: &Params, seed| suite.instance(params, seed).unwrap().digest().to_owned();
    let params = Params::default().with("streams", 3);
    assert_eq!(digest(&params, 5), digest(&params, 5));
    assert_ne!(digest(&params, 5), digest(&params, 6));
    // Implementation parameters do not change the input.
    assert_eq!(
        digest(&params, 5),
        digest(&params.clone().with("output_capacity", 64), 5)
    );
}

#[test]
fn state_is_fresh_for_every_sample() {
    let mut set = SuiteSet::default();
    set.add(spectra_bench::suites::depth::depth()).unwrap();
    // A reused book would reject the repeated snapshot and sequence numbers.
    let suite = set.get("normalize.depth").unwrap();
    let instance = suite
        .instance(&Params::default().with("messages", 20), 1)
        .unwrap();
    assert!(instance.measure("standard", 2, 5).is_ok());
    assert_eq!(instance.work().events, 20);
}

#[test]
fn duplicate_suites_are_refused() {
    let mut set = SuiteSet::default();
    set.add(merge::suite()).unwrap();
    assert!(set.add(merge::suite()).unwrap_err().contains("duplicate"));
}

#[test]
fn comparison_policies() {
    let close = Tolerance {
        absolute: 1e-9,
        relative: 1e-9,
        nan_equals_nan: false,
    };
    assert!(close.close(1.0, 1.0 + 1e-10));
    assert!(close.close(0.0, -0.0));
    assert!(close.close(f64::INFINITY, f64::INFINITY));
    assert!(!close.close(f64::INFINITY, f64::NEG_INFINITY));
    assert!(!close.close(f64::NAN, f64::NAN));
    assert!(
        Tolerance {
            nan_equals_nan: true,
            ..close
        }
        .close(f64::NAN, f64::NAN)
    );
    assert!(
        close
            .sequence(&[None, Some(1.0)], &[None, Some(1.0)])
            .is_ok()
    );
    assert!(close.sequence(&[None], &[Some(0.0)]).is_err());
    assert_eq!(
        exact_sequence(&[1, 2], &[1, 3]).unwrap_err().position,
        Some(1)
    );
    assert!(logical(&[1_u8, 2], &[1_u64, 2], |&a| u64::from(a), |&b| b).is_ok());
    assert_eq!(Value::from(1), Value::Int(1));
    spectra_compare! {
        reference: |values: &Arc<Vec<u32>>| values.iter().sum::<u32>(),
        candidate: |values: &Arc<Vec<u32>>| values.iter().rev().sum::<u32>(),
        inputs: [Arc::new(vec![]), Arc::new(vec![1, 2, 3])],
        equivalence: exact,
    }
}

#[test]
fn oversized_inputs_are_refused_before_they_are_generated() {
    let suite = merge::suite();
    let params = Params::default()
        .with("streams", 4096)
        .with("events_per_stream", 10_000_000);
    let error = suite.instance(&params, 1).err().unwrap();
    assert!(error.contains("over the limit"), "{error}");
}

#[test]
fn a_nondeterministic_candidate_is_rejected() {
    use std::cell::Cell;
    let mut suite = selftest::suite();
    let calls = Cell::new(0_u64);
    suite.implementations.truncate(1);
    suite
        .implementations
        .push(spectra_bench_support::Candidate {
            id: "drifts",
            case: spectra_bench_support::stateless(move |input: &Vec<u64>| {
                calls.set(calls.get() + 1);
                // Right the first time, different afterwards.
                let mut output = input.clone();
                if calls.get() > 1 {
                    output.reverse();
                }
                output
            }),
        });
    let instance = suite.instance(&Params::default(), 1).unwrap();
    let error = format!("{:?}", instance.verify("drifts").unwrap_err());
    assert!(error.contains("not deterministic"), "{error}");
}

#[test]
fn a_result_states_what_was_timed() {
    let record = trial::execute(&all().unwrap(), &selftest_request("copy"), true);
    let settings = &record["measurement_settings"];
    assert_eq!(settings["boundary"]["timed"], "execute");
    assert_eq!(settings["boundary"]["level"], "L0");
    assert_eq!(settings["cache_policy"], "warm_process");
    assert!(record["build"]["bench_domains"].is_array());
}
