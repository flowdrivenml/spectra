//! Comparison policies. Exact data is never compared with a tolerance.

use std::fmt::Debug;

use serde::Serialize;

/// The first difference found.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Mismatch {
    /// Index of the differing observation, when the output is a sequence.
    pub position: Option<usize>,
    pub field: String,
    pub expected: String,
    pub actual: String,
}

impl Mismatch {
    pub fn new(field: &str, expected: impl Debug, actual: impl Debug) -> Self {
        Self {
            position: None,
            field: field.to_owned(),
            expected: short(expected),
            actual: short(actual),
        }
    }
    pub fn at(mut self, position: usize) -> Self {
        self.position = Some(position);
        self
    }
}

fn short(value: impl Debug) -> String {
    let mut text = format!("{value:?}");
    if text.chars().count() > 200 {
        text = text.chars().take(200).chain(['…']).collect();
    }
    text
}

impl std::fmt::Display for Mismatch {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.field)?;
        if let Some(position) = self.position {
            write!(f, " at position {position}")?;
        }
        write!(f, ": expected {}, got {}", self.expected, self.actual)
    }
}

pub fn exact<T: PartialEq + Debug>(expected: &T, actual: &T) -> Result<(), Mismatch> {
    if expected == actual {
        Ok(())
    } else {
        Err(Mismatch::new("value", expected, actual))
    }
}

/// Equal length and equal at every position.
pub fn exact_sequence<T: PartialEq + Debug>(expected: &[T], actual: &[T]) -> Result<(), Mismatch> {
    if let Some(index) = expected.iter().zip(actual).position(|(e, a)| e != a) {
        return Err(Mismatch::new("element", &expected[index], &actual[index]).at(index));
    }
    if expected.len() != actual.len() {
        return Err(Mismatch::new("length", expected.len(), actual.len())
            .at(expected.len().min(actual.len())));
    }
    Ok(())
}

/// Compare different physical representations through their logical values.
pub fn logical<A, B, L: PartialEq + Debug>(
    expected: &[A],
    actual: &[B],
    expected_value: impl Fn(&A) -> L,
    actual_value: impl Fn(&B) -> L,
) -> Result<(), Mismatch> {
    let expected: Vec<L> = expected.iter().map(expected_value).collect();
    let actual: Vec<L> = actual.iter().map(actual_value).collect();
    exact_sequence(&expected, &actual)
}

/// `|a - e| <= absolute + relative * max(|a|, |e|)`.
///
/// Infinities match only the same infinity, `-0.0` matches `0.0`, NaN matches
/// NaN only if `nan_equals_nan`, and a missing value matches only a missing one.
#[derive(Debug, Clone, Copy)]
pub struct Tolerance {
    pub absolute: f64,
    pub relative: f64,
    pub nan_equals_nan: bool,
}

impl Tolerance {
    pub fn close(&self, expected: f64, actual: f64) -> bool {
        if expected.is_nan() || actual.is_nan() {
            return self.nan_equals_nan && expected.is_nan() && actual.is_nan();
        }
        if expected.is_infinite() || actual.is_infinite() {
            return expected == actual;
        }
        (actual - expected).abs()
            <= self.absolute + self.relative * actual.abs().max(expected.abs())
    }

    pub fn sequence(
        &self,
        expected: &[Option<f64>],
        actual: &[Option<f64>],
    ) -> Result<(), Mismatch> {
        if expected.len() != actual.len() {
            return Err(Mismatch::new("length", expected.len(), actual.len()));
        }
        for (index, (e, a)) in expected.iter().zip(actual).enumerate() {
            let matches = match (e, a) {
                (Some(e), Some(a)) => self.close(*e, *a),
                (None, None) => true,
                _ => false,
            };
            if !matches {
                return Err(Mismatch::new("float", e, a).at(index));
            }
        }
        Ok(())
    }
}
