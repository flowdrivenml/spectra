//! Normalized events in memory, encoded into a profile, merged and valued,
//! without intermediate files.
//!
//! It gives chronological order and causal reference selection over the events
//! it is handed. It does not reconcile overlapping archives, validate coverage,
//! checkpoint or publish; the historical engines do.

use rust_decimal::Decimal;
use serde::Serialize;

use spectra_canonical_v1::BookSide;
use spectra_canonical_v1::CanonicalProfile;
use spectra_canonical_v1::ContextTable;
use spectra_canonical_v1::DepthMessage;
use spectra_canonical_v1::DepthProcessingOutcome;
use spectra_canonical_v1::DepthSourceOperation;
use spectra_canonical_v1::RepresentationError;
use spectra_canonical_v1::StreamKey;
use spectra_canonical_v1::TradeRecord;
use spectra_canonical_v1::TradeSide;
use spectra_convert::ConversionDecimal;
use spectra_convert::ConversionGraph;
use spectra_convert::ConversionPath;
use spectra_convert::ConversionUnavailable;
use spectra_convert::ReferenceInstrument;
use spectra_convert::apply_conversion;
use spectra_convert::evaluate_conversion_path;
use spectra_convert::reference::ReferenceKey;
use spectra_convert::reference::ReferenceObservation;
use spectra_convert::reference::ReferenceState;
use spectra_instruments::Currency;
use spectra_instruments::InstrumentIdentity;
use spectra_instruments::InstrumentKind;
use spectra_merge::HeadSelector;
use spectra_merge::Keyed;
use spectra_merge::MergePoll;
use spectra_merge::MergeSource;
use spectra_merge::Merger;
use spectra_merge::MergerError;
use spectra_merge::SourceOrder;
use spectra_merge::SourcePoll;
use spectra_normalize::formats::trades::DecodedTrade;
use spectra_normalize::kernels::encode_depth;
use spectra_normalize::kernels::encode_trade;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SourceEvent {
    Trade(DecodedTrade),
    Depth {
        outcome: DepthProcessingOutcome,
        coverage: Option<u32>,
    },
}

impl SourceEvent {
    fn timestamp_ns(&self) -> i64 {
        match self {
            Self::Trade(trade) => trade.event_timestamp_ns,
            Self::Depth { outcome, .. } => outcome.source.event_timestamp_ns,
        }
    }
}

