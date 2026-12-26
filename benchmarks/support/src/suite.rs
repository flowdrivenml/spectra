//! A suite: one computation, its implementations, inputs and correctness rules.

use std::{
    hash::{Hash, Hasher},
    panic::{AssertUnwindSafe, catch_unwind},
    sync::Arc,
};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::{
    measure::{self, Measurement},
    params::{ParameterSpec, Params},
    verify::Mismatch,
};

/// The measured region. Its output is dropped outside the measurement.
pub type Run<O> = Box<dyn FnOnce() -> O>;

/// Build fresh state, outside the measurement, and return the measured region.
pub type Prepare<I, O> = fn(Arc<I>, &Params) -> Run<O>;

pub struct Candidate<I, O> {
    pub id: &'static str,
    pub prepare: Prepare<I, O>,
}

/// Amount of work in one run.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
pub struct Work {
    pub operations: u64,
    pub events: u64,
    pub bytes: u64,
}

/// A named set of input conditions, read from a TOML manifest.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Workload {
    pub id: String,
    pub suite: String,
    /// `fixture`, `generated`, `adversarial` or `recorded`.
    pub kind: String,
    pub description: String,
    /// Bumped when the generator changes what it produces.
    pub generator_version: u32,
    pub seed: u64,
    #[serde(default)]
    pub parameters: Params,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Manifest {
    workload: Workload,
}

impl Workload {
    pub fn parse(manifest: &str) -> Result<Self, String> {
        toml::from_str::<Manifest>(manifest)
            .map(|manifest| manifest.workload)
            .map_err(|error| format!("invalid workload manifest: {error}"))
    }
}

pub struct Suite<I, O> {
    pub id: &'static str,
    /// Includes the revision, for example `merge.head_selection.v1`.
    pub contract: &'static str,
    pub description: &'static str,
    /// What one event is.
    pub unit: &'static str,
    /// The first entry is the reference.
    pub implementations: Vec<Candidate<I, O>>,
    pub parameters: Vec<ParameterSpec>,
    pub workloads: Vec<Workload>,
    pub generate: fn(&Params, u64) -> Result<I, String>,
    /// Name recorded with results, and the comparison itself.
    pub equivalence: (&'static str, fn(&O, &O) -> Result<(), Mismatch>),
    /// Rules every output must satisfy, the reference's included.
    pub invariants: fn(&I, &O) -> Result<(), Mismatch>,
    pub work: fn(&I) -> Work,
    /// Exists to test the framework; hidden from ordinary listings.
    pub test_only: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct SuiteInfo {
    pub id: &'static str,
    pub contract: &'static str,
    pub description: &'static str,
    pub unit: &'static str,
    pub verification: &'static str,
    pub reference: &'static str,
    pub implementations: Vec<&'static str>,
    pub parameters: Vec<ParameterSpec>,
    pub workloads: Vec<Workload>,
    pub test_only: bool,
}

/// A suite with its input generated.
pub trait Instance {
    fn digest(&self) -> &str;
    fn work(&self) -> Work;
    fn parameters(&self) -> &Params;
    /// Compare with the reference and check invariants.
    fn verify(&self, implementation: &str) -> Result<(), Failure>;
    fn measure(
        &self,
        implementation: &str,
        warmup: u32,
        iterations: u32,
    ) -> Result<Measurement, Failure>;
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Failure {
    /// The output is wrong.
    Incorrect(Mismatch),
    /// No usable output: unknown implementation or panic.
    Failed(String),
}

/// The type-erased view used by the runner and macros.
pub trait DynSuite {
    fn info(&self) -> SuiteInfo;
    fn instance(&self, params: &Params, seed: u64) -> Result<Box<dyn Instance + '_>, String>;
}

struct Generated<'a, I, O> {
    suite: &'a Suite<I, O>,
    input: Arc<I>,
    params: Params,
    digest: String,
}

/// SHA-256 over what `Hash` feeds it; stable for one build and architecture.
struct Sha(Sha256);

impl Hasher for Sha {
    fn finish(&self) -> u64 {
        0
    }
    fn write(&mut self, bytes: &[u8]) {
        self.0.update(bytes);
    }
}

fn guard<T>(run: impl FnOnce() -> T) -> Result<T, Failure> {
    catch_unwind(AssertUnwindSafe(run)).map_err(|panic| {
        let text = panic
            .downcast_ref::<String>()
            .map(String::as_str)
            .or_else(|| panic.downcast_ref::<&str>().copied())
            .unwrap_or("panic");
        Failure::Failed(format!("panicked: {text}"))
    })
}

impl<I, O> Suite<I, O> {
    fn find(&self, id: &str) -> Result<&Candidate<I, O>, Failure> {
        self.implementations
            .iter()
            .find(|candidate| candidate.id == id)
            .ok_or_else(|| Failure::Failed(format!("{} has no implementation {id}", self.id)))
    }
}

impl<I: Hash, O> DynSuite for Suite<I, O> {
    fn info(&self) -> SuiteInfo {
        SuiteInfo {
            id: self.id,
            contract: self.contract,
            description: self.description,
            unit: self.unit,
            verification: self.equivalence.0,
            reference: self.implementations.first().map_or("", |c| c.id),
            implementations: self.implementations.iter().map(|c| c.id).collect(),
            parameters: self.parameters.clone(),
            workloads: self.workloads.clone(),
            test_only: self.test_only,
        }
    }

    fn instance(&self, params: &Params, seed: u64) -> Result<Box<dyn Instance + '_>, String> {
        let params = Params::resolve(&self.parameters, [params])?;
        let input = (self.generate)(&params, seed)?;
        let mut hasher = Sha(Sha256::new());
        input.hash(&mut hasher);
        let digest = hex(&hasher.0.finalize());
        Ok(Box::new(Generated {
            suite: self,
            input: Arc::new(input),
            params,
            digest,
        }))
    }
}

pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

impl<I, O> Instance for Generated<'_, I, O> {
    fn digest(&self) -> &str {
        &self.digest
    }
    fn work(&self) -> Work {
        (self.suite.work)(&self.input)
    }
    fn parameters(&self) -> &Params {
        &self.params
    }

