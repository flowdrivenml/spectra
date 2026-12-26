//! Incremental normalization of one stream's files.

use std::{
    cell::RefCell,
    collections::{BTreeMap, VecDeque},
    io::{BufRead, BufReader, Read},
    path::{Path, PathBuf},
    rc::Rc,
};

use csv::ByteRecord;
use sha2::{Digest, Sha256};
use spectra_canonical_v1::StreamContext;
use spectra_normalize::formats::{
    depth::{DepthContext, DepthProcessor},
    trades::{TradeContext, TradeProcessor},
};
use spectra_pipeline::{PipelineError, SourceEvent};

use crate::{
    plan::{Source, Stream},
    timeline,
};

/// Bytes read and their digest, over all files of one stream.
#[derive(Default)]
pub(crate) struct Consumed {
    pub bytes: u64,
    pub digest: Sha256,
}

pub(crate) type Events = Box<dyn Iterator<Item = Result<SourceEvent, PipelineError>>>;

struct Hashed {
    inner: Box<dyn Read>,
    consumed: Rc<RefCell<Consumed>>,
}

impl Read for Hashed {
    fn read(&mut self, buffer: &mut [u8]) -> std::io::Result<usize> {
        let count = self.inner.read(buffer)?;
        let mut consumed = self.consumed.borrow_mut();
        consumed.bytes += count as u64;
        consumed.digest.update(&buffer[..count]);
        Ok(count)
    }
}

fn failed(path: &Path, what: impl std::fmt::Display) -> PipelineError {
    PipelineError::Input(format!("{}: {what}", path.display()))
}

fn open(
    path: &Path,
    member: Option<&str>,
    consumed: &Rc<RefCell<Consumed>>,
) -> Result<Hashed, PipelineError> {
    Ok(Hashed {
        inner: spectra_decode::source::open(path, member).map_err(|e| failed(path, e))?,
        consumed: consumed.clone(),
    })
}

/// Concatenates the records of several files.
struct Files<R> {
    paths: VecDeque<PathBuf>,
    current: Option<R>,
    open: Box<dyn FnMut(&Path) -> Result<R, PipelineError>>,
}

impl<T, R: Iterator<Item = Result<T, PipelineError>>> Iterator for Files<R> {
    type Item = Result<T, PipelineError>;

    fn next(&mut self) -> Option<Self::Item> {
        loop {
            if let Some(item) = self.current.as_mut().and_then(Iterator::next) {
                return Some(item);
            }
            self.current = None;
            let path = self.paths.pop_front()?;
            match (self.open)(&path) {
                Ok(records) => self.current = Some(records),
                Err(error) => return Some(Err(error)),
            }
        }
    }
}

/// Puts records that step back at most `window` nanoseconds into time order,
/// keeping file order among equal times.
struct Reorder<I, T> {
    input: I,
    window: u64,
    limit: usize,
    held: BTreeMap<(i64, u64), T>,
    position: u64,
    newest: i64,
    released: i64,
    done: bool,
}

impl<I, T> Reorder<I, T> {
    fn new(input: I, window: u64, limit: usize) -> Self {
        Self {
            input,
            window,
            limit,
            held: BTreeMap::new(),
            position: 0,
            newest: i64::MIN,
            released: i64::MIN,
            done: false,
        }
    }
}

impl<I: Iterator<Item = Result<(i64, T), PipelineError>>, T> Iterator for Reorder<I, T> {
    type Item = Result<T, PipelineError>;

    fn next(&mut self) -> Option<Self::Item> {
        if self.window == 0 {
            return Some(self.input.next()?.map(|(_, record)| record));
        }
        loop {
            if let Some(&(time, _)) = self.held.keys().next()
                && (self.done || time <= self.newest.saturating_sub_unsigned(self.window))
            {
                self.released = time;
                return self.held.pop_first().map(|(_, record)| Ok(record));
            }
            if self.done {
                return None;
            }
            match self.input.next() {
                None => self.done = true,
                Some(Err(error)) => return Some(Err(error)),
                Some(Ok((time, record))) => {
                    if time < self.released {
                        return Some(Err(PipelineError::Input(format!(
                            "record at {time} arrived later than reorder_window_ns allows"
                        ))));
                    }
                    self.newest = self.newest.max(time);
                    self.held.insert((time, self.position), record);
                    self.position += 1;
                    if self.held.len() > self.limit {
                        return Some(Err(PipelineError::Input(format!(
                            "reordering needs more than max_reorder_records = {}",
                            self.limit
                        ))));
                    }
                }
            }
        }
    }
}

