//! Scoped measurement owned by the worker that records it.
//!
//! A [`Recorder`] is passed to the code being measured. There are no globals,
//! atomics or channels on the recording path. With no feature enabled the
//! recorder is zero-sized and [`measure!`] is exactly its expression.
//!
//! ```
//! use spectra_instrumentation::{Recorder, measure};
//! let recorder = Recorder::default();
//! let total: u32 = measure!(recorder, "sum", [1, 2, 3].iter().sum());
//! assert_eq!(total, 6);
//! ```
//!
//! Scopes belong around stages and batches. Around single events the clock
//! reads cost more than most of the work.

#[cfg(any(feature = "measure-time", feature = "measure-allocations"))]
mod enabled;
#[cfg(any(feature = "measure-time", feature = "measure-allocations"))]
pub use enabled::{Recorder, Scope};

#[cfg(not(any(feature = "measure-time", feature = "measure-allocations")))]
mod disabled {
    use super::Stage;

    #[derive(Debug, Default)]
    pub struct Recorder;

    /// Ends when dropped.
    #[derive(Debug)]
    pub struct Scope;

    impl Recorder {
        #[inline(always)]
        pub fn scope(&self, _name: &'static str) -> Scope {
            Scope
        }
        /// Nothing is recorded in this build.
        pub fn stages(&self) -> Vec<Stage> {
            Vec::new()
        }
    }
}
#[cfg(not(any(feature = "measure-time", feature = "measure-allocations")))]
pub use disabled::{Recorder, Scope};

/// Whether this build records anything.
pub const ENABLED: bool = cfg!(any(
    feature = "measure-time",
    feature = "measure-allocations"
));

/// Totals of every scope of one name.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Stage {
    pub name: &'static str,
    pub entries: u64,
    /// `None` when time is not measured.
    pub nanoseconds: Option<u64>,
    /// Allocator calls inside the scope; `None` when not measured. Zero unless
    /// the program installs [`CountingAllocator`].
    pub allocations: Option<u64>,
}

#[cfg(feature = "measure-allocations")]
mod allocator;
#[cfg(feature = "measure-allocations")]
pub use allocator::CountingAllocator;

/// Evaluate an expression once inside a named scope. `?`, `return` and borrows
/// behave as without the macro; an early exit still ends the scope.
#[macro_export]
macro_rules! measure {
    ($recorder:expr, $name:expr, $value:expr) => {{
        let _scope = $recorder.scope($name);
        $value
    }};
}

/// Measure from here to the end of the enclosing block.
#[macro_export]
macro_rules! measure_scope {
    ($recorder:expr, $name:expr) => {
        let _scope = $recorder.scope($name);
    };
}
