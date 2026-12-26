use super::ProcessingJob;
use spectra_core::error::Result;
use std::path::Path;
pub fn load_processing_job(path: impl AsRef<Path>) -> Result<ProcessingJob> {
    crate::config::load_document(path)
}
