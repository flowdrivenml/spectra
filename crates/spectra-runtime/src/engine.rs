use std::{
    cell::RefCell,
    collections::BTreeMap,
    fs,
    path::{Path, PathBuf},
    rc::Rc,
};

use serde::Serialize;
use sha2::Digest;
use spectra_canonical_v1::{
    CanonicalProfile, CompactProfile, ContextTable, DecimalProfile, StreamKey,
};
use spectra_config::Resolved;
use spectra_instrumentation::{Recorder, measure};
use spectra_merge::{BinaryHeapSelector, HeadSelector, LinearScanSelector};
use spectra_pipeline::{ConversionRequest, Options, PipelineError, Valuation, run_streams};

use crate::{
    Plan, RunError, data,
    plan::{Source, Stream},
    sources::{self, Consumed, Events},
    timeline::{ManifestStream, Writer, staging},
};

/// What a completed run did.
#[derive(Debug, Clone, Default, Serialize)]
pub struct Report {
    pub mode: &'static str,
    pub config_sha256: String,
    pub streams: Vec<StreamReport>,
    /// Market events delivered to the output.
    pub events: u64,
    /// Output rows: one per trade or depth level.
    pub rows: u64,
    /// Unavailable valuations by reason.
    pub unavailable: BTreeMap<String, u64>,
    pub input_bytes: u64,
    pub dataset_bytes: u64,
    pub datasets: Vec<PathBuf>,
    /// Phase totals in an `instrumentation` build; empty otherwise.
    pub phases: Vec<Phase>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Phase {
    pub name: &'static str,
    pub entries: u64,
    pub nanoseconds: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct StreamReport {
    pub stream_id: String,
    pub events: u64,
    /// Digest of the decompressed input bytes, for sources read from files.
    pub content_sha256: Option<String>,
}

type Shared = Rc<RefCell<Consumed>>;

struct Run<'a> {
    plan: &'a Plan,
    contexts: ContextTable,
    references: Vec<StreamKey>,
    config: String,
    window: u64,
    reorder_limit: usize,
    batch_rows: usize,
    report: Report,
    /// Targets staged so far, published together at the end.
    staged: Vec<PathBuf>,
    recorder: Recorder,
}

/// Execute a plan. Datasets appear under their names only when the whole run
/// has succeeded; on failure nothing is left behind.
pub fn execute(project: &Resolved, plan: &Plan) -> Result<Report, RunError> {
    let mut contexts = ContextTable::default();
    let mut references = Vec::new();
    for stream in &plan.prepared {
        let key = contexts
            .register(stream.context.clone())
            .map_err(|e| data(&stream.context.stream_id, e))?;
        if stream.reference {
            references.push(key);
        }
    }
    let config = project.to_toml();
    let mut run = Run {
        plan,
        contexts,
        references,
        window: project.project.integrity.reorder_window_ns,
        reorder_limit: project.project.resources.max_reorder_records,
        batch_rows: project.project.execution.batch_rows,
        report: Report {
            mode: plan.mode,
            config_sha256: crate::hex(sha2::Sha256::digest(&config)),
            streams: plan
                .streams
                .iter()
                .map(|id| StreamReport {
                    stream_id: id.clone(),
                    events: 0,
                    content_sha256: None,
                })
                .collect(),
            ..Report::default()
        },
        config,
        staged: Vec::new(),
        recorder: Recorder::default(),
    };
    let result = match (plan.profile, plan.merge) {
        ("decimal", "linear_scan") => run.all::<DecimalProfile, LinearScanSelector>(),
        ("decimal", _) => run.all::<DecimalProfile, BinaryHeapSelector>(),
        (_, "linear_scan") => run.all::<CompactProfile, LinearScanSelector>(),
        _ => run.all::<CompactProfile, BinaryHeapSelector>(),
    };
    let result = result.and_then(|()| {
        let _scope = run.recorder.scope("publish");
        for target in &run.staged {
            publish(target)?;
        }
        run.report.datasets = std::mem::take(&mut run.staged);
        Ok(())
    });
    run.report.phases = run
        .recorder
        .stages()
        .into_iter()
        .map(|stage| Phase {
            name: stage.name,
            entries: stage.entries,
            nanoseconds: stage.nanoseconds,
        })
        .collect();
    if result.is_err() {
        for target in &plan.datasets {
            let partial = staging(target);
            if partial.exists() {
                let _ = fs::remove_dir_all(partial);
            }
        }
    }
    result.map(|()| run.report)
}

fn publish(target: &Path) -> Result<(), RunError> {
    if target.exists() {
        return Err(data(
            target.display(),
            "appeared while the run was in progress",
        ));
    }
    fs::rename(staging(target), target).map_err(|e| data(target.display(), e))
}

impl Run<'_> {
    /// Open every stream's original source.
    fn open(&self, streams: &[Stream]) -> Result<(Vec<Events>, Vec<Shared>), RunError> {
        let consumed: Vec<Shared> = streams.iter().map(|_| Shared::default()).collect();
        let events = streams
            .iter()
            .zip(&consumed)
            .map(|(stream, consumed)| {
                sources::events(
                    stream,
                    consumed.clone(),
                    self.window,
                    self.reorder_limit,
                    self.batch_rows,
                )
            })
            .collect::<Result<_, _>>()?;
        Ok((events, consumed))
    }

