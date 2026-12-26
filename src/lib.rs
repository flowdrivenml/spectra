//! Offline normalization, merge and quote-currency conversion of market data.
//!
//! Historical market data normalization, merging and currency conversion.

pub mod config;
pub mod convert;
pub mod domain;
pub mod error;
pub mod formats;
pub mod io;
pub mod job;
pub mod merge;
pub mod normalize;
pub mod persistence;
pub mod runtime;
pub mod validation;
pub mod workspace;
