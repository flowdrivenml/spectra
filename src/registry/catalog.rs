//! The components compiled into this crate.

use super::{
    Capability, Category, ComponentDescriptor, ContractDescriptor, ParameterSpec, Registry,
    RegistryError,
};

const BOTH: &[&str] = &["decimal", "compact_integer"];
const MODES: &[&str] = &["in_memory"];

macro_rules! contract {
    ($id:literal, $description:literal, $($key:literal: $value:literal),+ $(,)?) => {
        ContractDescriptor { id: $id, description: $description,
            guarantees: &[$(($key, $value)),+] }
    };
}

const CONTRACTS: &[ContractDescriptor] = &[
    contract!("canonical.trade.v1", "One execution seen from the aggressor.",
        "required": "stream, event time, side, price, at least one quantity",
        "optional": "system time, trade id, sequence, RPI flag, implied volatility, index and mark price",
        "units": "price in quote currency; quantity in base, quote or contracts",
        "timestamp": "Unix nanoseconds of the exchange event",
        "identity": "stream and source position; a trade id only within its venue scope",
        "ordering": "none within the record; see merge keys",
        "missing": "an absent quantity is unavailable, never zero",
        "validation": "price and every present quantity are positive",
        "continuity": "none"),
    contract!("canonical.depth_message.v1", "One complete source depth message.",
        "required": "stream, operation, boundary, event time",
        "optional": "system time, ordinal, sequence range, declared coverage",
        "units": "price in quote currency; quantity in base, quote or contracts",
        "timestamp": "Unix nanoseconds of the exchange event",
        "identity": "stream and source event ordinal",
        "ordering": "levels keep their message order",
        "missing": "absent quantity is unavailable; zero absolute quantity deletes",
        "validation": "applied whole or rejected whole; zero levels is a valid message",
        "continuity": "a sequence gap invalidates the book until a snapshot"),
    contract!("canonical.l2_snapshot.v1", "Authoritative replacement of a book.",
        "validation": "positive quantities, unique prices per side",
        "continuity": "starts a reconstruction segment"),
    contract!("canonical.level_absolute.v1", "Resulting quantity at one price.",
        "missing": "zero deletes; absent is unavailable",
        "validation": "no negative quantity, no duplicate price in one message",
        "continuity": "requires an initialized book"),
    contract!("canonical.level_relative.v1", "Change added to or removed from one price.",
        "missing": "zero is no change",
        "validation": "the result may not be negative",
        "continuity": "requires an initialized book and contiguous sequence"),
    contract!("canonical.bounded_observation.v1", "Absolute view of the best N levels.",
        "missing": "nothing is implied about prices outside the declared coverage",
        "validation": "at most the declared levels per side"),
    contract!("canonical.profile.v1", "Physical representation of prices and quantities.",
        "numerical": "conversion is exact or fails; no rounding to a tick or lot"),
    contract!("decode.number.v1", "Decimal text to a number.",
        "numerical": "a value that would need rounding is an error"),
    contract!("decode.timestamp.v1", "Source timestamp text to Unix nanoseconds.",
        "numerical": "no truncation; overflow is an error"),
    contract!("normalize.quantity.v1", "One source quantity to every denomination.",
        "numerical": "checked Decimal arithmetic; division rounds at 28 digits"),
    contract!("normalize.trade.v1", "Source record to a canonical trade.",
        "validation": "record integrity categories are reported"),
    contract!("normalize.depth.v1", "Source message to complete book changes.",
        "validation": "a rejected message leaves the book unchanged"),
    contract!("merge.head_selection.v1", "Smallest head among the sources.",
        "ordering": "timestamp, stream rank, task rank, event ordinal",
        "continuity": "selection waits while any active source is pending"),
    contract!("conversion.rate.v1", "Value in another currency along a reference path.",
        "numerical": "exact rational composition, half-even at 28 places"),
    contract!("conversion.reference_selection.v1", "Which observation prices an event.",
        "ordering": "only observations strictly before the event, within the staleness limit"),
];

const fn component(
    id: &'static str,
    contract: &'static str,
    category: Category,
    description: &'static str,
) -> ComponentDescriptor {
    ComponentDescriptor {
        id,
        contract,
        version: env!("CARGO_PKG_VERSION"),
        category,
        description,
        profiles: &[],
        requires: &[],
        parameters: &[],
        numerics: None,
        determinism: Some("same input, same output"),
        execution_modes: MODES,
        conformance: None,
        benchmark: None,
    }
}

