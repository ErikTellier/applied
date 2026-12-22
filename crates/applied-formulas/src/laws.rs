// The laws of chance (docs/specs/plots-and-algebra.md, items 19 and 21): how likely each value is, how likely one is
// not over another, the value under which a share of them is, and values drawn from a seed. Only numbers here: eval.rs
// reads what a law is given and its unit.

use std::f64::consts::{PI, TAU};

/// A law of chance, its numbers checked.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Law {
    /// Its mean and its standard deviation.
    Normal(f64, f64),
    /// How many tries, and how likely each succeeds.
    Binomial(f64, f64),
    /// How many are expected.
    Poisson(f64),
    /// From one value to another, all as likely.
    Uniform(f64, f64),
    /// How many are expected in one of its unit.
    Exponential(f64),
    /// Its degrees of freedom.
    Student(f64),
    Chi2(f64),
}

/// The most a law of whole numbers and the degrees of freedom go to.
pub const MOST: f64 = 1e6;

impl Law {
    /// What it is called.
    pub fn name(self) -> &'static str {
        match self {
            Law::Normal(..) => "Normal law",
            Law::Binomial(..) => "Binomial law",
            Law::Poisson(_) => "Poisson's law",
            Law::Uniform(..) => "Uniform law",
            Law::Exponential(_) => "Exponential law",
            Law::Student(_) => "Student's law",
            Law::Chi2(_) => "Chi-squared law",
        }
    }

    /// checked
    ///
    /// Returns: the law, or why its numbers make none
    pub fn checked(self) -> Result<Law, &'static str> {
        let freedom = |of: f64| of > 0.0 && of <= MOST;
        let (holds, why) = match self {
            Law::Normal(_, spread) => (spread > 0.0, "A normal law's standard deviation is over 0"),
            Law::Binomial(tries, _) if tries.fract() != 0.0 || !(0.0..=MOST).contains(&tries) => (
                false,
                "A binomial law takes a whole number of tries, 1 000 000 at most",
            ),
            Law::Binomial(_, share) => (
                (0.0..=1.0).contains(&share),
                "A binomial law's probability is from 0 to 1",
            ),
            Law::Poisson(mean) => (
                freedom(mean),
                "Poisson's law takes a mean over 0, 1 000 000 at most",
            ),
            Law::Uniform(from, to) => (
                from < to,
                "A uniform law goes from the smaller to the larger",
            ),
            Law::Exponential(rate) => (rate > 0.0, "An exponential law's rate is over 0"),
            Law::Student(of) | Law::Chi2(of) => (
                freedom(of),
                "The degrees of freedom are over 0, 1 000 000 at most",
            ),
        };
        if holds { Ok(self) } else { Err(why) }
    }

    /// Whether it gives whole numbers alone.
    pub fn counts(self) -> bool {
        matches!(self, Law::Binomial(..) | Law::Poisson(_))
    }

    /// Its mean and its standard deviation, or what stands for them where it has none.
    fn middle(self) -> (f64, f64) {
        match self {
            Law::Normal(mean, spread) => (mean, spread),
            Law::Binomial(tries, share) => (tries * share, (tries * share * (1.0 - share)).sqrt()),
            Law::Poisson(mean) => (mean, mean.sqrt()),
            Law::Uniform(from, to) => (f64::midpoint(from, to), (to - from) / 12_f64.sqrt()),
            Law::Exponential(rate) => (1.0 / rate, 1.0 / rate),
            Law::Student(_) => (0.0, 1.0),
            Law::Chi2(of) => (of, (2.0 * of).sqrt()),
        }
    }

    /// The ends of the values worth drawing.
    pub fn ends(self) -> (f64, f64) {
        let (mean, spread) = self.middle();
        match self {
            Law::Normal(..) => (mean - 4.0 * spread, mean + 4.0 * spread),
            Law::Binomial(tries, _) => (
                (mean - 4.0 * spread).floor().max(0.0) - 0.8,
                (mean + 4.0 * spread + 2.0).ceil().min(tries) + 0.8,
            ),
            Law::Poisson(_) => (
                (mean - 4.0 * spread).floor().max(0.0) - 0.8,
                (mean + 4.0 * spread + 2.0).ceil() + 0.8,
            ),
            Law::Uniform(from, to) => (from - (to - from) / 4.0, to + (to - from) / 4.0),
            Law::Exponential(_) => (0.0, 5.0 * mean),
            Law::Student(of) => {
                let far = if of < 3.0 { 8.0 } else { 5.0 };
                (-far, far)
            }
            Law::Chi2(_) => (0.0, mean + 4.0 * spread),
        }
    }

    /// density
    ///
    /// Args:    x: a value
    /// Returns: how likely it is: for a law of whole numbers its probability, else its density
    pub fn density(self, x: f64) -> f64 {
        let whole = |x: f64| x >= 0.0 && x.fract() == 0.0;
        match self {
            Law::Normal(mean, spread) => {
                (-((x - mean) / spread).powi(2) / 2.0).exp() / (spread * TAU.sqrt())
            }
            Law::Binomial(tries, share) => {
                if !whole(x) || x > tries {
                    0.0
                } else if share == 0.0 || share == 1.0 {
                    f64::from(x == tries * share)
                } else {
                    (ln_gamma(tries + 1.0) - ln_gamma(x + 1.0) - ln_gamma(tries - x + 1.0)
                        + x * share.ln()
                        + (tries - x) * (-share).ln_1p())
                    .exp()
                }
            }
            Law::Poisson(mean) if whole(x) => (x * mean.ln() - mean - ln_gamma(x + 1.0)).exp(),
            Law::Uniform(from, to) if (from..=to).contains(&x) => 1.0 / (to - from),
            Law::Exponential(rate) if x >= 0.0 => rate * (-rate * x).exp(),
            Law::Student(of) => {
                let half = f64::midpoint(of, 1.0);
                (ln_gamma(half)
                    - ln_gamma(of / 2.0)
                    - (of * PI).ln() / 2.0
                    - half * (x * x / of).ln_1p())
                .exp()
            }
            Law::Chi2(of) if x > 0.0 => {
                let half = of / 2.0;
                ((half - 1.0) * (x / 2.0).ln() - x / 2.0 - ln_gamma(half)).exp() / 2.0
            }
            Law::Chi2(of) if x == 0.0 => match of {
                of if of < 2.0 => f64::INFINITY,
                2.0 => 0.5,
                _ => 0.0,
            },
            _ => 0.0,
        }
    }

    /// under
    ///
    /// Args:    x: a value
    /// Returns: how likely one is not over it
    pub fn under(self, x: f64) -> f64 {
        match self {
            Law::Normal(mean, spread) => {
                let far = (x - mean) / spread;
                let (_, tail) = gamma_shares(0.5, far * far / 2.0);
                if far < 0.0 {
                    tail / 2.0
                } else {
                    1.0 - tail / 2.0
                }
            }
            Law::Binomial(tries, share) => {
                let held = x.floor();

                if held < 0.0 {
                    0.0
                } else if held >= tries {
                    1.0
                } else {
                    beta_share(tries - held, held + 1.0, 1.0 - share)
                }
            }
            Law::Poisson(mean) if x >= 0.0 => gamma_shares(x.floor() + 1.0, mean).1,
            Law::Uniform(from, to) => ((x - from) / (to - from)).clamp(0.0, 1.0),
            Law::Exponential(rate) if x > 0.0 => -(-rate * x).exp_m1(),
            Law::Student(of) => {
                let tail = beta_share(of / 2.0, 0.5, of / (of + x * x)) / 2.0;
                if x > 0.0 { 1.0 - tail } else { tail }
            }
            Law::Chi2(of) if x > 0.0 => gamma_shares(of / 2.0, x / 2.0).0,
            _ => 0.0,
        }
    }

    /// beyond
    ///
    /// Args:    x: a value of a law whose middle is 0, or of the chi-squared law
    /// Returns: how likely one is at least as far, either way for the first, over it for the second: exact where it is small
    pub fn beyond(self, x: f64) -> f64 {
        match self {
            Law::Normal(mean, spread) => gamma_shares(0.5, ((x - mean) / spread).powi(2) / 2.0).1,
            Law::Student(of) => beta_share(of / 2.0, 0.5, of / (of + x * x)),
            Law::Chi2(of) => gamma_shares(of / 2.0, x / 2.0).1,
            law => 1.0 - law.under(x),
        }
    }

    /// value_at
    ///
    /// Args:    share: over 0 and under 1
    /// Returns: the value under which that share of them is; of whole numbers, the first that has as much
    pub fn value_at(self, share: f64) -> f64 {
        match self {
            Law::Uniform(from, to) => return from + (to - from) * share,
            Law::Exponential(rate) => return -(-share).ln_1p() / rate,
            _ => {}
        }

        let (mean, spread) = self.middle();
        let step = spread.max(1e-300);
        let floor = match self {
            Law::Normal(..) | Law::Student(_) => f64::NEG_INFINITY,
            _ => 0.0,
        };
        let (mut low, mut high) = (mean - step, mean + step);
        let mut reach = step;

        while self.under(low) >= share && low > floor {
            reach *= 2.0;
            low = (low - reach).max(floor);
        }

        reach = step;

        while self.under(high) < share && high < f64::MAX / 4.0 {
            reach *= 2.0;
            high += reach;
        }

        if self.counts() {
            // The first whole number whose share is enough, but for what the rounding lost
            let enough = |x: f64| self.under(x) >= share - 1e-13;
            let (mut low, mut high) = (low.floor() - 1.0, high.ceil());

            while high - low > 1.0 {
                let middle = f64::midpoint(low, high).floor();

                if enough(middle) {
                    high = middle;
                } else {
                    low = middle;
                }
            }

            return high.max(0.0);
        }

        for _ in 0..200 {
            let middle = f64::midpoint(low, high);

            if middle <= low || middle >= high {
                break;
            }

            if self.under(middle) < share {
                low = middle;
            } else {
                high = middle;
            }
        }

        f64::midpoint(low, high)
    }

    /// drawn
    ///
    /// Args:    count: how many; seed: the same one gives the same values
    /// Returns: values drawn by chance under the law
    pub fn drawn(self, count: usize, seed: u64) -> Vec<f64> {
        let mut chance = Chance(seed);

        // Whole numbers: the shares under each, added once for all
        if self.counts() {
            let (mean, spread) = self.middle();
            let first = (mean - 12.0 * spread - 12.0).floor().max(0.0);
            let last = match self {
                Law::Binomial(tries, _) => tries,
                _ => f64::INFINITY,
            }
            .min((mean + 12.0 * spread + 40.0).ceil());
            let mut sum = 0.0;
            let shares: Vec<f64> = (0..=(last - first) as usize)
                .map(|at| {
                    sum += self.density(first + at as f64);
                    sum
                })
                .collect();
            return (0..count)
                .map(|_| {
                    let share = chance.share() * sum;
                    let at = shares.partition_point(|under| *under < share);
                    first + at.min(shares.len() - 1) as f64
                })
                .collect();
        }

        (0..count)
            .map(|_| match self {
                Law::Normal(mean, spread) => mean + spread * chance.bell(),
                Law::Student(of) => chance.bell() / (2.0 * chance.gamma(of / 2.0) / of).sqrt(),
                Law::Chi2(of) => 2.0 * chance.gamma(of / 2.0),
                law => law.value_at(chance.share()),
            })
            .collect()
    }
}

