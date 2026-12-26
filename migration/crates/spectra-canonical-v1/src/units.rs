//! Newtypes that keep incompatible units apart.
//!
//! The wrappers are `repr(transparent)` and cost nothing. Records store [`Ticks`]
//! and [`Lots`], whose instrument and revision are those of the record's stream;
//! they have no ordering. To compare or keep a value on its own, attach the
//! [`ScaleId`]: [`PriceTicks`] and [`QuantityLots`] of different scales are
//! neither equal nor ordered.

use std::cmp::Ordering;

/// Identifies one (instrument, specification revision) numeric context.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct ScaleId(pub u32);

macro_rules! stored_count {
    ($(#[$doc:meta])* $name:ident, $scaled:ident) => {
        $(#[$doc])*
        #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
        #[repr(transparent)]
        pub struct $name(pub i64);
        impl $name {
            /// The same count, tagged with the scale of its record's stream.
            pub fn at(self, scale: ScaleId) -> $scaled {
                $scaled { count: self.0, scale }
            }
        }
    };
}
stored_count!(
    /// A price in ticks, as stored in a record.
    Ticks,
    PriceTicks
);
stored_count!(
    /// A quantity in lots, as stored in a record.
    Lots,
    QuantityLots
);

macro_rules! scaled_count {
    ($(#[$doc:meta])* $name:ident) => {
        $(#[$doc])*
        #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
        pub struct $name {
            pub count: i64,
            pub scale: ScaleId,
        }
        impl PartialOrd for $name {
            /// `None` across different scales.
            fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
                (self.scale == other.scale).then(|| self.count.cmp(&other.count))
            }
        }
    };
}
scaled_count!(
    /// A price as a whole number of ticks.
    PriceTicks
);
scaled_count!(
    /// A quantity as a whole number of lots of the context's native unit.
    QuantityLots
);

macro_rules! unit {
    ($(#[$doc:meta])* $name:ident) => {
        $(#[$doc])*
        #[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
        #[repr(transparent)]
        pub struct $name<T>(pub T);
    };
}
unit!(
    /// Quantity in the base asset.
    BaseQuantity
);
unit!(
    /// Quantity in the quote currency.
    QuoteQuantity
);
unit!(
    /// Number of derivative contracts.
    ContractQuantity
);
unit!(
    /// Price times quantity, in the quote currency.
    Notional
);
unit!(
    /// Units of the target currency per unit of the source currency.
    ConversionRate
);

/// A non-negative span in nanoseconds; timestamps are `TimestampNs`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct DurationNs(pub u64);
