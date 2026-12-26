//! Exact parsing of numbers and timestamps from source text. Nothing here
//! rounds or depends on a file format.

mod decimal;
mod fixed;
mod timestamp;

pub use decimal::parse_decimal;
pub use fixed::parse_fixed;
pub use timestamp::{TimestampEncoding, parse_timestamp_ns};
