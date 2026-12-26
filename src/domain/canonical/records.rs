//! Representation-independent records: `P` is the price type, `Q` the quantity
//! type and `M` whatever metadata a profile keeps beside the hot fields.

use super::{
    BookSide, DepthEventBoundary, DepthSourceEventMetadata, DepthSourceOperation, StreamKey,
    TimestampNs, TradeSide,
};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TradeRecord<P, Q, M = ()> {
    pub stream: StreamKey,
    pub event_timestamp_ns: TimestampNs,
    pub system_timestamp_ns: Option<TimestampNs>,
    pub side: TradeSide,
    pub price: P,
    /// Quantity in the stream's native unit.
    pub quantity: Q,
    pub metadata: M,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Level<P, Q, M = ()> {
    pub side: BookSide,
    pub price: P,
    /// Native quantity. `None` is unavailable; zero deletes the level.
    pub quantity: Option<Q>,
    pub metadata: M,
}

/// One complete source message. It is consumed whole or not at all, and may
/// hold no level changes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DepthMessage<P, Q, M = ()> {
    pub stream: StreamKey,
    pub operation: DepthSourceOperation,
    pub boundary: DepthEventBoundary,
    pub source: DepthSourceEventMetadata,
    /// Declared levels per side of a bounded observation.
    pub coverage: Option<u32>,
    pub levels: Vec<Level<P, Q, M>>,
}