    fn record_inputs(&mut self, consumed: &[Shared]) {
        for ((report, consumed), stream) in self
            .report
            .streams
            .iter_mut()
            .zip(consumed)
            .zip(&self.plan.prepared)
        {
            if !matches!(stream.source, Source::Timeline { .. }) {
                let consumed = consumed.borrow();
                report.content_sha256 = Some(crate::hex(consumed.digest.clone().finalize()));
                self.report.input_bytes += consumed.bytes;
            }
        }
    }

    fn manifest_stream(&self, index: usize) -> ManifestStream {
        let stream = &self.plan.prepared[index];
        ManifestStream::new(&stream.context, stream.reference)
    }

    fn finish(
        &mut self,
        writer: Writer,
        target: &Path,
        kind: &str,
        streams: Vec<usize>,
    ) -> Result<u64, RunError> {
        let streams = streams
            .into_iter()
            .map(|i| self.manifest_stream(i))
            .collect();
        let (rows, bytes) = writer.finish(kind, streams, &self.config)?;
        self.report.dataset_bytes += bytes;
        self.staged.push(target.to_path_buf());
        Ok(rows)
    }

    /// Streams read back from datasets an earlier stage staged.
    fn staged_streams(&self, dataset: impl Fn(&Stream) -> PathBuf) -> Vec<Stream> {
        self.plan
            .prepared
            .iter()
            .map(|stream| Stream {
                context: stream.context.clone(),
                reference: stream.reference,
                source: Source::Timeline {
                    dataset: staging(&dataset(stream)),
                    stream: stream.context.stream_id.clone(),
                },
            })
            .collect()
    }

    fn all<P: CanonicalProfile, H: HeadSelector>(&mut self) -> Result<(), RunError> {
        let plan = self.plan;
        if plan.mode != "materialized" {
            let (mut events, consumed) = self.open(&plan.prepared)?;
            // Hybrid: copy each event to its normalized dataset as it passes.
            let mut writers = Vec::new();
            if let Some(directory) = &plan.normalized {
                events = events
                    .into_iter()
                    .zip(&plan.streams)
                    .map(|(source, id)| {
                        let target = directory.join(id);
                        let writer = Rc::new(RefCell::new(Some(Writer::create(
                            &target,
                            self.batch_rows,
                        )?)));
                        writers.push((target, writer.clone()));
                        let id = id.clone();
                        let mut ordinal = 0;
                        Ok(Box::new(source.map(move |event| {
                            let event = event?;
                            if let Some(writer) = writer.borrow_mut().as_mut() {
                                writer.write(&id, ordinal, &event, None)?;
                            }
                            ordinal += 1;
                            Ok(event)
                        })) as Events)
                    })
                    .collect::<Result<_, RunError>>()?;
            }
            self.merge::<P, H>(events, plan.merged.as_deref(), plan.output.as_deref(), true)?;
            for (index, (target, writer)) in writers.into_iter().enumerate() {
                if let Some(writer) = writer.borrow_mut().take() {
                    self.finish(writer, &target, "normalized", vec![index])?;
                }
            }
            self.record_inputs(&consumed);
            return Ok(());
        }

        // Materialized: normalize, then merge, then convert, each from disk.
        let directory = plan.normalized.clone().expect("materialized plan");
        let (events, consumed) = measure!(self.recorder, "open", self.open(&plan.prepared))?;
        for (index, (source, id)) in events.into_iter().zip(&plan.streams).enumerate() {
            let target = directory.join(id);
            let mut writer = Writer::create(&target, self.batch_rows)?;
            for (ordinal, event) in source.enumerate() {
                writer.write(id, ordinal as u64, &event?, None)?;
            }
            self.finish(writer, &target, "normalized", vec![index])?;
        }
        self.record_inputs(&consumed);
        let streams = self.staged_streams(|stream| directory.join(&stream.context.stream_id));
        let (events, _) = self.open(&streams)?;
        match (&plan.merged, &plan.conversion) {
            (Some(merged), Some(_)) => {
                self.merge::<P, H>(events, Some(merged), None, false)?;
                let streams = self.staged_streams(|_| merged.clone());
                let (events, _) = self.open(&streams)?;
                self.merge::<P, H>(events, None, plan.output.as_deref(), true)?;
            }
            _ => self.merge::<P, H>(events, None, plan.output.as_deref(), true)?,
        }
        Ok(())
    }

