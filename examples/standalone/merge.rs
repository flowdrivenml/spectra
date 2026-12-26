//! Merging alone, over any event type.
//! `cargo run -p spectra-examples --example merge`

use spectra_merge::{BinaryHeapSelector, IterSource, MergePoll, Merger, SourceOrder};

fn main() {
    let sources = [vec![(1, "a"), (4, "d")], vec![(2, "b"), (3, "c")]]
        .map(|events| IterSource::new(events, |event: &(i64, &str)| event.0));
    let mut merger = Merger::<_, BinaryHeapSelector>::new(sources.into(), SourceOrder::Timestamp)
        .expect("two sources");
    let mut order = String::new();
    while let MergePoll::Ready(head) = merger.poll().expect("sorted sources") {
        order.push_str(head.event.1);
    }
    assert_eq!(order, "abcd");
    println!("{order}");
}
