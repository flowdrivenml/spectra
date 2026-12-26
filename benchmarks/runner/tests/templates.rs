//! The files in `benchmarks/examples/` compile and pass.
#[path = "../../examples/stateful_suite.rs"]
mod stateful_suite;
#[path = "../../examples/stateless_suite.rs"]
mod stateless_suite;

use proptest::prelude::*;
use spectra_bench_support::{spectra_compare, spectra_test, verify::exact};

spectra_test!(
    name: stateless,
    suite: stateless_suite::suite(),
    parameters: { elements: [0, 1, 7, 1000] },
);
spectra_test!(
    name: stateful,
    suite: stateful_suite::suite(),
    parameters: { updates: [0, 1, 500] },
);

/// Template: a differential test of two functions.
#[test]
fn differential() {
    spectra_compare! {
        reference: |x: &u32| u64::from(*x) * 2,
        candidate: |x: &u32| u64::from(*x) << 1,
        inputs: [0, 1, u32::MAX],
        equivalence: exact,
    }
}

// Template: a property-based test.
proptest! {
    #[test]
    fn a_sum_does_not_depend_on_order(mut values in prop::collection::vec(0_u64..1_000, 0..100)) {
        let forward: u64 = values.iter().sum();
        values.reverse();
        prop_assert_eq!(forward, values.iter().sum::<u64>());
    }
}