    fn verify(&self, implementation: &str) -> Result<(), Failure> {
        let candidate = self.suite.find(implementation)?;
        let reference = &self.suite.implementations[0];
        let run = |c: &Candidate<I, O>| guard(|| (c.prepare)(self.input.clone(), &self.params)());
        let expected = run(reference)?;
        let actual = run(candidate)?;
        (self.suite.invariants)(&self.input, &actual)
            .and_then(|()| (self.suite.equivalence.1)(&expected, &actual))
            .map_err(Failure::Incorrect)
    }

    fn measure(
        &self,
        implementation: &str,
        warmup: u32,
        iterations: u32,
    ) -> Result<Measurement, Failure> {
        let candidate = self.suite.find(implementation)?;
        guard(|| {
            measure::run(warmup, iterations, || {
                (candidate.prepare)(self.input.clone(), &self.params)
            })
        })
    }
}

/// All suites of an executable, with unique identifiers.
#[derive(Default)]
pub struct SuiteSet(Vec<Box<dyn DynSuite>>);

impl SuiteSet {
    pub fn add(&mut self, suite: impl DynSuite + 'static) -> Result<(), String> {
        let info = suite.info();
        if self.0.iter().any(|other| other.info().id == info.id) {
            return Err(format!("duplicate suite {}", info.id));
        }
        let mut ids = info.implementations.clone();
        ids.sort_unstable();
        ids.dedup();
        if ids.is_empty() || ids.len() != info.implementations.len() {
            return Err(format!(
                "{}: implementation ids must be unique and present",
                info.id
            ));
        }
        if let Some(workload) = info.workloads.iter().find(|w| w.suite != info.id) {
            return Err(format!(
                "workload {} belongs to {}",
                workload.id, workload.suite
            ));
        }
        self.0.push(Box::new(suite));
        Ok(())
    }

    pub fn iter(&self) -> impl Iterator<Item = &dyn DynSuite> {
        self.0.iter().map(Box::as_ref)
    }

    pub fn get(&self, id: &str) -> Result<&dyn DynSuite, String> {
        self.iter()
            .find(|suite| suite.info().id == id)
            .ok_or_else(|| {
                let ids: Vec<_> = self.iter().map(|s| s.info().id).collect();
                format!("unknown suite {id}; available: {}", ids.join(", "))
            })
    }
}