fn canonical() -> [ComponentDescriptor; 2] {
    let profile = |id, description, profiles: &'static [&'static str]| ComponentDescriptor {
        profiles,
        conformance: Some("tests/components/canonical.rs"),
        benchmark: Some("representation"),
        ..component(id, "canonical.profile.v1", Category::Canonical, description)
    };
    [
        ComponentDescriptor {
            numerics: Some("96-bit decimal, up to 28 places"),
            ..profile(
                "canonical.decimal",
                "rust_decimal prices and quantities (reference)",
                &["decimal"],
            )
        },
        ComponentDescriptor {
            numerics: Some("i64 ticks and lots; values off the grid are rejected"),
            ..profile(
                "canonical.compact_integer",
                "integer ticks and lots",
                &["compact_integer"],
            )
        },
    ]
}

fn normalization() -> [ComponentDescriptor; 6] {
    let c = |id, contract, category, description, benchmark| ComponentDescriptor {
        profiles: BOTH,
        benchmark: Some(benchmark),
        ..component(id, contract, category, description)
    };
    [
        c(
            "decode.decimal_exact",
            "decode.number.v1",
            Category::NumericalDecoder,
            "Decimal and scientific notation, never rounded",
            "decode",
        ),
        c(
            "decode.fixed_point",
            "decode.number.v1",
            Category::NumericalDecoder,
            "plain decimal text to a scaled i64",
            "decode",
        ),
        c(
            "decode.timestamp",
            "decode.timestamp.v1",
            Category::TimestampDecoder,
            "seconds, milliseconds, microseconds, nanoseconds, RFC 3339",
            "decode",
        ),
        c(
            "normalize.quantity",
            "normalize.quantity.v1",
            Category::QuantityNormalization,
            "base, quote, linear and inverse contract quantities",
            "quantity",
        ),
        c(
            "normalize.trade",
            "normalize.trade.v1",
            Category::TradeNormalization,
            "configured CSV record to a normalized trade",
            "trade",
        ),
        c(
            "normalize.depth",
            "normalize.depth.v1",
            Category::DepthNormalization,
            "snapshots and absolute or relative updates",
            "depth",
        ),
    ]
}

fn merge() -> [ComponentDescriptor; 2] {
    let c = |id, description| ComponentDescriptor {
        profiles: BOTH,
        requires: &[Capability::EventTime],
        conformance: Some("tests/components/merge.rs"),
        benchmark: Some("merge"),
        ..component(id, "merge.head_selection.v1", Category::Merge, description)
    };
    [
        c("merge.binary_heap", "binary heap, O(log sources) per event"),
        c(
            "merge.linear_scan",
            "scan of one array, O(sources) per event",
        ),
    ]
}

fn conversion() -> [ComponentDescriptor; 2] {
    const PARAMETERS: &[ParameterSpec] = &[
        ParameterSpec {
            name: "target_quote",
            description: "currency to value in",
            default: None,
            range: None,
        },
        ParameterSpec {
            name: "max_hops",
            description: "longest reference path",
            default: Some("2"),
            range: Some((1, 8)),
        },
        ParameterSpec {
            name: "max_staleness_ns",
            description: "oldest usable observation",
            default: Some("60000000000"),
            range: Some((0, u64::MAX)),
        },
    ];
    [
        ComponentDescriptor {
            profiles: BOTH,
            parameters: PARAMETERS,
            numerics: Some("BigInt ratio, Decimal256(76, 28) result"),
            conformance: Some("tests/components/conversion.rs"),
            benchmark: Some("conversion"),
            ..component(
                "conversion.exact_rational",
                "conversion.rate.v1",
                Category::Conversion,
                "direct, inverse and multi-hop valuation",
            )
        },
        ComponentDescriptor {
            profiles: BOTH,
            conformance: Some("tests/components/conversion.rs"),
            benchmark: Some("reference"),
            ..component(
                "conversion.last_trade",
                "conversion.reference_selection.v1",
                Category::ReferenceSelection,
                "latest strictly preceding trade",
            )
        },
    ]
}

/// Register everything compiled into the crate, in a fixed order.
pub fn register_components(registry: &mut Registry) -> Result<(), RegistryError> {
    for contract in CONTRACTS {
        registry.register_contract(*contract)?;
    }
    for component in canonical()
        .into_iter()
        .chain(normalization())
        .chain(merge())
        .chain(conversion())
    {
        registry.register(component)?;
    }
    Ok(())
}
