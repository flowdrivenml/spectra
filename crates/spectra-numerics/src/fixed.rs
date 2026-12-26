//! Exact decimal text to scaled integer, without building a `Decimal`.

use spectra_core::IntegrityCategory;
use spectra_core::error::Result;
use spectra_core::error::SpectraError;

/// Parse a plain decimal such as `-12.50` into units of `10^-scale`.
///
/// Fails on anything that would need rounding or does not fit `i64`. Exponents
/// are not accepted; use [`super::parse_decimal`] for scientific notation.
pub fn parse_fixed(value: &[u8], scale: u32, field: &str) -> Result<i64> {
    let fail = |why: &str| SpectraError::RecordIntegrity {
        category: IntegrityCategory::InvalidRecord,
        message: format!("invalid fixed-point value in {field}: {why}"),
    };
    let (negative, digits) = match value.split_first() {
        Some((b'-', rest)) => (true, rest),
        Some((b'+', rest)) => (false, rest),
        _ => (false, value),
    };
    // Accumulate as a negative number so that `i64::MIN` is representable.
    let mut total = 0_i64;
    let mut fraction: Option<u32> = None;
    let mut seen = false;
    let push = |total: i64, digit: u8| {
        total
            .checked_mul(10)
            .and_then(|total| total.checked_sub(i64::from(digit)))
    };
    for &byte in digits {
        match byte {
            b'0'..=b'9' => {
                seen = true;
                if let Some(places) = &mut fraction {
                    if *places == scale {
                        if byte != b'0' {
                            return Err(fail("more decimal places than the scale"));
                        }
                        continue;
                    }
                    *places += 1;
                }
                total = push(total, byte - b'0').ok_or_else(|| fail("overflow"))?;
            }
            b'.' if fraction.is_none() => fraction = Some(0),
            _ => return Err(fail("unexpected character")),
        }
    }
    if !seen {
        return Err(fail("no digits"));
    }
    for _ in fraction.unwrap_or(0)..scale {
        total = push(total, 0).ok_or_else(|| fail("overflow"))?;
    }
    if negative {
        Ok(total)
    } else {
        total.checked_neg().ok_or_else(|| fail("overflow"))
    }
}