/// Open the event source of one stream.
pub(crate) fn events(
    stream: &Stream,
    consumed: Rc<RefCell<Consumed>>,
    window: u64,
    limit: usize,
    batch_rows: usize,
) -> Result<Events, PipelineError> {
    let context = stream.context.clone();
    match &stream.source {
        Source::Trades {
            files,
            member,
            config,
        } => {
            let (config, member) = (config.clone(), member.clone());
            let records = Files {
                paths: files.iter().cloned().collect(),
                current: None,
                open: Box::new(move |path: &Path| {
                    trades(path, member.as_deref(), &config, &context, &consumed)
                }),
            };
            Ok(Box::new(Reorder::new(records, window, limit)))
        }
        Source::Depth {
            files,
            member,
            configs,
            policy,
        } => {
            let processor = Rc::new(RefCell::new(
                DepthProcessor::new(
                    configs,
                    context.numeric.spec.clone(),
                    DepthContext {
                        exchange: context.exchange,
                        instrument_id: context.instrument_id,
                        symbol: context.symbol.clone(),
                        stream_id: context.stream_id.clone(),
                    },
                    *policy,
                )
                .map_err(PipelineError::from)?,
            ));
            let member = member.clone();
            let timer = processor.clone();
            let records = Files {
                paths: files.iter().cloned().collect(),
                current: None,
                open: Box::new(move |path: &Path| {
                    let lines = BufReader::new(open(path, member.as_deref(), &consumed)?).lines();
                    let path = path.to_path_buf();
                    let timer = timer.clone();
                    Ok(lines
                        .enumerate()
                        .filter(|(_, line)| !matches!(line, Ok(l) if l.trim().is_empty()))
                        .map(move |(number, line)| {
                            let at = |e: &dyn std::fmt::Display| {
                                failed(&path, format!("line {}: {e}", number + 1))
                            };
                            let value: serde_json::Value =
                                serde_json::from_str(&line.map_err(|e| at(&e))?)
                                    .map_err(|e| at(&e))?;
                            let time = timer.borrow().event_timestamp(&value);
                            if window > 0 && time.is_none() {
                                return Err(at(&"no timestamp to reorder by"));
                            }
                            Ok((time.unwrap_or_default(), (path.clone(), number + 1, value)))
                        }))
                }),
            };
            let mut ordinal = 0;
            Ok(Box::new(Reorder::new(records, window, limit).map(
                move |record| {
                    let (path, line, value) = record?;
                    let mut outcome = processor
                        .borrow_mut()
                        .process_record_with_boundary(&value)
                        .map_err(|e| failed(&path, format!("line {line}: {e}")))?;
                    outcome.source.source_event_ordinal = Some(ordinal);
                    ordinal += 1;
                    Ok(SourceEvent::Depth {
                        outcome,
                        coverage: None,
                    })
                },
            )))
        }
        Source::Timeline { dataset, stream } => {
            timeline::events(dataset, stream, &context, batch_rows, consumed)
        }
    }
}

type Trades = Box<dyn Iterator<Item = Result<(i64, SourceEvent), PipelineError>>>;

fn trades(
    path: &Path,
    member: Option<&str>,
    config: &spectra_normalize::schema::NormalizationConfig,
    context: &StreamContext,
    consumed: &Rc<RefCell<Consumed>>,
) -> Result<Trades, PipelineError> {
    let mut reader = csv::Reader::from_reader(open(path, member, consumed)?);
    let headers: ByteRecord = reader.byte_headers().map_err(|e| failed(path, e))?.clone();
    let processor = TradeProcessor::new(
        &headers,
        config.clone(),
        context.numeric.spec.clone(),
        TradeContext {
            exchange: context.exchange,
            instrument_id: context.instrument_id,
            symbol: context.symbol.clone(),
            stream_id: context.stream_id.clone(),
        },
    )
    .map_err(|e| failed(path, e))?;
    let path = path.to_path_buf();
    Ok(Box::new(reader.into_byte_records().enumerate().map(
        move |(number, record)| {
            // The header is line 1.
            let at = |e: &dyn std::fmt::Display| failed(&path, format!("line {}: {e}", number + 2));
            let trade = processor
                .decode_record(&record.map_err(|e| at(&e))?)
                .map_err(|e| at(&e))?;
            Ok((trade.event_timestamp_ns, SourceEvent::Trade(trade)))
        },
    )))
}
