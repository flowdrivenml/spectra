//! Exact values, storage representations and semantic units.

use std::fmt::{self, Write as _};

/// Why a number could not be represented.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum NumericError {
    #[error("value is not a whole number of increments")]
    OffIncrement,
    #[error("value does not fit the representation")]
    Overflow,
    #[error("this representation needs an increment and none is specified")]
    MissingIncrement,
    #[error("an increment must be positive")]
    InvalidIncrement,
    #[error("value is not finite")]
    NotFinite,
    #[error("text is not a decimal number")]
    Syntax,
}

/// Largest number of decimal places an [`Exact`] holds.
pub const MAX_SCALE: u8 = 38;

/// A decimal number `mantissa * 10^-scale`, without rounding.
///
/// It is the interchange form between representations and the outside world,
/// not a type to compute with. Equal values are equal: trailing zeros are
/// removed on construction.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default)]
pub struct Exact {
    mantissa: i128,
    scale: u8,
}

impl Exact {
    pub const ZERO: Self = Self {
        mantissa: 0,
        scale: 0,
    };

    pub fn new(mantissa: i128, scale: u8) -> Result<Self, NumericError> {
        if scale > MAX_SCALE {
            return Err(NumericError::Overflow);
        }
        let (mut mantissa, mut scale) = (mantissa, scale);
        while scale > 0 {
            // 128-bit division is slow; most mantissas fit 64 bits.
            match i64::try_from(mantissa) {
                Ok(small) if small % 10 == 0 => mantissa = i128::from(small / 10),
                Ok(_) => break,
                Err(_) if mantissa % 10 == 0 => mantissa /= 10,
                Err(_) => break,
            }
            scale -= 1;
        }
        Ok(Self { mantissa, scale })
    }

    pub fn mantissa(self) -> i128 {
        self.mantissa
    }

    pub fn scale(self) -> u8 {
        self.scale
    }

    /// Parse plain decimal text such as `-12.50`. Exponents are not accepted.
    pub fn parse(text: &str) -> Result<Self, NumericError> {
        let (negative, digits) = match text.strip_prefix('-') {
            Some(rest) => (true, rest),
            None => (false, text),
        };
        let (whole, fraction) = digits.split_once('.').unwrap_or((digits, ""));
        if whole.is_empty() || (digits.contains('.') && fraction.is_empty()) {
            return Err(NumericError::Syntax);
        }
        let fraction = fraction.trim_end_matches('0');
        let mut mantissa: i128 = 0;
        for byte in whole.bytes().chain(fraction.bytes()) {
            if !byte.is_ascii_digit() {
                return Err(NumericError::Syntax);
            }
            let digit = i128::from(byte - b'0');
            mantissa = mantissa
                .checked_mul(10)
                .and_then(|m| {
                    if negative {
                        m.checked_sub(digit)
                    } else {
                        m.checked_add(digit)
                    }
                })
                .ok_or(NumericError::Overflow)?;
        }
        let scale = u8::try_from(fraction.len()).map_err(|_| NumericError::Overflow)?;
        Self::new(mantissa, scale)
    }

    pub fn checked_mul(self, other: Self) -> Result<Self, NumericError> {
        let mantissa = self
            .mantissa
            .checked_mul(other.mantissa)
            .ok_or(NumericError::Overflow)?;
        Self::new(mantissa, self.scale + other.scale)
    }

    /// Both mantissas at the larger of the two scales.
    fn aligned(self, other: Self) -> Result<(i128, i128), NumericError> {
        let scale = self.scale.max(other.scale);
        let align = |value: Self| {
            10_i128
                .checked_pow(u32::from(scale - value.scale))
                .and_then(|factor| value.mantissa.checked_mul(factor))
                .ok_or(NumericError::Overflow)
        };
        Ok((align(self)?, align(other)?))
    }

