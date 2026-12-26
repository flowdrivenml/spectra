//! TOML selection of compiled implementations: parse, look up, check, prepare.

use serde::{Deserialize, Serialize};

use super::{Capability, Registry, RegistryError};
use spectra_canonical_v1::CanonicalProfile;
use spectra_canonical_v1::CompactProfile;
use spectra_canonical_v1::ContextTable;
use spectra_canonical_v1::DecimalProfile;
use spectra_merge::BinaryHeapSelector;
use spectra_merge::HeadSelector;
use spectra_merge::LinearScanSelector;
use spectra_pipeline::ConversionRequest;
use spectra_pipeline::Observation;
use spectra_pipeline::PipelineError;
use spectra_pipeline::PipelineInput;
use spectra_pipeline::run;

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct ComponentConfig {
    canonical: CanonicalSection,
    normalization: Selection,
    merge: MergeSection,
    conversion: ConversionSection,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default, deny_unknown_fields)]
struct CanonicalSection {
    profile: Option<String>,
    price: Representation,
    quantity: Representation,
    timestamp: Representation,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default, deny_unknown_fields)]
struct Representation {
    representation: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default, deny_unknown_fields)]
struct Selection {
    implementation: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default, deny_unknown_fields)]
struct MergeSection {
    implementation: Option<String>,
    ordering: Option<String>,
    revision: Option<u32>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default, deny_unknown_fields)]
struct ConversionSection {
    implementation: Option<String>,
    reference_source: Option<String>,
    revision: Option<u32>,
    target_quote: Option<String>,
    max_hops: Option<u64>,
    max_staleness_ns: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ConversionSelection {
    pub implementation: String,
    pub reference_source: String,
    /// `None` leaves values in their source currency.
    pub request: Option<ConversionRequest>,
}

/// A validated selection, with every default filled in.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Plan {
    pub profile: &'static str,
    pub normalization: String,
    pub merge: String,
    pub ordering: &'static str,
    pub conversion: ConversionSelection,
}

impl ComponentConfig {
    pub fn parse(text: &str) -> Result<Self, RegistryError> {
        toml::from_str(text).map_err(|error| RegistryError::Invalid(error.to_string()))
    }

    /// Validate against the registry without touching any data.
    pub fn plan(&self, registry: &Registry) -> Result<Plan, RegistryError> {
        let profile = self.profile()?;
        let normalization = self
            .normalization
            .implementation
            .as_deref()
            .unwrap_or("standard");
        if normalization != "standard" {
            return Err(RegistryError::UnknownImplementation {
                requested: normalization.into(),
                available: "standard".into(),
            });
        }
        let merge = format!(
            "merge.{}",
            self.merge
                .implementation
                .as_deref()
                .unwrap_or("binary_heap")
        );
        check(registry, &merge, profile, self.merge.revision)?;
        registry.check_capabilities(&merge, &[Capability::EventTime])?;
        match self.merge.ordering.as_deref().unwrap_or("chronological") {
            "chronological" => {}
            other => {
                return Err(RegistryError::UnsupportedMode(format!(
                    "ordering {other}; the in-memory pipeline supports chronological only \
                     (causal merging is available in spectra-merge)"
                )));
            }
        }
        let section = &self.conversion;
        let rate = format!(
            "conversion.{}",
            section
                .implementation
                .as_deref()
                .unwrap_or("exact_rational")
        );
        check(registry, &rate, profile, section.revision)?;
        let reference = format!(
            "conversion.{}",
            section.reference_source.as_deref().unwrap_or("last_trade")
        );
        check(registry, &reference, profile, None)?;
        let max_hops = section.max_hops.unwrap_or(2);
        if !(1..=8).contains(&max_hops) {
            return Err(RegistryError::ParameterRange {
                name: "max_hops",
                value: max_hops,
                min: 1,
                max: 8,
            });
        }
        Ok(Plan {
            profile,
            normalization: format!("normalize.{normalization}"),
            merge,
            ordering: "chronological",
            conversion: ConversionSelection {
                implementation: rate,
                reference_source: reference,
                request: section
                    .target_quote
                    .clone()
                    .map(|target_quote| ConversionRequest {
                        target_quote,
                        max_hops: max_hops as usize,
                        max_staleness_ns: section.max_staleness_ns.unwrap_or(60_000_000_000),
                    }),
            },
        })
    }

