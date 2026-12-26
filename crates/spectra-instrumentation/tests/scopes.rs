//! The same assertions hold with and without the features.

use spectra_instrumentation::{ENABLED, Recorder, measure, measure_scope};

fn early(recorder: &Recorder, value: Option<u8>) -> Option<u8> {
    measure_scope!(recorder, "outer");
    let inner = measure!(recorder, "inner", value?);
    Some(inner)
}

#[test]
fn expressions_run_once_and_early_exits_close_scopes() {
    let recorder = Recorder::default();
    let mut runs = 0;
    measure!(recorder, "count", runs += 1);
    assert_eq!(runs, 1);
    assert_eq!(early(&recorder, Some(3)), Some(3));
    assert_eq!(early(&recorder, None), None);
    let stages = recorder.stages();
    if ENABLED {
        let entries = |name| stages.iter().find(|s| s.name == name).map(|s| s.entries);
        assert_eq!(
            (entries("count"), entries("inner"), entries("outer")),
            (Some(1), Some(2), Some(2))
        );
    } else {
        assert!(stages.is_empty());
        assert_eq!(size_of::<Recorder>(), 0);
    }
}
