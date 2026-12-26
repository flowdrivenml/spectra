//! A rejected depth message must leave no trace in the book or the sequence.
use serde_json::json;
use spectra_canonical_v1::Exchange;
use spectra_normalize::formats::depth::DepthContext;
use spectra_normalize::formats::depth::DepthProcessor;

use crate::support;

fn processor(instrument_id: i64) -> spectra_core::error::Result<DepthProcessor> {
    let job = support::migration::template("bybit.spot.spot.depth:BTCUSDT").unwrap();
    let task = &job.tasks[0];
    DepthProcessor::new(
        &task.normalizations,
        task.instrument.clone(),
        DepthContext {
            exchange: Exchange::Bybit,
            instrument_id,
            symbol: task.symbol.clone(),
            stream_id: task.stream_id.0.clone(),
        },
        spectra_historical::normalize::resolve_sequence_policy(task).unwrap(),
    )
}

/// The context is stamped on every emitted level, so an unusable one must not be
/// able to reject a message after it has reached the book.
#[test]
fn invalid_context_cannot_leave_a_partial_message() {
    let message = json!({"type":"snapshot","ts":1,"cts":1,
        "data":{"s":"BTCUSDT","u":100,"b":[["10","1"]],"a":[["11","1"]]}});
    assert!(processor(1).unwrap().process_record(&message).is_ok());
    if let Ok(mut processor) = processor(0) {
        assert!(processor.process_record(&message).is_err());
        assert!(
            !processor.book().is_initialized(),
            "a rejected message still initialized the book"
        );
    }
}