    /// Merge, convert when `last`, and write the merged and output datasets.
    fn merge<P: CanonicalProfile, H: HeadSelector>(
        &mut self,
        events: Vec<Events>,
        merged: Option<&Path>,
        output: Option<&Path>,
        last: bool,
    ) -> Result<(), RunError> {
        let conversion: Option<&ConversionRequest> = self.plan.conversion.as_ref().filter(|_| last);
        let mut merged_writer = merged
            .map(|target| Writer::create(target, self.batch_rows))
            .transpose()?;
        let mut output_writer = output
            .map(|target| Writer::create(target, self.batch_rows))
            .transpose()?;
        let _scope = self
            .recorder
            .scope(if last { "process" } else { "merge stage" });
        let prepared = &self.plan.prepared;
        let report = &mut self.report;
        let mut market_rows = 0;
        run_streams::<P, H, _, _>(
            &self.contexts,
            &self.references,
            events,
            conversion,
            Options { keep_source: true },
            |mut observation| {
                let index = observation.stream.0 as usize;
                let stream = &prepared[index];
                let source = observation.source.take().expect("source was requested");
                let id = &stream.context.stream_id;
                if let Some(writer) = &mut merged_writer {
                    writer.write(id, observation.ordinal, &source, None)?;
                }
                if !last {
                    return Ok(());
                }
                report.streams[index].events += 1;
                if stream.reference {
                    return Ok(());
                }
                report.events += 1;
                market_rows += match &observation.payload {
                    spectra_pipeline::Payload::Trade { .. } => 1,
                    spectra_pipeline::Payload::Depth { levels, .. } => levels.len().max(1) as u64,
                };
                if let Some(reason) = observation.unavailable {
                    let count = match &observation.payload {
                        spectra_pipeline::Payload::Trade { .. } => 1,
                        spectra_pipeline::Payload::Depth { levels, .. } => levels
                            .iter()
                            .filter(|level| level.3 == Valuation::Unavailable)
                            .count()
                            as u64,
                    };
                    *report.unavailable.entry(reason.into()).or_default() += count;
                }
                if let Some(writer) = &mut output_writer {
                    writer.write(id, observation.ordinal, &source, Some(&observation))?;
                }
                Ok::<_, PipelineError>(())
            },
        )?;
        let all = (0..self.plan.prepared.len()).collect::<Vec<_>>();
        if let (Some(writer), Some(target)) = (merged_writer, merged) {
            self.finish(writer, target, "merged", all.clone())?;
        }
        if last {
            self.report.rows = market_rows;
        }
        if let (Some(writer), Some(target)) = (output_writer, output) {
            let market = all
                .into_iter()
                .filter(|&i| !self.plan.prepared[i].reference)
                .collect();
            self.finish(writer, target, "output", market)?;
        }
        Ok(())
    }
}
