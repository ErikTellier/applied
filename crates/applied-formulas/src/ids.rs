// Maps and sets by a line's id. The ids are the project's own small numbers, never chosen to collide, so one
// multiplication spreads them: the standard hasher, made to resist an attacker's keys, took most of the time
// of a change reaching thousands of lines.

use std::collections::{HashMap, HashSet};
use std::hash::{BuildHasherDefault, Hasher};

/// Values by a line's id.
pub type IdMap<V> = HashMap<i64, V, BuildHasherDefault<IdHasher>>;
/// Lines' ids.
pub type IdSet = HashSet<i64, BuildHasherDefault<IdHasher>>;

// 2^64 over the golden ratio: neighbouring ids end far apart
const SPREAD: u64 = 0x9E37_79B9_7F4A_7C15;

/// IdHasher
///
/// Usage:  the hasher of IdMap and IdSet, fed one integer.
#[derive(Debug, Clone, Copy, Default)]
pub struct IdHasher(u64);

impl Hasher for IdHasher {
    fn finish(&self) -> u64 {
        // The maps read the high bits and the low ones: the high ones, the best spread, brought to both
        self.0 ^ (self.0 >> 32)
    }

    fn write(&mut self, bytes: &[u8]) {
        for byte in bytes {
            self.0 = (self.0 ^ u64::from(*byte)).wrapping_mul(SPREAD);
        }
    }

    fn write_i64(&mut self, id: i64) {
        self.0 = (self.0 ^ id.cast_unsigned()).wrapping_mul(SPREAD);
    }
}
