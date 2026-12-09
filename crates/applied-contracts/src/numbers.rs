// Numbers as JavaScript has them: the server answers the same JSON as the NestJS API did, and
// computes the same values as the TypeScript bakes (rounding half up, floats printed shortest).

use serde_json::{Number, Value};

/// js_round
///
/// Args:    value: a finite number
/// Returns: `Math.round(value)`: the nearest integer, a half rounded up (towards +infinity), not
/// away from zero as `f64::round` does
pub fn js_round(value: f64) -> f64 {
    let floor = value.floor();

    if value - floor >= 0.5 {
        floor + 1.0
    } else {
        floor
    }
}

/// f32_value
///
/// Args:    value: a float32 column's value (PostgreSQL's `real`, stored exactly in SQLite's REAL)
/// Returns: the shortest double that reads back as that float32, as PostgreSQL printed a `real`
/// and node-postgres parsed it: 0.1f32 is 0.1, not 0.10000000149011612
pub fn f32_value(value: f64) -> f64 {
    let single = value as f32;

    single
        .to_string()
        .parse::<f64>()
        .unwrap_or(f64::from(single))
}

/// f32_stored
///
/// Args:    value: any number
/// Returns: it rounded to a float32, as a `real` column stores it, as an exact double
pub fn f32_stored(value: f64) -> f64 {
    f64::from(value as f32)
}

/// json_number
///
/// Args:    value: a finite number
/// Returns: it as JSON.stringify writes it: an integer without a fraction ("100", not "100.0")
pub fn json_number(value: f64) -> Value {
    if value.fract() == 0.0 && value.abs() < 9_007_199_254_740_992.0 {
        Value::Number(Number::from(value as i64))
    } else {
        Number::from_f64(value).map_or(Value::Null, Value::Number)
    }
}

/// json_f32
///
/// Args:    value: a float32 column's value
/// Returns: it as the NestJS API answered it: json_number of f32_value
pub fn json_f32(value: f64) -> Value {
    json_number(f32_value(value))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rounds_halves_up_as_javascript() {
        assert_eq!(js_round(2.5), 3.0);
        assert_eq!(js_round(-2.5), -2.0);
        assert_eq!(js_round(-2.6), -3.0);
        assert_eq!(js_round(0.49), 0.0);
    }

    #[test]
    fn prints_floats_as_the_node_api_did() {
        assert_eq!(json_f32(f32_stored(0.1)).to_string(), "0.1");
        assert_eq!(json_f32(100.0).to_string(), "100");
        assert_eq!(json_f32(f32_stored(1234.5)).to_string(), "1234.5");
        assert_eq!(json_number(-3.0).to_string(), "-3");
    }
}
