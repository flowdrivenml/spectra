//! Immutable stream and numeric context, resolved once before processing.
//!
//! Event records carry a [`StreamKey`]; names, currencies and specifications
//! stay here for diagnostics and publication.

use std::{collections::HashMap, ops::Range};

use rust_decimal::Decimal;

use super::{Exchange, ScaleId, TimestampNs};
use spectra_core::error::Result;
use spectra_core::error::SpectraError;
use spectra_instruments::InstrumentSpec;
use spectra_instruments::QuantityEncoding;

/// Compact identifier of a stream within one [`ContextTable`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct StreamKey(pub u32);

/// What is needed to encode an instrument's numbers exactly.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NumericContext {
    pub spec: InstrumentSpec,
    /// Revision of the specification; a new tick or lot size is a new revision.
    pub revision: u32,
    /// Unit of the source quantity, which is the unit that lots count.
    pub unit: QuantityEncoding,
    /// Quantity increment in that unit. Required by the compact profile only.
    pub lot_size: Option<Decimal>,
    /// Event times for which the revision holds; `None` means unbounded.
    pub effective: Option<Range<TimestampNs>>,
}

/// Descriptive identity of one stream.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StreamContext {
    pub exchange: Exchange,
    pub instrument_id: i64,
    pub symbol: String,
    pub stream_id: String,
    pub base_currency: String,
    pub quote_currency: String,
    pub numeric: NumericContext,
}

#[derive(Debug, Clone, Default)]
pub struct ContextTable {
    streams: Vec<(StreamContext, ScaleId)>,
    scales: HashMap<(i64, u32), (ScaleId, StreamKey)>,
    names: HashMap<String, StreamKey>,
}

impl ContextTable {
    /// Register a stream. Streams of one instrument and revision share a scale
    /// and must declare the same numeric context.
    pub fn register(&mut self, stream: StreamContext) -> Result<StreamKey> {
        if stream.instrument_id <= 0 || stream.symbol.is_empty() || stream.stream_id.is_empty() {
            return invalid("stream context requires instrument_id, symbol and stream_id");
        }
        let numeric = &stream.numeric;
        if numeric.spec.tick_size <= Decimal::ZERO
            || numeric.lot_size.is_some_and(|lot| lot <= Decimal::ZERO)
        {
            return invalid("tick and lot sizes must be positive");
        }
        if self.names.contains_key(&stream.stream_id) {
            return invalid("duplicate stream_id in context table");
        }
        let key = StreamKey(
            u32::try_from(self.streams.len())
                .map_err(|_| SpectraError::InvalidConfiguration("too many streams".into()))?,
        );
        let identity = (stream.instrument_id, numeric.revision);
        let scale = match self.scales.get(&identity) {
            Some(&(scale, first)) => {
                if self.streams[first.0 as usize].0.numeric != *numeric {
                    return invalid(
                        "streams of one instrument revision declare different numeric contexts",
                    );
                }
                scale
            }
            None => {
                let scale = ScaleId(self.scales.len() as u32);
                self.scales.insert(identity, (scale, key));
                scale
            }
        };
        self.names.insert(stream.stream_id.clone(), key);
        self.streams.push((stream, scale));
        Ok(key)
    }

    pub fn get(&self, key: StreamKey) -> Option<&StreamContext> {
        self.streams.get(key.0 as usize).map(|(stream, _)| stream)
    }

    pub fn scale(&self, key: StreamKey) -> Option<ScaleId> {
        self.streams.get(key.0 as usize).map(|&(_, scale)| scale)
    }

    pub fn key(&self, stream_id: &str) -> Option<StreamKey> {
        self.names.get(stream_id).copied()
    }

    /// The numeric context a tick or lot count was encoded with.
    pub fn numeric_of(&self, scale: ScaleId) -> Option<&NumericContext> {
        self.streams
            .iter()
            .find(|(_, candidate)| *candidate == scale)
            .map(|(stream, _)| &stream.numeric)
    }

    pub fn len(&self) -> usize {
        self.streams.len()
    }

    pub fn is_empty(&self) -> bool {
        self.streams.is_empty()
    }
}

fn invalid<T>(message: &str) -> Result<T> {
    Err(SpectraError::InvalidConfiguration(message.to_owned()))
}
