use super::WorkTask;
use crate::config::wire;
use spectra_normalize::formats::trades::IdentityPolicy;
use spectra_normalize::formats::trades::InstrumentMatcher;
use spectra_normalize::formats::trades::resolve_identity_policy;
pub fn identity_policy(task: &WorkTask) -> IdentityPolicy {
    resolve_identity_policy(task.exchange, task.instrument.instrument_kind)
}

/// The instrument matcher a task's configuration calls for.
pub fn matcher_for_task(
    headers: &csv::ByteRecord,
    task: &WorkTask,
) -> spectra_core::error::Result<InstrumentMatcher> {
    let column = task.raw_schema[wire::TRADE_INSTRUMENT].as_str();
    let policy = if column.is_some() {
        IdentityPolicy::Strict
    } else if task.raw_schema[wire::TRADE_ONE_INSTRUMENT] == true {
        IdentityPolicy::TrustSource
    } else {
        identity_policy(task)
    };
    let matcher = InstrumentMatcher::with_column(headers, task.symbol.clone(), policy, column)?;
    if let Some(symbols) = task.raw_schema[wire::SOURCE]["family_symbols"].as_array() {
        let symbols = symbols
            .iter()
            .map(|v| {
                v.as_str().map(str::to_owned).ok_or_else(|| {
                    spectra_core::error::SpectraError::InvalidConfiguration(
                        "invalid family symbol mapping".into(),
                    )
                })
            })
            .collect::<spectra_core::error::Result<_>>()?;
        Ok(matcher.with_authoritative_symbols(symbols))
    } else {
        Ok(matcher)
    }
}
