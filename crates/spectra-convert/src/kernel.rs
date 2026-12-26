//! The arithmetic shared by trade and depth conversion.

use super::{ConversionDecimal, evaluation::EvaluatedConversion};
use spectra_core::error::Result;
use spectra_core::error::SpectraError;

/// Price and optional quote quantity multiplied by the exact conversion ratio,
/// never by the rounded rate.
pub fn apply_conversion(
    price: ConversionDecimal,
    quantity_quote: Option<ConversionDecimal>,
    conversion: &EvaluatedConversion,
) -> Result<(ConversionDecimal, Option<ConversionDecimal>)> {
    let apply = |value: ConversionDecimal| {
        value.checked_mul_ratio(&conversion.numerator, &conversion.denominator)
    };
    Ok((apply(price)?, quantity_quote.map(apply).transpose()?))
}

impl ConversionDecimal {
    /// Exact: every `Decimal` has at most 28 places.
    pub fn from_decimal(value: rust_decimal::Decimal) -> Result<Self> {
        let scale = super::CONVERSION_DECIMAL_SCALE
            .checked_sub(value.scale())
            .ok_or_else(|| SpectraError::InvalidConfiguration("decimal scale exceeds 28".into()))?;
        let mantissa = arrow_buffer::i256::from_i128(value.mantissa())
            .checked_mul(arrow_buffer::i256::from_i128(10_i128.pow(scale)))
            .ok_or_else(|| {
                SpectraError::InvalidConfiguration("Decimal256 integer overflow".into())
            })?;
        Self::new(mantissa)
    }
}