    /// `self / increment` when that is a whole number.
    pub fn count_of(self, increment: Increment) -> Result<i128, NumericError> {
        let (value, step) = self.aligned(increment.0)?;
        // The step is positive, so the 64-bit operations cannot overflow.
        if let (Ok(value), Ok(step)) = (i64::try_from(value), i64::try_from(step)) {
            return if value % step == 0 {
                Ok(i128::from(value / step))
            } else {
                Err(NumericError::OffIncrement)
            };
        }
        match value.checked_rem(step) {
            Some(0) => Ok(value / step),
            Some(_) => Err(NumericError::OffIncrement),
            None => Err(NumericError::Overflow),
        }
    }
}

impl From<i64> for Exact {
    fn from(value: i64) -> Self {
        Self {
            mantissa: value.into(),
            scale: 0,
        }
    }
}

impl fmt::Display for Exact {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        if self.scale == 0 {
            return write!(f, "{}", self.mantissa);
        }
        let unit = 10_u128.pow(u32::from(self.scale));
        let magnitude = self.mantissa.unsigned_abs();
        let sign = if self.mantissa < 0 { "-" } else { "" };
        write!(
            f,
            "{sign}{}.{:0width$}",
            magnitude / unit,
            magnitude % unit,
            width = usize::from(self.scale)
        )
    }
}

/// A positive step: a tick size, a lot size or a fixed-point unit.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct Increment(Exact);

impl Increment {
    pub fn new(value: Exact) -> Result<Self, NumericError> {
        if value.mantissa > 0 {
            Ok(Self(value))
        } else {
            Err(NumericError::InvalidIncrement)
        }
    }

    pub fn get(self) -> Exact {
        self.0
    }
}

/// How a number is stored.
///
/// `Scale` is what an instrument contributes to give stored numbers a meaning.
/// Integers count increments; decimals and floats need nothing. `Sum` is the
/// type to accumulate into, which may be wider than the stored one.
pub trait Repr: Copy + fmt::Debug + PartialEq + PartialOrd + Send + Sync + 'static {
    type Scale: Copy + fmt::Debug + PartialEq + Send + Sync + 'static;
    type Sum: Copy + fmt::Debug + Default + PartialEq + Send;
    const NAME: &'static str;
    /// Whether every encode either preserves the value or fails.
    const EXACT: bool;

    fn scale(increment: Option<Increment>) -> Result<Self::Scale, NumericError>;
    fn encode(value: Exact, scale: &Self::Scale) -> Result<Self, NumericError>;
    fn decode(self, scale: &Self::Scale) -> Result<Exact, NumericError>;
    /// `Less`, `Equal` or `Greater` than zero; `None` for NaN and infinity.
    fn sign(self) -> Option<std::cmp::Ordering>;
    /// `None` on overflow. Both operands must share one scale.
    fn accumulate(sum: Self::Sum, value: Self) -> Option<Self::Sum>;
}

/// Representations that never round. Require this where exactness matters.
pub trait ExactRepr: Repr {}

macro_rules! integer_repr {
    ($($int:ty => $sum:ty),+ $(,)?) => {$(
        impl Repr for $int {
            type Scale = Increment;
            type Sum = $sum;
            const NAME: &'static str = stringify!($int);
            const EXACT: bool = true;

            fn scale(increment: Option<Increment>) -> Result<Increment, NumericError> {
                increment.ok_or(NumericError::MissingIncrement)
            }
            fn encode(value: Exact, scale: &Increment) -> Result<Self, NumericError> {
                <$int>::try_from(value.count_of(*scale)?).map_err(|_| NumericError::Overflow)
            }
            #[allow(clippy::useless_conversion)]
            fn decode(self, scale: &Increment) -> Result<Exact, NumericError> {
                let count = i128::try_from(self).map_err(|_| NumericError::Overflow)?;
                Exact::new(count, 0)?.checked_mul(scale.get())
            }
            fn sign(self) -> Option<std::cmp::Ordering> {
                Some(self.cmp(&0))
            }
            #[allow(clippy::useless_conversion)]
            fn accumulate(sum: $sum, value: Self) -> Option<$sum> {
                sum.checked_add(<$sum>::from(value))
            }
        }
        impl ExactRepr for $int {}
    )+};
}

