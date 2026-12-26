use spectra_core::error::Result;

use {
    crate::merge::core::event::MergeEventRef,
    crate::merge::depth::partition_stream::PartitionDepthStream,
    crate::merge::depth::stream::DepthStream,
    crate::merge::output::manifests::manifest::MergeSkippedInitialization,
    crate::merge::trades::stream::TradeStream,
};

// -----------------------------------------------------------------------------
// Generic merge event source
// -----------------------------------------------------------------------------

/// A source of merge events. Keys from one source must not decrease.
pub trait MergeEventSource {
    fn next_event(&mut self) -> Result<Option<MergeEventRef>>;

    fn skipped_initializations(&self) -> &[MergeSkippedInitialization] {
        &[]
    }
}

// -----------------------------------------------------------------------------
// Trade stream adapter
// -----------------------------------------------------------------------------

impl MergeEventSource for TradeStream {
    fn next_event(&mut self) -> Result<Option<MergeEventRef>> {
        TradeStream::next_event(self).map(|event| event.map(MergeEventRef::Trade))
    }
}

// -----------------------------------------------------------------------------
// Depth stream adapter
// -----------------------------------------------------------------------------

impl MergeEventSource for DepthStream {
    fn next_event(&mut self) -> Result<Option<MergeEventRef>> {
        DepthStream::next_event(self).map(|event| event.map(MergeEventRef::Depth))
    }

    fn skipped_initializations(&self) -> &[MergeSkippedInitialization] {
        DepthStream::skipped_initializations(self)
    }
}

// -----------------------------------------------------------------------------
// Partition depth stream adapter
// -----------------------------------------------------------------------------

impl MergeEventSource for PartitionDepthStream {
    fn next_event(&mut self) -> Result<Option<MergeEventRef>> {
        PartitionDepthStream::next_event(self).map(|event| event.map(MergeEventRef::Depth))
    }

    fn skipped_initializations(&self) -> &[MergeSkippedInitialization] {
        <PartitionDepthStream as crate::merge::core::source::DepthEventSource>::skipped_initializations(self)
    }
}
