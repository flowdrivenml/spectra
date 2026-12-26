//! The event families. Each struct is generic over a profile `P`, a header `H`
//! and, where venues add fields, an extension `X` that is `()` by default and
//! then occupies no space.

/// Implement every header capability that the event's header has.
macro_rules! forward_header {
    ($name:ident<$($param:ident $(: $bound:path)?),+>) => {
        forward_header!(@one $name<$($param $(: $bound)?),+>, EventTime, event_time, Timestamp);
        forward_header!(@one $name<$($param $(: $bound)?),+>, Published, publication_time, Option<Timestamp>);
        forward_header!(@one $name<$($param $(: $bound)?),+>, Received, receive_time, Option<Timestamp>);
        forward_header!(@one $name<$($param $(: $bound)?),+>, Sequenced, sequence, Option<Sequence>);
        forward_header!(@one $name<$($param $(: $bound)?),+>, SourceOrdinal, ordinal, u64);
        forward_header!(@one $name<$($param $(: $bound)?),+>, Flagged, flags, EventFlags);
        forward_header!(@one $name<$($param $(: $bound)?),+>, InstrumentIdentity, stream_key, StreamKey);
    };
    (@one $name:ident<$($param:ident $(: $bound:path)?),+>, $trait:ident, $method:ident, $out:ty) => {
        impl<$($param $(: $bound)?),+> crate::capability::$trait for $name<$($param),+>
        where
            H: crate::capability::$trait,
        {
            fn $method(&self) -> $out {
                self.header.$method()
            }
        }
    };
}

/// Imports that `forward_header!` expects.
macro_rules! header_types {
    () => {
        #[allow(unused_imports)]
        use crate::{
            context::StreamKey,
            header::EventFlags,
            numeric::{Sequence, Timestamp},
        };
    };
}

pub mod depth;
pub mod derivatives;
pub mod options;
pub mod orders;
pub mod quote;
pub mod status;
pub mod trade;

/// The aggressor, or the side of an order flow.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Side {
    Buy,
    Sell,
    /// The venue did not say; not a third kind of trade.
    #[default]
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum BookSide {
    Bid,
    Ask,
}

pub use depth::{
    DepthKind, DepthMessage, Level, LevelChange, LevelUpdate, OrderCount, SequenceRange,
};
pub use derivatives::{
    FundingEstimate, FundingFinalized, FundingSettlement, IndexPrice, Liquidation,
    LiquidationPrice, MarkPrice, OpenInterest, SettlementKind, SettlementPrice,
};
pub use options::{GreekValues, Greeks, IvKind, IvObservation, OptionSummary};
pub use orders::{OrderAction, OrderEvent};
pub use quote::{BestBidOffer, BookLevel, TopOfBook};
pub use status::{
    AuctionIndication, AuctionKind, Lifecycle, LifecycleChange, MarketStatus, TradingStatus,
};
pub use trade::{AggregatedTrade, OptionTradeMarks, Trade, TradeFlags, TradeId, TradeIdRange};
