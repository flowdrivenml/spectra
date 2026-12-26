use crate::merge::depth::stream::DepthEventRef;

// -----------------------------------------------------------------------------
// Deterministic chronological ordering
// -----------------------------------------------------------------------------

pub use spectra_merge::MergeKey;

/// The ordering key of a depth event in a stream of the given rank.
pub fn depth_merge_key(event: &DepthEventRef, stream_rank: u32) -> MergeKey {
    MergeKey {
        timestamp_ns: event.event.event_timestamp_ns,
        stream_rank,
        task_rank: event.task_id,
        event_ordinal: event.event.event_ordinal,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn orders_events_chronologically() {
        let earlier = MergeKey {
            timestamp_ns: 100,
            stream_rank: 3,
            task_rank: 0,
            event_ordinal: 1,
        };

        let later = MergeKey {
            timestamp_ns: 200,
            stream_rank: 0,
            task_rank: 0,
            event_ordinal: 1,
        };

        assert!(earlier < later);
    }

    #[test]
    fn resolves_equal_timestamps_by_stream_rank() {
        let first = MergeKey {
            timestamp_ns: 100,
            stream_rank: 0,
            task_rank: 0,
            event_ordinal: 1,
        };

        let second = MergeKey {
            timestamp_ns: 100,
            stream_rank: 1,
            task_rank: 0,
            event_ordinal: 1,
        };

        assert!(first < second);
    }

    #[test]
    fn resolves_equal_timestamps_within_stream() {
        let first = MergeKey {
            timestamp_ns: 100,
            stream_rank: 0,
            task_rank: 0,
            event_ordinal: 10,
        };

        let second = MergeKey {
            timestamp_ns: 100,
            stream_rank: 0,
            task_rank: 1,
            event_ordinal: 1,
        };

        assert!(first < second);
    }
}
