use super::catalog::ResolvedConversionCatalog;
pub use crate::convert::values::planner::{
    ConversionPlan, DEFAULT_MAX_PATHS, PlannedConversionStream,
};
use crate::job::ConvertJob;
use crate::{domain::instrument::Currency, error::Result};

/// Validate the Historical protocol and translate it into transport-independent inputs.
pub fn plan_conversion(
    job: &ConvertJob,
    resolved: &ResolvedConversionCatalog,
) -> Result<ConversionPlan> {
    job.validate()?;
    let mut plan = crate::convert::values::planner::plan_conversion(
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
