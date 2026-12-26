//! Registration, selection, diagnostics and parity with direct execution.
use spectra_canonical_v1::CompactProfile;
use spectra_canonical_v1::DecimalProfile;
use spectra_merge::BinaryHeapSelector;
use spectra_merge::LinearScanSelector;
use spectra_pipeline::Observation;
use spectra_pipeline::run;
use spectra_registry::Capability;
use spectra_registry::ComponentConfig;
use spectra_registry::Registry;
use spectra_registry::RegistryError;

use crate::fixture;

fn prepared(text: &str) -> Result<Vec<Observation>, String> {
    let registry = Registry::builtin().map_err(|e| e.to_string())?;
    let pipeline = ComponentConfig::parse(text)
        .and_then(|config| config.plan(&registry))
        .and_then(|plan| plan.prepare())
        .map_err(|e| e.to_string())?;
    let input = fixture::input();
    pipeline
        .check_contexts(&input.contexts)
        .map_err(|e| e.to_string())?;
    let mut observed = Vec::new();
    pipeline
        .run(&input, &mut |observation| observed.push(observation))
        .map_err(|e| e.to_string())?;
    Ok(observed)
}

#[test]
fn every_configured_selection_matches_direct_typed_execution() {
    let mut direct = Vec::new();
    run::<DecimalProfile, BinaryHeapSelector>(&fixture::input(), None, |o| direct.push(o)).unwrap();
    for profile in ["decimal", "compact_integer"] {
        for merge in ["binary_heap", "linear_scan"] {
            let text =
                format!("[canonical]\nprofile='{profile}'\n[merge]\nimplementation='{merge}'\n");
            assert_eq!(prepared(&text).unwrap(), direct, "{profile} {merge}");
        }
    }
    let mut compact = Vec::new();
    run::<CompactProfile, LinearScanSelector>(&fixture::input(), None, |o| compact.push(o))
        .unwrap();
    assert_eq!(compact, direct);
}

#[test]
fn invalid_selections_are_diagnosed_and_never_substituted() {
    let registry = Registry::builtin().unwrap();
    for (text, expected) in [
        (
            "[merge]\nimplementation='loser_tree'",
            "available: merge.binary_heap, merge.linear_scan",
        ),
        ("[merge]\nrevision=2", "implements contract revision"),
        ("[merge]\nordering='causal'", "unsupported execution mode"),
        (
            "[canonical]\nprofile='float'",
            "available: decimal, compact_integer",
        ),
        (
            "[canonical.price]\nrepresentation='integer_ticks'",
            "incompatible representation",
        ),
        (
            "[canonical.timestamp]\nrepresentation='micros'",
            "unix_ns_i64",
        ),
        ("[conversion]\nmax_hops=0", "outside 1..=8"),
        ("[merge]\nspeed='fast'", "unknown field"),
    ] {
        let error = ComponentConfig::parse(text)
            .and_then(|config| config.plan(&registry))
            .map(|_| ())
            .unwrap_err()
            .to_string();
        assert!(error.contains(expected), "{text}: {error}");
    }
    assert!(matches!(
        registry.check_capabilities("merge.binary_heap", &[Capability::PriceView]),
        Err(RegistryError::MissingCapability { .. })
    ));
}

#[test]
fn compact_profile_reports_missing_context_before_processing() {
    let registry = Registry::builtin().unwrap();
    let pipeline = ComponentConfig::parse("[canonical]\nprofile='compact_integer'")
        .unwrap()
        .plan(&registry)
        .unwrap()
        .prepare()
        .unwrap();
    let mut contexts = spectra_canonical_v1::ContextTable::default();
    let mut stream = fixture::input()
        .contexts
        .get(spectra_canonical_v1::StreamKey(0))
        .unwrap()
        .clone();
    stream.numeric.lot_size = None;
    contexts.register(stream).unwrap();
    assert!(matches!(
        pipeline.check_contexts(&contexts),
        Err(RegistryError::MissingContext(_))
    ));
}

#[test]
fn registration_is_deterministic_and_rejects_duplicates() {
    let ids = |registry: &Registry| registry.components().map(|c| c.id).collect::<Vec<_>>();
    let registry = Registry::builtin().unwrap();
    assert_eq!(ids(&registry), ids(&Registry::builtin().unwrap()));
    let mut duplicate = Registry::builtin().unwrap();
    assert!(matches!(
        spectra_registry::register_components(&mut duplicate),
        Err(RegistryError::Duplicate(_))
    ));
}

#[test]
fn example_configurations_behave_as_their_comments_say() {
    for (text, valid) in [
        (
            include_str!("../../../../migration/configs/components/reference.toml"),
            true,
        ),
        (
            include_str!("../../../../migration/configs/components/compact.toml"),
            true,
        ),
        (
            include_str!("../../../../migration/configs/components/linear-scan.toml"),
            true,
        ),
        (
            include_str!("../../../../migration/configs/components/invalid.toml"),
            false,
        ),
    ] {
        assert_eq!(prepared(text).is_ok(), valid, "{text}");
    }
}