/// `streams[k]` holds the events of the stream registered as `StreamKey(k)`;
/// that index is also its merge rank.
#[derive(Debug, Clone, Default)]
pub struct PipelineInput {
    pub contexts: ContextTable,
    pub streams: Vec<Vec<SourceEvent>>,
    /// Streams whose trades price conversions.
    pub references: Vec<StreamKey>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ConversionRequest {
    pub target_quote: String,
    pub max_hops: usize,
    pub max_staleness_ns: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Valuation {
    NotRequested,
    Identity(ConversionDecimal),
    Converted(ConversionDecimal),
    /// No path, or no usable observation on any path.
    Unavailable,
}

/// An event in logical values, comparable across profiles.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Payload {
    Trade {
        side: TradeSide,
        price: Decimal,
        quantity: Decimal,
        valuation: Valuation,
    },
    Depth {
        operation: DepthSourceOperation,
        levels: Vec<(BookSide, Decimal, Option<Decimal>, Valuation)>,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Observation {
    pub stream: StreamKey,
    pub event_timestamp_ns: i64,
    /// Position of the event in its source.
    pub ordinal: u64,
    pub payload: Payload,
    /// Why a requested valuation is [`Valuation::Unavailable`].
    pub unavailable: Option<&'static str>,
    /// The quote quantity of a trade in the target currency.
    pub target_quote_quantity: Option<ConversionDecimal>,
    /// The source event, when [`Options::keep_source`] asks for it. It is
    /// moved here, not copied.
    pub source: Option<Box<SourceEvent>>,
}

#[derive(Debug, Clone, Copy, Default)]
pub struct Options {
    /// Hand each source event, with its identifiers, sequence, boundaries and
    /// quantities, to the consumer.
    pub keep_source: bool,
}

#[derive(Debug, thiserror::Error)]
pub enum PipelineError {
    #[error("stream {stream}: {error}")]
    Representation {
        stream: String,
        error: RepresentationError,
    },
    #[error("merge: {0}")]
    Merge(String),
    #[error(transparent)]
    Spectra(#[from] spectra_core::error::SpectraError),
    #[error("{0}")]
    Input(String),
}

enum Event<P: CanonicalProfile> {
    Trade(TradeRecord<P::Price, P::Quantity>),
    Depth(DepthMessage<P::Price, P::Quantity>),
}

/// Encodes one event at a time, so nothing is materialized beyond the heads.
struct Encoder<'a, P, S> {
    events: std::iter::Enumerate<S>,
    keep_source: bool,
    stream: StreamKey,
    contexts: &'a ContextTable,
    profile: std::marker::PhantomData<P>,
}

impl<P, S, E> MergeSource for Encoder<'_, P, S>
where
    P: CanonicalProfile,
    S: Iterator<Item = Result<E, PipelineError>>,
    E: std::borrow::Borrow<SourceEvent> + Into<SourceEvent>,
{
    type Event = (Event<P>, Option<Box<SourceEvent>>);
    type Error = PipelineError;

    fn poll(&mut self) -> Result<SourcePoll<Self::Event>, PipelineError> {
        let Some((ordinal, source)) = self.events.next() else {
            return Ok(SourcePoll::Exhausted);
        };
        let source = source?;
        let fail = |error| PipelineError::Representation {
            stream: self
                .contexts
                .get(self.stream)
                .map(|context| context.stream_id.clone())
                .unwrap_or_default(),
            error,
        };
        let event = match source.borrow() {
            SourceEvent::Trade(trade) => {
                Event::Trade(encode_trade::<P>(trade, self.stream, self.contexts).map_err(fail)?)
            }
            SourceEvent::Depth { outcome, coverage } => Event::Depth(
                encode_depth::<P>(outcome, *coverage, self.stream, self.contexts).map_err(fail)?,
            ),
        };
        let timestamp_ns = source.borrow().timestamp_ns();
        Ok(SourcePoll::Ready(Keyed {
            timestamp_ns,
            task_rank: 0,
            event_ordinal: ordinal as u64,
            event: (event, self.keep_source.then(|| Box::new(source.into()))),
        }))
    }
}

/// Conversion paths bound once per stream, plus the reference state.
struct Valuer {
    paths: Vec<Option<Vec<ConversionPath>>>,
    identity: Vec<bool>,
    is_reference: Vec<bool>,
    state: ReferenceState,
    max_staleness_ns: u64,
}

impl Valuer {
    fn new(
        contexts: &ContextTable,
        reference_streams: &[StreamKey],
        request: &ConversionRequest,
    ) -> Result<Self, PipelineError> {
        let target = Currency::new(request.target_quote.clone())?;
        let count = contexts.len();
        let stream = |key: StreamKey| {
            contexts
                .get(key)
                .ok_or_else(|| PipelineError::Input("unknown reference stream".into()))
        };
        let mut references = Vec::new();
        let mut is_reference = vec![false; count];
        for &key in reference_streams {
            let context = stream(key)?;
            is_reference[key.0 as usize] = true;
            references.push(ReferenceInstrument {
                dataset_id: u64::from(key.0),
                stream_rank: key.0,
                stream_id: context.stream_id.clone(),
                identity: InstrumentIdentity {
                    exchange: context.exchange.as_str().to_owned(),
                    symbol: context.symbol.clone(),
                    instrument_kind: InstrumentKind::Spot,
                    contract_kind: None,
                },
                base_currency: Currency::new(context.base_currency.clone())?,
                quote_currency: Currency::new(context.quote_currency.clone())?,
            });
        }
        let graph = ConversionGraph::new(&references)?;
        let mut paths = Vec::with_capacity(count);
        let mut identity = Vec::with_capacity(count);
        for index in 0..count {
            let quote = Currency::new(stream(StreamKey(index as u32))?.quote_currency.clone())?;
            identity.push(quote == target);
            paths.push(if quote == target {
                None
            } else {
                Some(graph.find_paths(&quote, &target, request.max_hops)?)
            });
        }
        Ok(Self {
            paths,
            identity,
            is_reference,
            state: ReferenceState::new(),
            max_staleness_ns: request.max_staleness_ns,
        })
    }

    /// The valuation, the converted quote quantity and, when unavailable, why.
    #[allow(clippy::type_complexity)]
    fn value(
        &self,
        key: ReferenceKey,
        price: Decimal,
        quote_quantity: Option<Decimal>,
    ) -> Result<(Valuation, Option<ConversionDecimal>, Option<&'static str>), PipelineError> {
        let index = key.stream_rank as usize;
        let price = ConversionDecimal::from_decimal(price)?;
        let quote_quantity = quote_quantity
            .map(ConversionDecimal::from_decimal)
            .transpose()?;
        if self.identity[index] {
            return Ok((Valuation::Identity(price), quote_quantity, None));
        }
        let mut reason = "no_path";
        for path in self.paths[index].iter().flatten() {
            match evaluate_conversion_path(path, &self.state, key, self.max_staleness_ns) {
                Ok(conversion) => match apply_conversion(price, quote_quantity, &conversion) {
                    Ok((price, quote)) => return Ok((Valuation::Converted(price), quote, None)),
                    Err(_) => reason = "arithmetic",
                },
                Err(unavailable) => {
                    reason = match unavailable {
                        ConversionUnavailable::MissingReference(_) => "missing_reference",
                        ConversionUnavailable::FutureReference(_) => "no_earlier_reference",
                        ConversionUnavailable::StaleReference(_) => "stale_reference",
                        ConversionUnavailable::ReferenceIdentityMismatch(_) => "identity_mismatch",
                        ConversionUnavailable::ArithmeticFailure(_) => "arithmetic",
                    }
                }
            }
        }
        Ok((Valuation::Unavailable, None, Some(reason)))
    }
}

/// The statically composed pipeline over events already in memory: `P` is the
/// representation and `H` the merge strategy.
pub fn run<P: CanonicalProfile, H: HeadSelector>(
    input: &PipelineInput,
    conversion: Option<&ConversionRequest>,
    mut consume: impl FnMut(Observation),
) -> Result<(), PipelineError> {
    if input.streams.len() != input.contexts.len() {
        return Err(PipelineError::Input(
            "one event list is required per registered stream".into(),
        ));
    }
    struct Borrowed<'a>(&'a SourceEvent);
    impl std::borrow::Borrow<SourceEvent> for Borrowed<'_> {
        fn borrow(&self) -> &SourceEvent {
            self.0
        }
    }
    impl From<Borrowed<'_>> for SourceEvent {
        fn from(event: Borrowed<'_>) -> Self {
            event.0.clone()
        }
    }
    let sources = input
        .streams
        .iter()
        .map(|events| events.iter().map(|event| Ok(Borrowed(event))))
        .collect();
    run_streams::<P, H, _, _>(
        &input.contexts,
        &input.references,
        sources,
        conversion,
        Options::default(),
        |observation| {
            consume(observation);
            Ok(())
        },
    )
}

