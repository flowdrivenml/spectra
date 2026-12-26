//! Define a computation once and reuse it for correctness tests, differential
//! tests, Criterion benchmarks and isolated trials. Guide: `benchmarks/README.md`.
//!
//! The crate knows nothing about Spectra; suites live in the runner.

#[cfg(feature = "criterion")]
pub mod bench;
pub mod macros;
pub mod measure;
pub mod params;
pub mod suite;
pub mod testing;
pub mod verify;

#[cfg(feature = "criterion")]
pub use criterion;
pub use params::{ParameterKind, ParameterSpec, Params, Value};
pub use suite::{
    BenchmarkCase, BoxedCase, Candidate, DynSuite, Instance, Suite, SuiteInfo, SuiteSet, Work,
    Workload, case, stateless,
};
pub use verify::Mismatch;
