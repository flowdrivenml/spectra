//! Physical representations of canonical numbers.
//!
//! A profile converts exactly or fails. It never rounds.

use std::fmt::Debug;

use rust_decimal::Decimal;

use super::{Lots, NumericContext, Ticks};

#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum RepresentationError {
    #[error("value is not a whole number of ticks")]
    NotOnTick,
    #[error("value is not a whole number of lots")]
    NotOnLot,
    #[error("the compact representation requires a lot size")]
    MissingLotSize,
    #[error("value does not fit the representation")]
    Overflow,
    #[error("the stream is unknown or lacks the context's native quantity")]
    ContextMismatch,
    #[error("event time is outside the specification's effective range")]
    OutsideEffectiveRange,
}

pub trait CanonicalProfile: Copy + Debug + Send + Sync + 'static {
    const NAME: &'static str;
    type Price: Copy + Debug + PartialEq + Send;
    type Quantity: Copy + Debug + PartialEq + Send;

    /// Whether this profile can encode anything for the context.
    fn supports(context: &NumericContext) -> Result<(), RepresentationError>;
    fn encode_price(
        value: Decimal,
        context: &NumericContext,
    ) -> Result<Self::Price, RepresentationError>;
    fn encode_quantity(
        value: Decimal,
        context: &NumericContext,
    ) -> Result<Self::Quantity, RepresentationError>;
    /// `context` must be that of the stream the value was encoded for.
    fn decode_price(
        value: Self::Price,
        context: &NumericContext,
    ) -> Result<Decimal, RepresentationError>;
    fn decode_quantity(
        value: Self::Quantity,
        context: &NumericContext,
    ) -> Result<Decimal, RepresentationError>;
}

/// The reference representation: `rust_decimal::Decimal`, as stored today.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct DecimalProfile;

impl CanonicalProfile for DecimalProfile {
    const NAME: &'static str = "decimal";
    type Price = Decimal;
    type Quantity = Decimal;

    fn supports(_: &NumericContext) -> Result<(), RepresentationError> {
        Ok(())
    }
    fn encode_price(value: Decimal, _: &NumericContext) -> Result<Decimal, RepresentationError> {
        Ok(value)
    }
    fn encode_quantity(value: Decimal, _: &NumericContext) -> Result<Decimal, RepresentationError> {
        Ok(value)
    }
    fn decode_price(value: Decimal, _: &NumericContext) -> Result<Decimal, RepresentationError> {
        Ok(value)
    }
    fn decode_quantity(value: Decimal, _: &NumericContext) -> Result<Decimal, RepresentationError> {
        Ok(value)
    }
}

/// Signed 64-bit tick and lot counts.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct CompactProfile;

/// `value / increment` when it is an exact integer that fits `i64`.
///
/// Both are aligned to a common decimal scale and divided as integers, so no
/// step rounds.
pub fn exact_count(
    value: Decimal,
    increment: Decimal,
    off_grid: RepresentationError,
) -> Result<i64, RepresentationError> {
    let scale = value.scale().max(increment.scale());
    let align = |number: Decimal| {
        10_i128
            .checked_pow(scale - number.scale())
            .and_then(|factor| number.mantissa().checked_mul(factor))
            .ok_or(RepresentationError::Overflow)
    };
    let (value, increment) = (align(value)?, align(increment)?);
    match value.checked_rem(increment) {
        Some(0) => i64::try_from(value / increment).map_err(|_| RepresentationError::Overflow),
        Some(_) => Err(off_grid),
        None => Err(RepresentationError::Overflow),
    }
}

fn restore(count: i64, increment: Decimal) -> Result<Decimal, RepresentationError> {
    Decimal::from(count)
        .checked_mul(increment)
        .ok_or(RepresentationError::Overflow)
}

impl CanonicalProfile for CompactProfile {
    const NAME: &'static str = "compact_integer";
    type Price = Ticks;
    type Quantity = Lots;

    fn supports(context: &NumericContext) -> Result<(), RepresentationError> {
        context
            .lot_size
            .map(|_| ())
            .ok_or(RepresentationError::MissingLotSize)
    }
    fn encode_price(
        value: Decimal,
        context: &NumericContext,
    ) -> Result<Ticks, RepresentationError> {
        exact_count(
            value,
            context.spec.tick_size,
            RepresentationError::NotOnTick,
        )
        .map(Ticks)
    }
    fn encode_quantity(
        value: Decimal,
        context: &NumericContext,
    ) -> Result<Lots, RepresentationError> {
        let lot = context
            .lot_size
            .ok_or(RepresentationError::MissingLotSize)?;
        exact_count(value, lot, RepresentationError::NotOnLot).map(Lots)
    }
    fn decode_price(
        value: Ticks,
        context: &NumericContext,
    ) -> Result<Decimal, RepresentationError> {
        restore(value.0, context.spec.tick_size)
    }
    fn decode_quantity(
        value: Lots,
        context: &NumericContext,
    ) -> Result<Decimal, RepresentationError> {
        restore(
            value.0,
            context
                .lot_size
                .ok_or(RepresentationError::MissingLotSize)?,
        )
    }
}
