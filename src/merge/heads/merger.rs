//! In-memory merging of application-provided sources; no files or job.

use super::{HeadQueue, HeadSelector, MergeError, MergeKey, MergePoll, SelectedHead};

/// One event with the parts of its key that the source decides.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Keyed<E> {
    pub timestamp_ns: i64,
    /// Orders source files or tasks within one stream.
    pub task_rank: u64,
    pub event_ordinal: u64,
    pub event: E,
}

/// What a source can say now. Failure is the `Err` of [`MergeSource::poll`].
#[derive(Debug)]
pub enum SourcePoll<E> {
    Ready(Keyed<E>),
    /// Nothing yet; this is not the end of the source.
    Pending,
    Exhausted,
}

pub trait MergeSource {
    type Event;
    type Error;
    fn poll(&mut self) -> Result<SourcePoll<Self::Event>, Self::Error>;
}

/// What each source must keep nondecreasing.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SourceOrder {
    /// The event time. Ranks and ordinals may restart, as at source boundaries.
    Timestamp,
    /// The whole key.
    FullKey,
}

#[derive(Debug, thiserror::Error)]
pub enum MergerError<E> {
    #[error(transparent)]
    Merge(#[from] MergeError),
    #[error("merge source {source_index} failed: {error}")]
    Source { source_index: usize, error: E },
    #[error("merge already failed; no further events are produced")]
    Failed,
}

/// Merge sources by (timestamp, source index, task rank, ordinal).
///
/// Chronological order is not evidence of real-world causality. An error is
/// final: the merger cannot tell what a failed source would have produced.
pub struct Merger<S: MergeSource, H: HeadSelector> {
    sources: Vec<S>,
    queue: HeadQueue<S::Event, H>,
    order: SourceOrder,
    last: Vec<Option<MergeKey>>,
    awaiting: Vec<usize>,
    failed: bool,
}

impl<S: MergeSource, H: HeadSelector> Merger<S, H> {
    pub fn new(sources: Vec<S>, order: SourceOrder) -> Result<Self, MergeError> {
        let count = sources.len();
        Ok(Self {
            queue: HeadQueue::with_selector(count)?,
            sources,
            order,
            last: vec![None; count],
            awaiting: (0..count).rev().collect(),
            failed: false,
        })
    }

    /// The next event, `Pending` while any active source has no head, or the end.
    pub fn poll(&mut self) -> Result<MergePoll<S::Event>, MergerError<S::Error>> {
        if self.failed {
            return Err(MergerError::Failed);
        }
        let result = self.step();
        self.failed = result.is_err();
        result
    }

    fn step(&mut self) -> Result<MergePoll<S::Event>, MergerError<S::Error>> {
        while let Some(&index) = self.awaiting.last() {
            let polled = self.sources[index]
                .poll()
                .map_err(|error| MergerError::Source {
                    source_index: index,
                    error,
                })?;
            match polled {
                SourcePoll::Pending => return Ok(MergePoll::Pending),
                SourcePoll::Exhausted => self.queue.finish_source(index)?,
                SourcePoll::Ready(head) => {
                    let key = MergeKey::new(
                        head.timestamp_ns,
                        index as u32,
                        head.task_rank,
                        head.event_ordinal,
                    );
                    if let Some(previous) = self.last[index]
                        && match self.order {
                            SourceOrder::Timestamp => key.timestamp_ns < previous.timestamp_ns,
                            SourceOrder::FullKey => key < previous,
                        }
                    {
                        return Err(MergeError::SourceRegression {
                            source_index: index,
                            previous,
                            current: key,
                        }
                        .into());
                    }
                    self.last[index] = Some(key);
                    self.queue.push(index, key, head.event)?;
                }
            }
            self.awaiting.pop();
        }
        let poll = self.queue.next_head()?;
        if let MergePoll::Ready(SelectedHead { source_index, .. }) = &poll {
            self.awaiting.push(*source_index);
        }
        Ok(poll)
    }
}

/// An in-memory source over an iterator; ordinals are positions.
pub struct IterSource<I, F> {
    events: std::iter::Enumerate<I>,
    timestamp: F,
}

impl<I: Iterator, F: Fn(&I::Item) -> i64> IterSource<I, F> {
    pub fn new(events: impl IntoIterator<IntoIter = I>, timestamp: F) -> Self {
        Self {
            events: events.into_iter().enumerate(),
            timestamp,
        }
    }
}

impl<I: Iterator, F: Fn(&I::Item) -> i64> MergeSource for IterSource<I, F> {
    type Event = I::Item;
    type Error = std::convert::Infallible;
    fn poll(&mut self) -> Result<SourcePoll<I::Item>, Self::Error> {
        Ok(match self.events.next() {
            Some((ordinal, event)) => SourcePoll::Ready(Keyed {
                timestamp_ns: (self.timestamp)(&event),
                task_rank: 0,
                event_ordinal: ordinal as u64,
                event,
            }),
            None => SourcePoll::Exhausted,
        })
    }
}
