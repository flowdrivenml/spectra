//! The versioned request and result of one isolated trial.

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use spectra_bench_support::{Params, SuiteInfo, SuiteSet, Workload, suite::Failure};

use crate::environment;

/// Version of requests.
pub const SCHEMA_VERSION: u32 = 1;
/// Version of result records. 2 added the contract's measurement boundary,
/// cache policy and compiled domains.
pub const RESULT_SCHEMA_VERSION: u32 = 2;

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Request {
    pub schema_version: u32,
    #[serde(default)]
    pub trial_id: Option<String>,
    pub suite: String,
    pub implementation: String,
    /// A built-in workload id.
    #[serde(default)]
    pub workload: Option<String>,
    /// Or the text of an external manifest.
    #[serde(default)]
    pub manifest: Option<String>,
    #[serde(default)]
    pub parameters: Params,
    #[serde(default)]
    pub seed: Option<u64>,
    #[serde(default = "warmup")]
    pub warmup: u32,
    #[serde(default = "iterations")]
    pub iterations: u32,
}

fn warmup() -> u32 {
    2
}
fn iterations() -> u32 {
    10
}

/// Trial states. A runner reports the state it ended in; `planned` and
/// `timed_out` are recorded by the orchestrator.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Status {
    Planned,
    Rejected,
    Prepared,
    Running,
    Failed,
    TimedOut,
    Incorrect,
    Verified,
}

struct Plan {
    info: SuiteInfo,
    workload: Option<Workload>,
    params: Params,
    seed: u64,
}

fn plan(suites: &SuiteSet, request: &Request) -> Result<Plan, String> {
    if request.schema_version != SCHEMA_VERSION {
        return Err(format!(
            "unsupported schema_version {}",
            request.schema_version
        ));
    }
    if request.iterations == 0 {
        return Err("iterations must be positive".into());
    }
    let info = suites.get(&request.suite)?.info();
    if !info
        .implementations
        .contains(&request.implementation.as_str())
    {
        return Err(format!(
            "unknown implementation {}; available: {}",
            request.implementation,
            info.implementations.join(", ")
        ));
    }
    let workload = match (&request.workload, &request.manifest) {
        (Some(_), Some(_)) => return Err("give a workload or a manifest, not both".into()),
        (Some(id), None) => Some(
            info.workloads
                .iter()
                .find(|w| &w.id == id)
                .cloned()
                .ok_or_else(|| format!("unknown workload {id} for {}", info.id))?,
        ),
        (None, Some(text)) => {
            let workload = Workload::parse(text)?;
            if workload.suite != info.id {
                return Err(format!("workload belongs to {}", workload.suite));
            }
            Some(workload)
        }
        (None, None) => None,
    };
    let base = workload
        .as_ref()
        .map(|w| w.parameters.clone())
        .unwrap_or_default();
    let params = Params::resolve(&info.parameters, [&base, &request.parameters])?;
    let seed = request
        .seed
        .or(workload.as_ref().map(|w| w.seed))
        .unwrap_or(1);
    Ok(Plan {
        info,
        workload,
        params,
        seed,
    })
}

/// Check a request without generating input.
///
/// # Errors
/// With the reason it would be rejected.
pub fn validate(suites: &SuiteSet, request: &Request) -> Result<(), String> {
    plan(suites, request).map(|_| ())
}

/// Verify, then measure only if correct. Verification time is not measured.
/// Every outcome is a record; this does not fail.
pub fn execute(suites: &SuiteSet, request: &Request, measure: bool) -> Value {
    let mut record = json!({
        "schema_version": RESULT_SCHEMA_VERSION,
        "trial_id": request.trial_id,
        "suite": request.suite,
        "implementation": request.implementation,
        "build": environment::build(),
        "environment": environment::machine(),
        "measurement": null,
    });
    let finish = |mut record: Value, status: Status, reason: Option<String>| {
        record["status"] = json!(status);
        record["reason"] = json!(reason);
        record
    };
    let plan = match plan(suites, request) {
        Ok(plan) => plan,
        Err(reason) => return finish(record, Status::Rejected, Some(reason)),
    };
    let suite = suites.get(&request.suite).expect("planned suite");
    let instance = match suite.instance(&plan.params, plan.seed) {
        Ok(instance) => instance,
        Err(reason) => return finish(record, Status::Rejected, Some(reason)),
    };
    record["contract"] = json!(plan.info.contract);
    record["reference"] = json!(plan.info.reference);
    record["unit"] = json!(plan.info.unit);
    record["verification"] = json!({ "policy": plan.info.verification, "mismatch": null });
    record["workload"] = json!({
        "id": plan.workload.as_ref().map(|w| w.id.clone()),
        "generator_version": plan.workload.as_ref().map(|w| w.generator_version),
        "input_sha256": instance.digest(),
        "seed": plan.seed,
    });
    record["parameters"] = json!(instance.parameters());
    record["parameter_kinds"] = plan
        .info
        .parameters
        .iter()
        .map(|p| (p.name.to_owned(), json!(p.kind)))
        .collect::<serde_json::Map<_, _>>()
        .into();
    record["work"] = json!(instance.work());
    record["measurement_settings"] = json!({
        "warmup": request.warmup,
        "iterations": request.iterations,
        "boundary": {
            "level": plan.info.level,
            "timed": "execute",
            "excluded": ["preparation", "output drop", "state drop", "verification"],
        },
        // Warmup runs in the measuring process; nothing drops OS caches.
        "cache_policy": "warm_process",
    });

    let failed = |record: Value, failure: Failure| match failure {
        Failure::Incorrect(mismatch) => {
            let mut record = record;
            let reason = mismatch.to_string();
            record["verification"]["mismatch"] = json!(mismatch);
            finish(record, Status::Incorrect, Some(reason))
        }
        Failure::Failed(reason) => finish(record, Status::Failed, Some(reason)),
    };
    if let Err(failure) = instance.verify(&request.implementation) {
        return failed(record, failure);
    }
    if measure {
        match instance.measure(&request.implementation, request.warmup, request.iterations) {
            Ok(measurement) => record["measurement"] = json!(measurement),
            Err(failure) => return failed(record, failure),
        }
    }
    finish(record, Status::Verified, None)
}
