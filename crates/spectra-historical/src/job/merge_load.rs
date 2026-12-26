use std::{fs::File, io::BufReader, path::Path};

use spectra_core::error::Result;
use spectra_core::error::SpectraError;

use super::merge::MergeJobDocument;

/// Read and validate a merge job document.
pub fn load_merge_job(path: impl AsRef<Path>) -> Result<MergeJobDocument> {
    let path = path.as_ref();

    let file = File::open(path).map_err(|error| {
        SpectraError::InvalidConfiguration(format!(
            "failed to open merge job {}: {error}",
            path.display()
        ))
    })?;

    let job: MergeJobDocument = serde_json::from_reader(BufReader::new(file)).map_err(|error| {
        SpectraError::InvalidConfiguration(format!(
            "failed to parse merge job {}: {error}. Regenerate older jobs",
            path.display()
        ))
    })?;

    job.validate()?;

    Ok(job)
}