integer_repr!(i32 => i64, i64 => i128, i128 => i128, u32 => u64, u64 => u128);

#[cfg(feature = "decimal")]
mod decimal {
    use rust_decimal::Decimal;

    use super::*;

    impl Repr for Decimal {
        type Scale = ();
        type Sum = Decimal;
        const NAME: &'static str = "decimal";
        const EXACT: bool = true;

        fn scale(_: Option<Increment>) -> Result<(), NumericError> {
            Ok(())
        }
        /// Fails beyond 96 bits of mantissa or 28 places.
        fn encode(value: Exact, _: &()) -> Result<Self, NumericError> {
            Decimal::try_from_i128_with_scale(value.mantissa, value.scale.into())
                .map_err(|_| NumericError::Overflow)
        }
        fn decode(self, _: &()) -> Result<Exact, NumericError> {
            let scale = u8::try_from(self.scale()).map_err(|_| NumericError::Overflow)?;
            Exact::new(self.mantissa(), scale)
        }
        fn sign(self) -> Option<std::cmp::Ordering> {
            Some(self.cmp(&Decimal::ZERO))
        }
        /// Fails instead of rounding when the sum needs more digits.
        fn accumulate(sum: Decimal, value: Self) -> Option<Decimal> {
            let total = sum.checked_add(value)?;
            (total.scale() >= sum.scale().max(value.scale())).then_some(total)
        }
    }
    impl ExactRepr for Decimal {}
}

/// A stack buffer for formatting floats without allocating.
struct Buffer {
    bytes: [u8; 96],
    len: usize,
}

impl fmt::Write for Buffer {
    fn write_str(&mut self, text: &str) -> fmt::Result {
        let end = self.len + text.len();
        self.bytes
            .get_mut(self.len..end)
            .ok_or(fmt::Error)?
            .copy_from_slice(text.as_bytes());
        self.len = end;
        Ok(())
    }
}

// Experimental: binary floating point rounds. `encode` takes the nearest value,
// and `decode` returns the shortest decimal that reads back as the same float.
macro_rules! float_repr {
    ($($float:ty: $exact_power:literal),+) => {$(
        impl Repr for $float {
            type Scale = ();
            type Sum = f64;
            const NAME: &'static str = stringify!($float);
            const EXACT: bool = false;

            fn scale(_: Option<Increment>) -> Result<(), NumericError> {
                Ok(())
            }
            fn encode(value: Exact, _: &()) -> Result<Self, NumericError> {
                // Both operands are exact, so one division rounds correctly.
                if value.mantissa.unsigned_abs() < (1 << <$float>::MANTISSA_DIGITS)
                    && u32::from(value.scale) <= $exact_power
                {
                    let power = (10.0 as $float).powi(value.scale.into());
                    return Ok(value.mantissa as $float / power);
                }
                let mut text = Buffer { bytes: [0; 96], len: 0 };
                write!(text, "{value}").map_err(|_| NumericError::Overflow)?;
                std::str::from_utf8(&text.bytes[..text.len])
                    .ok()
                    .and_then(|text| text.parse::<$float>().ok())
                    .filter(|value| value.is_finite())
                    .ok_or(NumericError::Overflow)
            }
            fn decode(self, _: &()) -> Result<Exact, NumericError> {
                if !self.is_finite() {
                    return Err(NumericError::NotFinite);
                }
                let mut text = Buffer { bytes: [0; 96], len: 0 };
                write!(text, "{self}").map_err(|_| NumericError::Overflow)?;
                let text = std::str::from_utf8(&text.bytes[..text.len])
                    .map_err(|_| NumericError::Syntax)?;
                Exact::parse(text)
            }
            fn sign(self) -> Option<std::cmp::Ordering> {
                self.is_finite().then(|| self.partial_cmp(&0.0)).flatten()
            }
            #[allow(clippy::useless_conversion)]
            fn accumulate(sum: f64, value: Self) -> Option<f64> {
                Some(sum + f64::from(value)).filter(|total| total.is_finite())
            }
        }
    )+};
}

