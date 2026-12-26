use crate::schema::normalize_quantity;
use spectra_book::BookChange;
use spectra_book::BookLevel;
use spectra_book::BookStore;
use spectra_canonical_v1::Price;
use spectra_core::error::Result;
use spectra_instruments::InstrumentSpec;
use spectra_instruments::QuantityEncoding;

use super::transforms::ExtractedLevel;

pub(super) fn apply_snapshot_observed(
    book: &mut BookStore,
    bids: Vec<ExtractedLevel>,
    asks: Vec<ExtractedLevel>,
    encoding: QuantityEncoding,
    instrument: &InstrumentSpec,
    trace: &mut spectra_core::IntegrityObservationTrace,
) -> Result<Vec<BookChange>> {
    let has_levels = !bids.is_empty() || !asks.is_empty();
    let bids = normalize_levels(bids, encoding, instrument)?;
    let asks = normalize_levels(asks, encoding, instrument)?;

    if has_levels {
        trace.passed(spectra_core::IntegrityCategory::TransformationFailure);
    }
    let result = book.apply_snapshot(bids, asks);
    if result.is_ok() {
        trace.passed(spectra_core::IntegrityCategory::InvalidRecord);
    }
    result
}

pub(super) fn normalize_levels(
    levels: Vec<ExtractedLevel>,
    encoding: QuantityEncoding,
    instrument: &InstrumentSpec,
) -> Result<Vec<(Price, BookLevel)>> {
    levels
        .into_iter()
        .map(|level| {
            let quantity = normalize_quantity(level.quantity, level.price, encoding, instrument)?;

            Ok((
                level.price,
                BookLevel {
                    quantity_base: quantity.base,
                    quantity_quote: quantity.quote,
                    quantity_contracts: quantity.contracts,
                    order_count: level.order_count,
                },
            ))
        })
        .collect()
}
