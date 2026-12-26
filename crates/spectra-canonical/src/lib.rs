//! Canonical trade and level-update types shared by all stages.

mod enums;
mod envelope;
mod event;
mod l2;
mod numeric;
mod sequence;
mod trade;

pub use enums::{BookSide, Exchange, TradeSide};

pub use envelope::EventEnvelope;
pub use event::CanonicalEvent;

pub use l2::L2LevelUpdate;

pub use numeric::{ImpliedVolatility, Price, Quantity, TimestampNs};

pub use sequence::SequenceMetadata;
pub use trade::Trade;

mod depth;
pub use depth::{
    DepthEventBoundary, DepthProcessingOutcome, DepthSourceEventMetadata, DepthSourceOperation,
};

mod capabilities;
mod context;
mod profile;
mod records;
mod units;

pub use capabilities::{
    AggressorSide, EventTime, PriceView, QuantityView, SequenceView, VisitLevels,
};
pub use context::{ContextTable, NumericContext, StreamContext, StreamKey};
pub use profile::{
    CanonicalProfile, CompactProfile, DecimalProfile, RepresentationError, exact_count,
};
pub use records::{DepthMessage, Level, TradeRecord};
pub use units::{
    BaseQuantity, ContractQuantity, ConversionRate, DurationNs, Lots, Notional, PriceTicks,
    QuantityLots, QuoteQuantity, ScaleId, Ticks,
};

pub mod validation;