// Chance from a seed (SplitMix64): the same numbers on every machine, which a library's own may change
struct Chance(u64);

impl Chance {
    // Over 0 and under 1
    fn share(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut bits = self.0;
        bits = (bits ^ (bits >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        bits = (bits ^ (bits >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        bits ^= bits >> 31;
        ((bits >> 12) as f64 + 0.5) / (1_u64 << 52) as f64
    }

    // A value of the normal law of mean 0 and deviation 1 (Box and Muller's)
    fn bell(&mut self) -> f64 {
        let far = (-2.0 * self.share().ln()).sqrt();
        far * (TAU * self.share()).cos()
    }

    // A value of the gamma law (Marsaglia and Tsang's)
    fn gamma(&mut self, shape: f64) -> f64 {
        if shape < 1.0 {
            let lower = self.share().powf(1.0 / shape);
            return self.gamma(shape + 1.0) * lower;
        }

        let d = shape - 1.0 / 3.0;
        let c = 1.0 / (9.0 * d).sqrt();

        loop {
            let x = self.bell();
            let v = (1.0 + c * x).powi(3);

            if v > 0.0 && self.share().ln() < x * x / 2.0 + d - d * v + d * v.ln() {
                return d * v;
            }
        }
    }
}

// The logarithm of the gamma function over 0 (Lanczos')
fn ln_gamma(x: f64) -> f64 {
    const BY: [f64; 8] = [
        676.520_368_121_885_1,
        -1_259.139_216_722_402_8,
        771.323_428_777_653_1,
        -176.615_029_162_140_6,
        12.507_343_278_686_905,
        -0.138_571_095_265_720_12,
        9.984_369_578_019_572e-6,
        1.505_632_735_149_311_6e-7,
    ];

    if x < 0.5 {
        return (PI / (PI * x).sin()).ln() - ln_gamma(1.0 - x);
    }

    let x = x - 1.0;
    let sum = BY
        .iter()
        .enumerate()
        .fold(0.999_999_999_999_809_9, |sum, (at, by)| {
            sum + by / (x + at as f64 + 1.0)
        });
    let t = x + 7.5;
    TAU.ln() / 2.0 + (x + 0.5) * t.ln() - t + sum.ln()
}

// The most turns of a series: the largest law needs about five thousand
const TURNS: usize = 100_000;
const NEAR: f64 = 1e-16;
const TINY: f64 = 1e-300;

// The shares of the gamma function of `a` under and over x, each exact where it is small
fn gamma_shares(a: f64, x: f64) -> (f64, f64) {
    if x <= 0.0 {
        return (0.0, 1.0);
    }

    let front = (a * x.ln() - x - ln_gamma(a)).exp();

    if x < a + 1.0 {
        let (mut term, mut sum) = (1.0 / a, 1.0 / a);

        for turn in 1..TURNS {
            term *= x / (a + turn as f64);
            sum += term;

            if term < sum * NEAR {
                break;
            }
        }

        let under = (front * sum).min(1.0);
        return (under, 1.0 - under);
    }

    let mut b = x + 1.0 - a;
    let mut c = 1.0 / TINY;
    let mut d = 1.0 / b;
    let mut sum = d;

    for turn in 1..TURNS {
        let by = -(turn as f64) * (turn as f64 - a);
        b += 2.0;
        d = 1.0 / away(by * d + b);
        c = away(b + by / c);
        sum *= d * c;

        if (d * c - 1.0).abs() < NEAR * 4.0 {
            break;
        }
    }

    let over = (front * sum).min(1.0);
    (1.0 - over, over)
}

// A divisor kept away from zero
fn away(value: f64) -> f64 {
    if value.abs() < TINY { TINY } else { value }
}

// The share of the beta function of a and b under x
fn beta_share(a: f64, b: f64, x: f64) -> f64 {
    if x <= 0.0 {
        return 0.0;
    }

    if x >= 1.0 {
        return 1.0;
    }

    let front = (ln_gamma(a + b) - ln_gamma(a) - ln_gamma(b) + a * x.ln() + b * (-x).ln_1p()).exp();

    if x < (a + 1.0) / (a + b + 2.0) {
        front * beta_turns(a, b, x) / a
    } else {
        1.0 - front * beta_turns(b, a, 1.0 - x) / b
    }
}

fn beta_turns(a: f64, b: f64, x: f64) -> f64 {
    let mut c = 1.0;
    let mut d = 1.0 / away(1.0 - (a + b) * x / (a + 1.0));
    let mut sum = d;

    for turn in 1..TURNS {
        let m = turn as f64;
        let even = m * (b - m) * x / ((a + 2.0 * m - 1.0) * (a + 2.0 * m));
        d = 1.0 / away(1.0 + even * d);
        c = away(1.0 + even / c);
        sum *= d * c;
        let odd = -(a + m) * (a + b + m) * x / ((a + 2.0 * m) * (a + 2.0 * m + 1.0));
        d = 1.0 / away(1.0 + odd * d);
        c = away(1.0 + odd / c);
        sum *= d * c;

        if (d * c - 1.0).abs() < NEAR * 4.0 {
            break;
        }
    }

    sum
}

#[cfg(test)]
mod tests {
    use super::*;

    fn close(a: f64, b: f64) {
        assert!((a - b).abs() < 1e-10 * b.abs().max(1.0), "{a} is not {b}");
    }

    #[test]
    fn the_shares_are_those_of_the_tables() {
        close(Law::Normal(0.0, 1.0).under(1.96), 0.975_002_104_851_779_5);
        close(
            Law::Normal(0.0, 1.0).under(-3.0),
            0.001_349_898_031_630_094_6,
        );
        close(Law::Binomial(10.0, 0.5).under(3.0), 0.171_875);
        close(Law::Binomial(10.0, 0.5).density(5.0), 0.246_093_75);
        close(Law::Poisson(4.0).under(2.0), 0.238_103_305_553_544_3);
        close(Law::Student(10.0).under(2.228_138_851_964_939), 0.975);
        close(Law::Student(1.0).under(1.0), 0.75);
        close(Law::Chi2(2.0).under(2.0), 1.0 - (-1.0_f64).exp());
        close(Law::Exponential(2.0).under(1.0), 1.0 - (-2.0_f64).exp());
    }

    #[test]
    fn the_values_are_those_of_the_tables() {
        close(Law::Normal(0.0, 1.0).value_at(0.975), 1.959_963_984_540_054);
        close(Law::Student(10.0).value_at(0.975), 2.228_138_851_964_939);
        close(Law::Chi2(3.0).value_at(0.95), 7.814_727_903_251_178);
        assert_eq!(Law::Binomial(10.0, 0.5).value_at(0.171_875), 3.0);
        assert_eq!(Law::Binomial(10.0, 0.5).value_at(0.000_1), 0.0);
        assert_eq!(Law::Poisson(4.0).value_at(0.5), 4.0);
    }

    #[test]
    fn a_law_adds_up_to_one_and_its_value_comes_back() {
        for law in [
            Law::Normal(5.0, 0.1),
            Law::Uniform(-1.0, 3.0),
            Law::Exponential(0.2),
            Law::Student(4.0),
            Law::Chi2(7.0),
            Law::Chi2(1e6),
            Law::Student(1e6),
        ] {
            for share in [0.001, 0.3, 0.5, 0.9, 0.999] {
                assert!(
                    (law.under(law.value_at(share)) - share).abs() < 1e-9,
                    "{law:?}"
                );
            }

            let (from, to) = law.ends();
            let step = (to - from) / 20_000.0;
            let area: f64 = (0..20_000)
                .map(|at| law.density(from + (f64::from(at) + 0.5) * step) * step)
                .sum();
            assert!(
                (area - (law.under(to) - law.under(from))).abs() < 1e-3,
                "{law:?} {area}"
            );
        }

        for law in [
            Law::Binomial(1e6, 0.3),
            Law::Poisson(1e6),
            Law::Poisson(0.2),
        ] {
            let (from, to) = law.ends();
            let sum: f64 = (from.ceil() as i64..=to as i64)
                .map(|x| law.density(x as f64))
                .sum();
            assert!((sum - 1.0).abs() < 1e-3, "{law:?} {sum}");
        }
    }

    #[test]
    fn values_drawn_follow_their_law_and_their_seed() {
        for law in [
            Law::Normal(5.0, 0.1),
            Law::Binomial(40.0, 0.3),
            Law::Poisson(3.0),
            Law::Uniform(-1.0, 3.0),
            Law::Exponential(0.2),
            Law::Student(30.0),
            Law::Chi2(1.0),
        ] {
            let values = law.drawn(20_000, 7);
            assert_eq!(values, law.drawn(20_000, 7));
            assert_ne!(values, law.drawn(20_000, 8));

            for share in [0.1, 0.5, 0.9] {
                let at = law.value_at(share);
                let under = values.iter().filter(|value| **value <= at).count() as f64 / 20_000.0;
                assert!(
                    (under - law.under(at)).abs() < 0.015,
                    "{law:?} {share} {under}"
                );
            }
        }
    }

    #[test]
    fn numbers_that_make_no_law_are_refused() {
        for law in [
            Law::Normal(0.0, 0.0),
            Law::Binomial(1.5, 0.5),
            Law::Binomial(5.0, 1.5),
            Law::Poisson(-1.0),
            Law::Uniform(2.0, 1.0),
            Law::Student(f64::NAN),
        ] {
            assert!(law.checked().is_err(), "{law:?}");
        }
    }
}