    /// A named profile sets the representations; an override must agree with it.
    /// Without a profile, price and quantity must both be given and name one.
    fn profile(&self) -> Result<&'static str, RegistryError> {
        const PROFILES: [(&str, &str, &str); 2] = [
            (DecimalProfile::NAME, "decimal", "decimal"),
            (CompactProfile::NAME, "integer_ticks", "integer_lots"),
        ];
        let section = &self.canonical;
        if let Some(time) = section.timestamp.representation.as_deref()
            && time != "unix_ns_i64"
        {
            return Err(RegistryError::Representation(format!(
                "timestamp {time}; only unix_ns_i64 is compiled"
            )));
        }
        let price = section.price.representation.as_deref();
        let quantity = section.quantity.representation.as_deref();
        if let Some(name) = section.profile.as_deref()
            && !PROFILES.iter().any(|(profile, ..)| *profile == name)
        {
            return Err(RegistryError::UnknownImplementation {
                requested: name.into(),
                available: "decimal, compact_integer".into(),
            });
        }
        let default = (price.is_none() && quantity.is_none()).then_some(DecimalProfile::NAME);
        let name = section.profile.as_deref().or(default);
        PROFILES
            .iter()
            .find(|(profile, p, q)| match name {
                Some(name) => {
                    name == *profile
                        && price.is_none_or(|price| price == *p)
                        && quantity.is_none_or(|quantity| quantity == *q)
                }
                // Without a profile both overrides are needed.
                None => price == Some(*p) && quantity == Some(*q),
            })
            .map(|(profile, ..)| *profile)
            .ok_or_else(|| {
                RegistryError::Representation(format!(
                    "profile {name:?} with price {price:?} and quantity {quantity:?}; compiled: \
                     decimal (decimal, decimal), compact_integer (integer_ticks, integer_lots)"
                ))
            })
    }
}

fn check(
    registry: &Registry,
    id: &str,
    profile: &str,
    revision: Option<u32>,
) -> Result<(), RegistryError> {
    let component = registry.get(id)?;
    if let Some(requested) = revision
        && !component.contract.ends_with(&format!(".v{requested}"))
    {
        return Err(RegistryError::UnsupportedRevision {
            component: id.into(),
            requested,
            available: component.contract.into(),
        });
    }
    if !component.profiles.is_empty() && !component.profiles.contains(&profile) {
        return Err(RegistryError::Representation(format!(
            "{id} supports {}, not {profile}",
            component.profiles.join(", ")
        )));
    }
    Ok(())
}

type Run = fn(
    &PipelineInput,
    Option<&ConversionRequest>,
    &mut dyn FnMut(Observation),
) -> Result<(), PipelineError>;

fn execute<P: CanonicalProfile, H: HeadSelector>(
    input: &PipelineInput,
    conversion: Option<&ConversionRequest>,
    consume: &mut dyn FnMut(Observation),
) -> Result<(), PipelineError> {
    run::<P, H>(input, conversion, consume)
}

/// The implementations are chosen once, here; the event loop is monomorphized.
pub struct PreparedPipeline {
    plan: Plan,
    run: Run,
}

impl Plan {
    pub fn prepare(self) -> Result<PreparedPipeline, RegistryError> {
        let run: Run = match (self.profile, self.merge.as_str()) {
            ("decimal", "merge.binary_heap") => execute::<DecimalProfile, BinaryHeapSelector>,
            ("decimal", "merge.linear_scan") => execute::<DecimalProfile, LinearScanSelector>,
            ("compact_integer", "merge.binary_heap") => {
                execute::<CompactProfile, BinaryHeapSelector>
            }
            ("compact_integer", "merge.linear_scan") => {
                execute::<CompactProfile, LinearScanSelector>
            }
            _ => return Err(RegistryError::NotCompiled(self.merge.clone())),
        };
        Ok(PreparedPipeline { plan: self, run })
    }
}

impl PreparedPipeline {
    pub fn plan(&self) -> &Plan {
        &self.plan
    }

    /// Fail before processing if a stream lacks what the profile needs.
    pub fn check_contexts(&self, contexts: &ContextTable) -> Result<(), RegistryError> {
        if self.plan.profile != CompactProfile::NAME {
            return Ok(());
        }
        for index in 0..contexts.len() {
            let stream = contexts
                .get(spectra_canonical_v1::StreamKey(index as u32))
                .expect("keys are dense");
            CompactProfile::supports(&stream.numeric).map_err(|error| {
                RegistryError::MissingContext(format!("stream {}: {error}", stream.stream_id))
            })?;
        }
        Ok(())
    }

    pub fn run(
        &self,
        input: &PipelineInput,
        consume: &mut dyn FnMut(Observation),
    ) -> Result<(), PipelineError> {
        (self.run)(input, self.plan.conversion.request.as_ref(), consume)
    }
}
