use std::{fs::File, io::BufReader, path::Path};

use spectra_core::error::Result;
use spectra_core::error::SpectraError;

use super::convert::ConvertJob;

/// Read and validate a prepared conversion job.
pub fn load_convert_job(path: impl AsRef<Path>) -> Result<ConvertJob> {
    let path = path.as_ref();

    let file = File::open(path).map_err(|error| {
        SpectraError::InvalidConfiguration(format!(
            "failed to open conversion job {}: {error}",
            path.display()
        ))
    })?;

    let job: ConvertJob = serde_json::from_reader(BufReader::new(file)).map_err(|error| {
        SpectraError::InvalidConfiguration(format!(
            "failed to parse prepared conversion job {}: {error}; re-prepare incomplete or legacy jobs",
            path.display()
        ))
    })?;

    job.validate()?;

    Ok(job)
}
