use crate::normalize::worker::DepthSink;
use crate::normalize::worker::TradeSink;
use spectra_book::boundary::DepthBoundaryManifest;
use spectra_canonical_v1::Trade;
use spectra_core::error::Result;
use spectra_normalize::formats::depth::DepthProcessingOutcome;
use spectra_storage::parquet::ParquetDepthWriter;
use spectra_storage::parquet::ParquetTradeWriter;
impl TradeSink for ParquetTradeWriter {
    fn write_trade(&mut self, trade: Trade) -> Result<()> {
        ParquetTradeWriter::write_trade(self, trade)
    }
    fn finish(&mut self) -> Result<()> {
        ParquetTradeWriter::finish(self)
    }
}
impl DepthSink for ParquetDepthWriter {
    fn write_outcome(&mut self, outcome: DepthProcessingOutcome) -> Result<()> {
        ParquetDepthWriter::write_outcome(self, outcome)
    }
    fn finish(&mut self) -> Result<()> {
        ParquetDepthWriter::finish(self)
    }
    fn write_boundary(&mut self, boundary: DepthBoundaryManifest) -> Result<()> {
        ParquetDepthWriter::write_boundary(self, boundary)
    }
}
