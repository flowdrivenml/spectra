//! Head selection: which pending source has the smallest key.
//!
//! [`HeadQueue`](super::HeadQueue) owns validation and state; a selector only
//! orders the heads. Keys are unique because the stream rank is the source index.

use std::{cmp::Reverse, collections::BinaryHeap};

use super::MergeKey;

pub trait HeadSelector {
    fn with_sources(count: usize) -> Self;
    /// Offer the head of a source that currently has none.
    fn insert(&mut self, key: MergeKey, source_index: usize);
    /// The smallest offered head.
    fn peek(&self) -> Option<(MergeKey, usize)>;
    /// Remove the head `peek` returns.
    fn pop(&mut self);
}

/// O(log sources) per event.
#[derive(Debug)]
pub struct BinaryHeapSelector {
    pub(super) heap: BinaryHeap<Reverse<(MergeKey, usize)>>,
}

impl HeadSelector for BinaryHeapSelector {
    fn with_sources(count: usize) -> Self {
        Self {
            heap: BinaryHeap::with_capacity(count),
        }
    }
    fn insert(&mut self, key: MergeKey, source_index: usize) {
        self.heap.push(Reverse((key, source_index)));
    }
    fn peek(&self) -> Option<(MergeKey, usize)> {
        self.heap.peek().map(|&Reverse(entry)| entry)
    }
    fn pop(&mut self) {
        self.heap.pop();
    }
}

/// O(sources) per event over one contiguous array.
#[derive(Debug)]
pub struct LinearScanSelector {
    heads: Vec<Option<MergeKey>>,
    minimum: Option<(MergeKey, usize)>,
}

impl HeadSelector for LinearScanSelector {
    fn with_sources(count: usize) -> Self {
        Self {
            heads: vec![None; count],
            minimum: None,
        }
    }
    fn insert(&mut self, key: MergeKey, source_index: usize) {
        self.heads[source_index] = Some(key);
        if self.minimum.is_none_or(|(minimum, _)| key < minimum) {
            self.minimum = Some((key, source_index));
        }
    }
    fn peek(&self) -> Option<(MergeKey, usize)> {
        self.minimum
    }
    fn pop(&mut self) {
        if let Some((_, index)) = self.minimum.take() {
            self.heads[index] = None;
        }
        for (index, head) in self.heads.iter().enumerate() {
            if let Some(key) = *head
                && self.minimum.is_none_or(|(minimum, _)| key < minimum)
            {
                self.minimum = Some((key, index));
            }
        }
    }
}
