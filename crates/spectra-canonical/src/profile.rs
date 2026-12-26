//! Representation profiles: the storage type of each unit, chosen at compile time.

use std::fmt::Debug;

use crate::numeric::{Exact, Increment, NumericError, Repr};

/// A choice of representations. Implement it to add one:
///
/// ```
/// use spectra_canonical::Profile;
/// #[derive(Debug, Clone, Copy, PartialEq)]
/// struct WideProfile;
/// impl Profile for WideProfile {
///     const NAME: &'static str = "wide";
///     type Price = i64;
///     type Quantity = i128;
///     type Notional = i128;
///     type Rate = i64;
///     type Volatility = i32;
///     type Greek = f64;
/// }
/// ```
pub trait Profile: Copy + Debug + PartialEq + Send + Sync + 'static {
    const NAME: &'static str;
    type Price: Repr;
    type Quantity: Repr;
    type Notional: Repr;
    type Rate: Repr;
    type Volatility: Repr;
    type Greek: Repr;
}

macro_rules! profile {
    ($(#[$doc:meta])* $name:ident, $label:literal,
     $price:ty, $quantity:ty, $notional:ty, $rate:ty, $volatility:ty, $greek:ty) => {
        $(#[$doc])*
        #[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
        pub struct $name;

        impl Profile for $name {
            const NAME: &'static str = $label;
            type Price = $price;
            type Quantity = $quantity;
            type Notional = $notional;
            type Rate = $rate;
            type Volatility = $volatility;
            type Greek = $greek;
        }
    };
}

profile!(
    /// 64-bit counts of ticks, lots and fixed rate units.
    CompactProfile,
    "compact",
    i64,
    i64,
    i128,
    i64,
    i64,
    i64
);
profile!(
    /// 32-bit counts, for narrow ranges and large buffers.
    LightProfile,
    "lightweight",
    i32,
    i32,
    i64,
    i32,
    i32,
    i32
);
#[cfg(feature = "decimal")]
profile!(
    /// Exact decimals throughout; needs no increments.
    DecimalProfile,
    "decimal",
    rust_decimal::Decimal,
    rust_decimal::Decimal,
    rust_decimal::Decimal,
    rust_decimal::Decimal,
    rust_decimal::Decimal,
    rust_decimal::Decimal
);
profile!(
    /// Experimental `f64` throughout. It rounds; do not use it for records of truth.
    ResearchProfile,
    "research",
    f64,
    f64,
    f64,
    f64,
    f64,
    f64
);

/// The increments of one specification revision.
///
/// `price` is the tick size and `quantity` the lot size. The fixed-point units
/// of rates, volatility and Greeks default to `1e-8`; a finer source value is
/// rejected by integer representations, not rounded.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Increments {
    pub price: Option<Increment>,
    pub quantity: Option<Increment>,
    pub notional: Option<Increment>,
    pub rate: Option<Increment>,
    pub volatility: Option<Increment>,
    pub greek: Option<Increment>,
}

impl Default for Increments {
    fn default() -> Self {
        let unit = Exact::new(1, 8).and_then(Increment::new).ok();
        Self {
            price: None,
            quantity: None,
            notional: None,
            rate: unit,
            volatility: unit,
            greek: unit,
        }
    }
}

impl Increments {
    /// Tick and lot sizes; the notional unit is their product.
    pub fn new(tick: Exact, lot: Option<Exact>) -> Result<Self, NumericError> {
        let notional = lot.map(|lot| tick.checked_mul(lot)).transpose()?;
        Ok(Self {
            price: Some(Increment::new(tick)?),
            quantity: lot.map(Increment::new).transpose()?,
            notional: notional.map(Increment::new).transpose()?,
            ..Self::default()
        })
    }
}

/// The encoding context of one stream under profile `P`.
///
/// Stored numbers are comparable only between equal scales.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Scales<P: Profile> {
    pub price: <P::Price as Repr>::Scale,
    pub quantity: <P::Quantity as Repr>::Scale,
    pub notional: <P::Notional as Repr>::Scale,
    pub rate: <P::Rate as Repr>::Scale,
    pub volatility: <P::Volatility as Repr>::Scale,
    pub greek: <P::Greek as Repr>::Scale,
}

impl<P: Profile> Scales<P> {
    /// Fails when the profile needs an increment the specification lacks.
    pub fn new(increments: &Increments) -> Result<Self, NumericError> {
        Ok(Self {
            price: P::Price::scale(increments.price)?,
            quantity: P::Quantity::scale(increments.quantity)?,
            notional: P::Notional::scale(increments.notional)?,
            rate: P::Rate::scale(increments.rate)?,
            volatility: P::Volatility::scale(increments.volatility)?,
            greek: P::Greek::scale(increments.greek)?,
        })
    }
}