/// The same pipeline over pull-based sources, one per registered stream and in
/// registration order. One event per source is held at a time; an error from a
/// source or from `consume` ends the run.
pub fn run_streams<P, H, S, E>(
    contexts: &ContextTable,
    references: &[StreamKey],
    sources: Vec<S>,
    conversion: Option<&ConversionRequest>,
    options: Options,
    mut consume: impl FnMut(Observation) -> Result<(), PipelineError>,
) -> Result<(), PipelineError>
where
    P: CanonicalProfile,
    H: HeadSelector,
    S: Iterator<Item = Result<E, PipelineError>>,
    E: std::borrow::Borrow<SourceEvent> + Into<SourceEvent>,
{
    if sources.len() != contexts.len() {
        return Err(PipelineError::Input(
            "one source is required per registered stream".into(),
        ));
    }
    let mut valuer = conversion
        .map(|request| Valuer::new(contexts, references, request))
        .transpose()?;
    let sources = sources
        .into_iter()
        .enumerate()
        .map(|(index, events)| Encoder::<P, S> {
            events: events.enumerate(),
            keep_source: options.keep_source,
            stream: StreamKey(index as u32),
            contexts,
            profile: std::marker::PhantomData,
        })
        .collect();
    let merge_error = |error: &dyn std::fmt::Display| PipelineError::Merge(error.to_string());
    let mut merger = Merger::<_, H>::new(sources, SourceOrder::Timestamp)
        .map_err(|error| merge_error(&error))?;
    loop {
        let head = match merger.poll() {
            Ok(MergePoll::Ready(head)) => head,
            Ok(MergePoll::Exhausted) => return Ok(()),
            Ok(MergePoll::Pending) => return Err(merge_error(&"a source is pending")),
            Err(MergerError::Source { error, .. }) => return Err(error),
            Err(error) => return Err(merge_error(&error)),
        };
        let key = head.key;
        let stream = StreamKey(key.stream_rank);
        let context = contexts.get(stream).expect("registered stream");
        let fail = |error| PipelineError::Representation {
            stream: context.stream_id.clone(),
            error,
        };
        let price = |value| P::decode_price(value, &context.numeric).map_err(fail);
        let quantity = |value| P::decode_quantity(value, &context.numeric).map_err(fail);
        let value = |valuer: &Option<Valuer>, price, quote| match valuer {
            Some(valuer) => valuer.value(key, price, quote),
            None => Ok((Valuation::NotRequested, None, None)),
        };
        let (event, source) = head.event;
        let mut reference = None;
        let mut unavailable = None;
        let mut target_quote_quantity = None;
        let payload = match event {
            Event::Trade(trade) => {
                let price = price(trade.price)?;
                reference = Some(price);
                let quote = match source.as_deref() {
                    Some(SourceEvent::Trade(source)) => source.quantity.quote,
                    _ => None,
                };
                let (valuation, converted_quote, reason) = value(&valuer, price, quote)?;
                unavailable = reason;
                target_quote_quantity = converted_quote;
                Payload::Trade {
                    side: trade.side,
                    price,
                    quantity: quantity(trade.quantity)?,
                    valuation,
                }
            }
            Event::Depth(message) => Payload::Depth {
                operation: message.operation,
                levels: message
                    .levels
                    .into_iter()
                    .map(|level| {
                        let price = price(level.price)?;
                        let (valuation, _, reason) = value(&valuer, price, None)?;
                        unavailable = unavailable.or(reason);
                        Ok((
                            level.side,
                            price,
                            level.quantity.map(quantity).transpose()?,
                            valuation,
                        ))
                    })
                    .collect::<Result<_, PipelineError>>()?,
            },
        };
        // An event is valued before it becomes a reference.
        if let (Some(valuer), Some(price)) = (&mut valuer, reference)
            && valuer.is_reference[stream.0 as usize]
        {
            valuer.state.update(ReferenceObservation {
                dataset_id: u64::from(stream.0),
                stream_id: context.stream_id.clone(),
                key,
                price: ConversionDecimal::from_decimal(price)?,
            })?;
        }
        consume(Observation {
            stream,
            event_timestamp_ns: key.timestamp_ns,
            ordinal: key.event_ordinal,
            payload,
            unavailable,
            target_quote_quantity,
            source,
        })?;
    }
}

pub mod compute;
