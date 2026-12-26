//! Both selectors against a sort of the whole input.
use spectra_merge::BinaryHeapSelector;
use spectra_merge::HeadSelector;
use spectra_merge::IterSource;
use spectra_merge::Keyed;
use spectra_merge::LinearScanSelector;
use spectra_merge::MergePoll;
use spectra_merge::MergeSource;
use spectra_merge::Merger;
use spectra_merge::MergerError;
use spectra_merge::SourceOrder;
use spectra_merge::SourcePoll;

/// (timestamp, source, position)
type Id = (i64, usize, usize);

fn streams(count: usize, seed: u64) -> Vec<Vec<Id>> {
    let mut state = seed;
    let mut next = move |bound: u64| {
        state = state.wrapping_mul(6364136223846793005).wrapping_add(1);
        (state >> 33) % bound
    };
    (0..count)
        .map(|source| {
            // Uneven activity, empty streams and many equal timestamps.
            let mut time = 0;
            (0..next(40))
                .map(|position| {
                    time += next(3) as i64;
                    (time, source, position as usize)
                })
                .collect()
        })
        .collect()
}

fn merged<H: HeadSelector>(streams: &[Vec<Id>]) -> Vec<Id> {
    let sources = streams
        .iter()
        .map(|events| IterSource::new(events.clone(), |id: &Id| id.0))
        .collect();
    let mut merger = Merger::<_, H>::new(sources, SourceOrder::FullKey).unwrap();
    let mut output = Vec::new();
    loop {
        match merger.poll().unwrap() {
            MergePoll::Ready(head) => output.push(head.event),
            MergePoll::Exhausted => return output,
            MergePoll::Pending => panic!("in-memory sources are never pending"),
        }
    }
}

#[test]
fn strategies_reproduce_a_sort_by_timestamp_rank_and_position() {
    for count in [1, 2, 4, 8, 16, 33, 128] {
        for seed in 0..5 {
            let input = streams(count, seed);
            let mut expected: Vec<Id> = input.iter().flatten().copied().collect();
            expected.sort();
            assert_eq!(
                merged::<BinaryHeapSelector>(&input),
                expected,
                "{count} {seed}"
            );
            assert_eq!(
                merged::<LinearScanSelector>(&input),
                expected,
                "{count} {seed}"
            );
        }
    }
}

struct Script(std::vec::IntoIter<Result<Option<Option<i64>>, &'static str>>);

/// `Ok(Some(Some(t)))` is an event, `Ok(Some(None))` pending, `Ok(None)` the end.
impl MergeSource for Script {
    type Event = i64;
    type Error = &'static str;
    fn poll(&mut self) -> Result<SourcePoll<i64>, &'static str> {
        Ok(match self.0.next().unwrap_or(Ok(None))? {
            Some(Some(time)) => SourcePoll::Ready(Keyed {
                timestamp_ns: time,
                task_rank: 0,
                event_ordinal: time as u64,
                event: time,
            }),
            Some(None) => SourcePoll::Pending,
            None => SourcePoll::Exhausted,
        })
    }
}

fn script(steps: Vec<Result<Option<Option<i64>>, &'static str>>) -> Script {
    Script(steps.into_iter())
}

fn check_states<H: HeadSelector>() {
    let sources = vec![
        script(vec![Ok(Some(Some(5))), Err("lost")]),
        script(vec![Ok(Some(None)), Ok(Some(Some(7)))]),
    ];
    let mut merger = Merger::<_, H>::new(sources, SourceOrder::Timestamp).unwrap();
    // A pending source is neither skipped nor treated as finished.
    assert!(matches!(merger.poll().unwrap(), MergePoll::Pending));
    assert!(matches!(merger.poll().unwrap(), MergePoll::Ready(h) if h.event == 5));
    assert!(matches!(
        merger.poll(),
        Err(MergerError::Source {
            source_index: 0,
            ..
        })
    ));
    assert!(matches!(merger.poll(), Err(MergerError::Failed)));

    let sources = vec![script(vec![Ok(Some(Some(9))), Ok(Some(Some(8)))])];
    let mut merger = Merger::<_, H>::new(sources, SourceOrder::Timestamp).unwrap();
    merger.poll().unwrap();
    assert!(matches!(merger.poll(), Err(MergerError::Merge(_))));
}

#[test]
fn pending_failed_and_regressing_sources() {
    check_states::<BinaryHeapSelector>();
    check_states::<LinearScanSelector>();
}
