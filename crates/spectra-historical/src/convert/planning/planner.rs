use super::catalog::ResolvedConversionCatalog;
use crate::job::ConvertJob;
pub use spectra_convert::planner::ConversionPlan;
pub use spectra_convert::planner::DEFAULT_MAX_PATHS;
pub use spectra_convert::planner::PlannedConversionStream;
use spectra_core::error::Result;
use spectra_instruments::Currency;

/// Validate the Historical protocol and translate it into transport-independent inputs.
pub fn plan_conversion(
    job: &ConvertJob,
    resolved: &ResolvedConversionCatalog,
) -> Result<ConversionPlan> {
    job.validate()?;
    let mut plan = spectra_convert::planner::plan_conversion(
        Currency::new(&job.conversion.target_quote)?,
        &resolved.sources,
        &resolved.references,
        |source| {
            job.conversion
                .selects_instrument_kind(source.identity.instrument_kind)
        },
        job.conversion.max_hops,
    )?;
    if job.conversion.path_policy == crate::job::ConversionPathPolicy::Primary {
        for stream in &mut plan.streams {
            stream.paths.truncate(1);
        }
    }
    Ok(plan)
}
