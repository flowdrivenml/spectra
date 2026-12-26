//! Bounded chronological head selection, independent of source transport.
pub mod kway;
pub mod merger;
pub mod ordering;
pub mod selector;
pub use kway::{HeadQueue, MergeError, MergePoll, SelectedHead};
pub use merger::{IterSource, Keyed, MergeSource, Merger, MergerError, SourceOrder, SourcePoll};
pub use ordering::MergeKey;
pub use selector::{BinaryHeapSelector, HeadSelector, LinearScanSelector};
