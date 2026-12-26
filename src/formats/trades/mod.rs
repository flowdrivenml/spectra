//! Trade field mapping, transforms and source trade identity.

mod policy;
mod spec;
mod transforms;

#[cfg(test)]
mod csv;

mod headers;

mod identity;

mod processor;

// ---- Unconditional (usable by live path) ----

pub use spec::{
    BoolSpec, BoolTransform, FieldSpec, OptionalTradeFields, QuantitySpec, QuantityTransform,
    SideSpec, SideTransform, TradeSpec,
};

pub use policy::{IdentityDecision, IdentityMetrics, IdentityPolicy, resolve_identity_policy};

pub use transforms::{transform_bool, transform_quantity, transform_side};

// ---- Historical (CSV archive processing only) ----

pub use identity::{InstrumentMatcher, okx_futures_family};

pub use headers::resolve_trade_headers;

pub use processor::{DecodedTrade, TradeContext, TradeProcessor};

pub(crate) use identity::resolve_identity_column;

mod native_identity;
pub use native_identity::{TradeIdScope, TradeIdentityContract};
