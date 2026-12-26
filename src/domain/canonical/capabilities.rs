//! Narrow views a computation can ask for instead of a whole record.

use super::{
    DepthMessage, L2LevelUpdate, Level, SequenceMetadata, TimestampNs, Trade, TradeRecord,
    TradeSide,
};

/// Used by merging.
pub trait EventTime {
    fn event_time_ns(&self) -> TimestampNs;
}

/// Used by the signed volume kernel.
pub trait QuantityView {
    type Quantity: Copy;
    fn quantity(&self) -> Option<Self::Quantity>;
}

/// Used by the signed volume kernel.
pub trait AggressorSide {
    fn aggressor_side(&self) -> TradeSide;
}

/// Used by the notional kernel.
pub trait PriceView {
    type Price: Copy;
    fn price(&self) -> Self::Price;
}

/// Used by sequence checks on whole messages.
pub trait SequenceView {
    fn sequence_metadata(&self) -> SequenceMetadata;
}

/// Visit the levels of one complete message, in message order.
pub trait VisitLevels {
    type Level;
    fn visit_levels(&self, visit: impl FnMut(&Self::Level));
}

impl EventTime for Trade {
    fn event_time_ns(&self) -> TimestampNs {
        self.envelope.event_timestamp_ns
    }
}
impl PriceView for Trade {
    type Price = rust_decimal::Decimal;
    fn price(&self) -> Self::Price {
        self.price
    }
}
/// The base quantity of a stored trade.
impl QuantityView for Trade {
    type Quantity = rust_decimal::Decimal;
    fn quantity(&self) -> Option<Self::Quantity> {
        self.quantity_base
    }
}
impl AggressorSide for Trade {
    fn aggressor_side(&self) -> TradeSide {
        self.side
    }
}
impl EventTime for L2LevelUpdate {
    fn event_time_ns(&self) -> TimestampNs {
        self.envelope.event_timestamp_ns
    }
}

impl<P, Q, M> EventTime for TradeRecord<P, Q, M> {
    fn event_time_ns(&self) -> TimestampNs {
        self.event_timestamp_ns
    }
}
impl<P: Copy, Q, M> PriceView for TradeRecord<P, Q, M> {
    type Price = P;
    fn price(&self) -> P {
        self.price
    }
}
impl<P, Q: Copy, M> QuantityView for TradeRecord<P, Q, M> {
    type Quantity = Q;
    fn quantity(&self) -> Option<Q> {
        Some(self.quantity)
    }
}
impl<P, Q, M> AggressorSide for TradeRecord<P, Q, M> {
    fn aggressor_side(&self) -> TradeSide {
        self.side
    }
}
impl<P, Q, M> EventTime for DepthMessage<P, Q, M> {
    fn event_time_ns(&self) -> TimestampNs {
        self.source.event_timestamp_ns
    }
}
impl<P, Q, M> SequenceView for DepthMessage<P, Q, M> {
    fn sequence_metadata(&self) -> SequenceMetadata {
        SequenceMetadata {
            sequence_first: self.source.sequence_start,
            sequence_last: self.source.sequence_end,
            sequence_previous: None,
            cross_sequence: None,
        }
    }
}
impl<P, Q, M> VisitLevels for DepthMessage<P, Q, M> {
    type Level = Level<P, Q, M>;
    fn visit_levels(&self, visit: impl FnMut(&Self::Level)) {
        self.levels.iter().for_each(visit)
    }
}
