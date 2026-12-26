//! Executions and aggregates of executions.

use crate::capability::*;
use crate::events::Side;
use crate::numeric::{Price, Quantity, Volatility};
use crate::profile::Profile;

header_types!();

/// What kind of execution it was. Each property is yes, no or unreported.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct TradeFlags {
    known: u8,
    set: u8,
}

impl TradeFlags {
    pub const UNKNOWN: Self = Self { known: 0, set: 0 };
    const BLOCK: u8 = 1;
    /// Retail price improvement.
    const RPI: u8 = 2;

    fn with(self, bit: u8, value: bool) -> Self {
        Self {
            known: self.known | bit,
            set: if value {
                self.set | bit
            } else {
                self.set & !bit
            },
        }
    }
    fn get(self, bit: u8) -> Option<bool> {
        (self.known & bit != 0).then_some(self.set & bit != 0)
    }
    pub fn with_block(self, value: bool) -> Self {
        self.with(Self::BLOCK, value)
    }
    pub fn with_rpi(self, value: bool) -> Self {
        self.with(Self::RPI, value)
    }
    pub fn block(self) -> Option<bool> {
        self.get(Self::BLOCK)
    }
    pub fn rpi(self) -> Option<bool> {
        self.get(Self::RPI)
    }
}

/// One execution. `quantity` is in the stream's denomination.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Trade<P: Profile, H, X = ()> {
    pub header: H,
    pub price: Price<P::Price>,
    pub quantity: Quantity<P::Quantity>,
    pub side: Side,
    pub flags: TradeFlags,
    pub ext: X,
}

/// Several executions reported as one, as venues do for one taker order at one
/// price. The header's time is that of the last execution.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct AggregatedTrade<P: Profile, H, X = ()> {
    pub header: H,
    pub price: Price<P::Price>,
    /// Total quantity.
    pub quantity: Quantity<P::Quantity>,
    pub side: Side,
    pub flags: TradeFlags,
    /// Executions included; `None` when the venue does not say.
    pub executions: Option<std::num::NonZeroU32>,
    pub ext: X,
}

forward_header!(Trade<P: Profile, H, X>);
forward_header!(AggregatedTrade<P: Profile, H, X>);

macro_rules! trade_views {
    ($name:ident) => {
        impl<P: Profile, H, X> Priced for $name<P, H, X> {
            type Repr = P::Price;
            fn price(&self) -> Price<P::Price> {
                self.price
            }
        }
        impl<P: Profile, H, X> Quantified for $name<P, H, X> {
            type Repr = P::Quantity;
            fn quantity(&self) -> Quantity<P::Quantity> {
                self.quantity
            }
        }
        impl<P: Profile, H, X> AggressorSide for $name<P, H, X> {
            fn aggressor_side(&self) -> Side {
                self.side
            }
        }
        impl<P: Profile, H, X: TradeIdentified> TradeIdentified for $name<P, H, X> {
            type Id = X::Id;
            fn trade_id(&self) -> X::Id {
                self.ext.trade_id()
            }
        }
    };
}
trade_views!(Trade);
trade_views!(AggregatedTrade);

impl<P: Profile, H, X> IndividualExecution for Trade<P, H, X> {}

/// Extension: the venue's trade identifier. Use `u128` for UUIDs.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TradeId<I = u64>(pub I);

impl<I: Copy> TradeIdentified for TradeId<I> {
    type Id = I;
    fn trade_id(&self) -> I {
        self.0
    }
}

/// Extension for aggregates: the identifiers of the first and last execution.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TradeIdRange<I = u64> {
    pub first: I,
    pub last: I,
}

/// Extension: what an option venue reports beside a trade.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct OptionTradeMarks<P: Profile> {
    pub trade_iv: Option<Volatility<P::Volatility>>,
    pub mark_iv: Option<Volatility<P::Volatility>>,
    pub mark_price: Option<Price<P::Price>>,
    pub index_price: Option<Price<P::Price>>,
}
