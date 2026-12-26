use spectra_core::error::Result;
use spectra_core::error::SpectraError;
use spectra_instruments::InstrumentCatalog;
use spectra_instruments::InstrumentCatalogFile;
use std::{fs::File, io::BufReader, path::Path};

/// Read and validate an instrument catalogue file.
pub fn load_instrument_catalog(path: &Path) -> Result<InstrumentCatalog> {
    let file = File::open(path).map_err(|error| {
        SpectraError::InvalidConfiguration(format!(
            "failed to open instrument catalog {}: {error}",
            path.display()
        ))
    })?;

    let catalog: InstrumentCatalogFile =
        serde_json::from_reader(BufReader::new(file)).map_err(|error| {
            SpectraError::InvalidConfiguration(format!("invalid instrument catalog: {error}"))
        })?;

    InstrumentCatalog::from_file(catalog)
}