// The largest power of ten each type holds exactly.
float_repr!(f32: 10, f64: 22);

macro_rules! unit {
    ($($(#[$doc:meta])* $name:ident),+ $(,)?) => {$(
        $(#[$doc])*
        #[repr(transparent)]
        #[derive(Debug, Clone, Copy, PartialEq, PartialOrd, Default)]
        pub struct $name<T>(pub T);

        impl<T: Repr> $name<T> {
            pub fn encode(value: Exact, scale: &T::Scale) -> Result<Self, NumericError> {
                T::encode(value, scale).map(Self)
            }
            pub fn decode(self, scale: &T::Scale) -> Result<Exact, NumericError> {
                self.0.decode(scale)
            }
            /// The same value in another representation, never through `Decimal`.
            pub fn recode<U: Repr>(
                self,
                from: &T::Scale,
                to: &U::Scale,
            ) -> Result<$name<U>, NumericError> {
                $name::<U>::encode(self.decode(from)?, to)
            }
        }
    )+};
}

unit!(
    /// Quote currency per unit of the instrument. Also strikes.
    Price,
    /// An amount in the stream's denomination; also open interest.
    Quantity,
    /// An amount of money.
    Notional,
    /// A dimensionless fraction, such as a funding rate (0.0001 is 1 bp).
    Rate,
    /// Annualized implied volatility as a fraction (0.65 is 65 %).
    Volatility,
    /// One option sensitivity, in the venue's convention.
    Greek,
);

/// Unix time in nanoseconds, UTC.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Default)]
pub struct Timestamp(pub i64);

/// A span of time in nanoseconds.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Default)]
pub struct DurationNs(pub i64);

impl Timestamp {
    pub fn checked_add(self, duration: DurationNs) -> Option<Self> {
        self.0.checked_add(duration.0).map(Self)
    }
    pub fn since(self, earlier: Self) -> Option<DurationNs> {
        self.0.checked_sub(earlier.0).map(DurationNs)
    }
}

// An optional value in the space of the value itself: one reserved bit pattern
// means absent, where `Option<T>` would double the size.
macro_rules! optional {
    ($($name:ident($inner:ty, $value:ty, $absent:expr)),+ $(,)?) => {$(
        #[derive(Clone, Copy, PartialEq, Eq, Hash)]
        pub struct $name($inner);

        impl $name {
            pub const NONE: Self = Self($absent);
            /// The reserved value itself becomes `NONE`.
            pub fn some(value: $value) -> Self {
                Self(value.0)
            }
            pub fn get(self) -> Option<$value> {
                (self.0 != $absent).then_some(Self::wrap(self.0))
            }
        }
        impl Default for $name {
            fn default() -> Self {
                Self::NONE
            }
        }
        impl fmt::Debug for $name {
            fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                self.get().fmt(f)
            }
        }
    )+};
}

/// A venue or feed sequence number.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Default)]
pub struct Sequence(pub u64);

optional!(
    OptTimestamp(i64, Timestamp, i64::MIN),
    OptDuration(i64, DurationNs, i64::MIN),
    OptSequence(u64, Sequence, u64::MAX),
);

impl OptTimestamp {
    fn wrap(value: i64) -> Timestamp {
        Timestamp(value)
    }
}
impl OptDuration {
    fn wrap(value: i64) -> DurationNs {
        DurationNs(value)
    }
}
impl OptSequence {
    fn wrap(value: u64) -> Sequence {
        Sequence(value)
    }
}
