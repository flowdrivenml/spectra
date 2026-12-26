//! Small computations over the capability traits. They work on any record that
//! provides the views they ask for, including application-defined ones.

use spectra_canonical_v1::AggressorSide;
use spectra_canonical_v1::QuantityView;
use spectra_canonical_v1::TradeSide;

/// Bought, sold and unknown-side volume of records sharing one quantity unit.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Volume<Q> {
    pub buy: Q,
    pub sell: Q,
    pub unknown: Q,
    /// Records that had no quantity; they are not counted as zero volume.
    pub missing: u64,
}

/// Sum quantities by aggressor side; `None` on overflow.
///
/// `add` is the caller's checked addition, for example `i64::checked_add`.
pub fn signed_volume<'a, R>(
    records: impl IntoIterator<Item = &'a R>,
    add: impl Fn(R::Quantity, R::Quantity) -> Option<R::Quantity>,
) -> Option<Volume<R::Quantity>>
where
    R: QuantityView + AggressorSide + 'a,
    R::Quantity: Default,
{
    let mut volume = Volume::<R::Quantity>::default();
    for record in records {
        let Some(quantity) = record.quantity() else {
            volume.missing += 1;
            continue;
        };
        let total = match record.aggressor_side() {
            TradeSide::Buy => &mut volume.buy,
            TradeSide::Sell => &mut volume.sell,
            TradeSide::Unknown => &mut volume.unknown,
        };
        *total = add(*total, quantity)?;
    }
    Some(volume)
}
