//! Price text straight to integer ticks, merged, and consumed. Types and the
//! merge strategy are fixed at compile time: no configuration, registry, files,
//! Parquet or per-event strings.
//!
//! `cargo tree -p spectra-example-production -e normal` lists what it builds.

use spectra_canonical_v1::Ticks;
use spectra_merge::{BinaryHeapSelector, IterSource, MergePoll, Merger, SourceOrder};
use spectra_numerics::parse_fixed;

type Price = Ticks;

/// Ticks of 0.01: parse at that scale, so nothing is rounded or widened.
fn price(text: &str) -> Price {
    Ticks(parse_fixed(text.as_bytes(), 2, "price").expect("a price on the tick grid"))
}

fn main() {
    let venues: [&[(i64, &str)]; 2] = [
        &[(1, "100.00"), (4, "100.03")],
        &[(2, "100.02"), (3, "99.99")],
    ];
    let sources = venues.map(|events| {
        IterSource::new(
            events.iter().map(|&(time, text)| (time, price(text))),
            |event: &(i64, Price)| event.0,
        )
    });
    let mut merger = Merger::<_, BinaryHeapSelector>::new(sources.into(), SourceOrder::Timestamp)
        .expect("two sources");
    let mut previous = None;
    let mut largest_step = 0;
    while let MergePoll::Ready(head) = merger.poll().expect("sorted sources") {
        let (_, Ticks(ticks)) = head.event;
        if let Some(previous) = previous {
            largest_step = largest_step.max(i64::abs(ticks - previous));
        }
        previous = Some(ticks);
    }
    assert_eq!(largest_step, 4);
    println!("largest step: {largest_step} ticks");
}
