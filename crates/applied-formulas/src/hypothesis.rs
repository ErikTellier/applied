// The tests of hypotheses (docs/specs/plots-and-algebra.md, item 20): whether two means differ, whether a mean is not
// the one said, whether counts are not those expected. Only numbers here: eval.rs reads the lists and their units.

use std::fmt::Write as _;

use crate::laws::Law;

/// Under this p-value a difference is said to be shown.
pub const THRESHOLD: f64 = 0.05;
/// The least count expected anywhere: under it the chi-squared law no longer says how likely the counts are.
pub const LEAST_EXPECTED: f64 = 5.0;

// Values nearer than this share of the largest one are the same, but for what the rounding lost
const SAME: f64 = 1e-12;
// How far the counts expected may add up from those observed, as a share of them
const TOTAL: f64 = 1e-6;

/// What a test compares.
#[derive(Debug, Clone, PartialEq)]
pub enum About {
    /// The means of two lists.
    Means,
    /// A list's mean and the value said, in words.
    Mean(String),
    /// Counts and those expected.
    Counts,
}

/// Tested
///
/// Usage:  what a test of hypotheses answers: its statistic and the sign it is written with, how likely one as far is by
///         chance alone (two-sided), and what was compared.
#[derive(Debug, Clone, PartialEq)]
pub struct Tested {
    pub about: About,
    pub sign: &'static str,
    pub statistic: f64,
    /// The degrees of freedom of its law; none for the normal one.
    pub freedom: Option<f64>,
    pub p: f64,
}

impl Tested {
    /// words
    ///
    /// Args:    figures: how a number is written
    /// Returns: "The means differ (p = 0.003), t = 4.21"; above the threshold "No difference shown", as a test never
    ///          shows that two means are equal
    pub fn words(&self, figures: &dyn Fn(f64) -> String) -> String {
        let mut words = match &self.about {
            _ if self.p >= THRESHOLD => "No difference shown".to_owned(),
            About::Means => "The means differ".to_owned(),
            About::Mean(from) => format!("The mean differs from {from}"),
            About::Counts => "The counts differ from those expected".to_owned(),
        };
        let _ = write!(
            words,
            " ({}), {} = {}",
            chance(self.p),
            self.sign,
            figures(self.statistic)
        );
        words
    }
}

// "p = 0.41", "p < 0.001": three decimals, and more where they would put it on the threshold: 0.0496 is not 0.05
fn chance(p: f64) -> String {
    if p < 0.001 {
        return "p < 0.001".to_owned();
    }

    for decimals in 3..=12 {
        let text = format!("{p:.decimals$}");
        let text = text.trim_end_matches('0').trim_end_matches('.');
        let read: f64 = text.parse().unwrap_or(p);

        if read != THRESHOLD {
            return format!("p = {text}");
        }
    }

    format!("p = {THRESHOLD}")
}

// How many values, their mean, and their variance (that of a sample); 0 when they are all the same
struct Summary {
    count: f64,
    mean: f64,
    var: f64,
}

impl Summary {
    fn of(values: &[f64]) -> Summary {
        let count = values.len() as f64;
        let mean = values.iter().sum::<f64>() / count;
        // What the mean's own rounding adds is taken away
        let (squares, rest) = values.iter().fold((0.0, 0.0), |(squares, rest), value| {
            let far = value - mean;
            (squares + far * far, rest + far)
        });
        let (least, most) = values.iter().fold(
            (f64::INFINITY, f64::NEG_INFINITY),
            |(least, most), value| (least.min(*value), most.max(*value)),
        );
        let same = most - least <= SAME * least.abs().max(most.abs());

        Summary {
            count,
            mean,
            var: if same {
                0.0
            } else {
                (squares - rest * rest / count) / (count - 1.0)
            },
        }
    }
}

fn student(about: About, statistic: f64, freedom: f64) -> Tested {
    Tested {
        about,
        sign: "t",
        statistic,
        freedom: Some(freedom),
        p: Law::Student(freedom).beyond(statistic),
    }
}

/// two_means
///
/// Args:    a, b: the values of two lists, in one unit
/// Returns: Welch's test of their means, two-sided, their variances not taken as equal; or why there is none
pub fn two_means(a: &[f64], b: &[f64]) -> Result<Tested, String> {
    if a.len() < 2 || b.len() < 2 {
        return Err(
            "ttest needs 2 values or more in each list: one value has no spread".to_owned(),
        );
    }

    let (a, b) = (Summary::of(a), Summary::of(b));
    let (of_a, of_b) = (a.var / a.count, b.var / b.count);
    let both = of_a + of_b;

    if both == 0.0 {
        return Err(
            "The values of each list are all the same: without a spread there is nothing to test"
                .to_owned(),
        );
    }

    // Shares of the whole, so that no square of small values is lost
    let (of_a, of_b) = (of_a / both, of_b / both);
    let freedom = 1.0 / (of_a * of_a / (a.count - 1.0) + of_b * of_b / (b.count - 1.0));
    Ok(student(
        About::Means,
        (a.mean - b.mean) / both.sqrt(),
        freedom,
    ))
}

/// one_mean
///
/// Args:    values: a list's; said: the mean it may have, in the same unit; words: that one as it is written
/// Returns: Student's test of the list's mean, two-sided, or why there is none
pub fn one_mean(values: &[f64], said: f64, words: String) -> Result<Tested, String> {
    if values.len() < 2 {
        return Err("ttest needs 2 values or more: one value has no spread".to_owned());
    }

    let own = Summary::of(values);

    if own.var == 0.0 {
        return Err(
            "The values are all the same: without a spread there is nothing to test".to_owned(),
        );
    }

    Ok(student(
        About::Mean(words),
        (own.mean - said) / (own.var / own.count).sqrt(),
        own.count - 1.0,
    ))
}

/// known_spread
///
/// Args:    values: a list's, one or more; said: the mean it may have; spread: the standard deviation known, over 0;
///          words: the mean said, as it is written
/// Returns: the normal law's test of the list's mean, two-sided, or why there is none
pub fn known_spread(
    values: &[f64],
    said: f64,
    spread: f64,
    words: String,
) -> Result<Tested, String> {
    if values.is_empty() {
        return Err("ztest needs a list of values".to_owned());
    }

    if spread <= 0.0 {
        return Err("The standard deviation known of ztest is over 0".to_owned());
    }

    let own = Summary::of(values);
    let statistic = (own.mean - said) / spread * own.count.sqrt();
    Ok(Tested {
        about: About::Mean(words),
        sign: "z",
        statistic,
        freedom: None,
        p: Law::Normal(0.0, 1.0).beyond(statistic),
    })
}

/// counts
///
/// Args:    observed, expected: as many counts in each; figures: how a number is written
/// Returns: the chi-squared test of the ones against the others, or why there is none
pub fn counts(
    observed: &[f64],
    expected: &[f64],
    figures: &dyn Fn(f64) -> String,
) -> Result<Tested, String> {
    if observed.len() < 2 {
        return Err("chi2test needs 2 counts or more in each list".to_owned());
    }

    if observed.iter().any(|one| *one < 0.0 || one.fract() != 0.0) {
        return Err(
            "chi2test compares counts: the ones observed are whole numbers from 0, not shares"
                .to_owned(),
        );
    }

    if expected.iter().any(|one| *one <= 0.0) {
        return Err("The counts expected of chi2test are over 0".to_owned());
    }

    if let Some(few) = expected.iter().find(|one| **one < LEAST_EXPECTED) {
        return Err(format!(
            "chi2test needs {} or more expected everywhere, and one is {}: put the smallest ones together",
            figures(LEAST_EXPECTED),
            figures(*few)
        ));
    }

    let (seen, said): (f64, f64) = (observed.iter().sum(), expected.iter().sum());

    if (seen - said).abs() > TOTAL * said {
        return Err(format!(
            "The counts observed add up to {} and those expected to {}: they are of the same total",
            figures(seen),
            figures(said)
        ));
    }

    let statistic = observed
        .iter()
        .zip(expected)
        .map(|(seen, said)| (seen - said).powi(2) / said)
        .sum();
    let freedom = observed.len() as f64 - 1.0;
    Ok(Tested {
        about: About::Counts,
        sign: "χ²",
        statistic,
        freedom: Some(freedom),
        p: Law::Chi2(freedom).beyond(statistic),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::value::figures;

    // Student's sleep data (Biometrika, 1908; R's `sleep`): the hours gained with each of two drugs
    const FIRST: &[f64] = &[0.7, -1.6, -0.2, -1.2, -0.1, 3.4, 3.7, 0.8, 0.0, 2.0];
    const SECOND: &[f64] = &[1.9, 0.8, 1.1, 0.1, -0.1, 4.4, 5.5, 1.6, 4.6, 3.4];
    const TIMES: &[f64] = &[12.1, 11.8, 12.6, 13.0, 12.2];

    fn close(own: f64, reference: f64) {
        assert!(
            (own - reference).abs() <= 1e-9 * reference.abs().min(1.0),
            "{own} is not {reference}"
        );
    }

    // The references marked "50 digits" were calculated for this test, apart from the engine: means and variances as exact
    // fractions, then the law's density integrated by a tanh-sinh quadrature with 50 digits (Python's decimal). What R is
    // known to print is written beside, from memory: R was not run. Only SciPy's two examples were fetched.

    #[test]
    fn two_means_are_welchs() {
        // 50 digits; R's t.test(extra ~ group, data = sleep) is known to print t = -1.8608, df = 17.776, p-value = 0.07939
        let sleep = two_means(FIRST, SECOND).unwrap();
        close(sleep.statistic, -1.860_813_467_486_853);
        close(sleep.freedom.unwrap(), 17.776_473_516_178_49);
        close(sleep.p, 0.079_394_140_187_358_14);

        // 50 digits
        let times = two_means(TIMES, &[14.1, 13.8, 14.6, 15.0, 14.4, 14.2]).unwrap();
        close(times.statistic, -7.451_261_702_690_295);
        close(times.freedom.unwrap(), 8.204_463_872_212_878);
        close(times.p, 0.000_063_599_525_468_185_05);

        // A p-value as small as this one keeps its figures; 50 digits
        let far = two_means(
            &[1.0, 2.0, 3.0, 4.0, 5.0],
            &[101.0, 102.0, 103.0, 104.0, 106.0],
        )
        .unwrap();
        close(far.statistic, -89.982_256_315_414_23);
        let share = far.p / 6.230_010_983_807_169e-13;
        assert!((share - 1.0).abs() < 1e-9, "{share}");
    }

    #[test]
    fn one_mean_is_students() {
        // The differences of the same data, 50 digits; R is known to print t = 4.0621, df = 9, p-value = 0.002833
        let gained = [1.2, 2.4, 1.3, 1.3, 0.0, 1.0, 1.8, 0.8, 4.6, 1.4];
        let own = one_mean(&gained, 0.0, "0".to_owned()).unwrap();
        close(own.statistic, 4.062_127_683_382_037);
        assert_eq!(own.freedom, Some(9.0));
        close(own.p, 0.002_832_890_197_384_273);

        // 50 digits
        let times = one_mean(TIMES, 12.0, "12".to_owned()).unwrap();
        close(times.statistic, 1.628_304_684_875_957_4);
        close(times.p, 0.178_791_181_705_843_2);
    }

    #[test]
    fn a_known_spread_is_read_in_the_normal_law() {
        // 50 digits
        let times = known_spread(TIMES, 12.0, 0.5, "12".to_owned()).unwrap();
        close(times.statistic, 1.520_526_224_699_857);
        close(times.p, 0.128_378_772_851_431_17);
        // One value of the unit law: twice the tail over 1.96, the 0.0250 of every table
        let one = known_spread(&[1.96], 0.0, 1.0, "0".to_owned()).unwrap();
        close(one.p, 0.049_995_790_296_440_87);
    }

    #[test]
    fn counts_are_pearsons() {
        // Fetched from SciPy's reference, scipy.stats.chisquare, its first two examples
        let even = 88.0 / 6.0;
        let seen = [16.0, 18.0, 16.0, 14.0, 12.0, 12.0];
        let own = counts(&seen, &[even; 6], &figures).unwrap();
        close(own.statistic, 2.0);
        close(own.p, 0.849_145_036_084_609_6);
        let own = counts(&seen, &[16.0, 16.0, 16.0, 16.0, 16.0, 8.0], &figures).unwrap();
        close(own.statistic, 3.5);
        close(own.p, 0.623_387_627_749_582_2);

        // Mendel's peas (1866), 9:3:3:1, 50 digits; R is known to print X-squared = 0.47002, p-value = 0.9254
        let own = counts(
            &[315.0, 108.0, 101.0, 32.0],
            &[312.75, 104.25, 104.25, 34.75],
            &figures,
        )
        .unwrap();
        close(own.statistic, 0.470_023_980_815_347_7);
        close(own.p, 0.925_425_895_103_616);
    }

    #[test]
    fn a_test_says_what_it_shows_and_never_that_means_are_equal() {
        let said = |about: About, p: f64| {
            Tested {
                about,
                sign: "t",
                statistic: 4.2137,
                freedom: Some(9.0),
                p,
            }
            .words(&figures)
        };
        assert_eq!(
            said(About::Means, 0.003),
            "The means differ (p = 0.003), t = 4.214"
        );
        assert_eq!(
            said(About::Means, 0.41),
            "No difference shown (p = 0.41), t = 4.214"
        );
        assert!(
            said(About::Mean("12 s".to_owned()), 1e-9)
                .starts_with("The mean differs from 12 s (p < 0.001)")
        );
        // On its own side of the threshold
        assert!(said(About::Counts, 0.0496).contains("expected (p = 0.0496)"));
        assert!(said(About::Means, 0.049_99).contains("differ (p = 0.04999)"));
        assert!(said(About::Means, 0.050_02).contains("shown (p = 0.05002)"));
        assert!(said(About::Means, 0.05).starts_with("No difference shown (p = 0.05)"));
        assert!(said(About::Means, 1.0).contains("(p = 1)"));
    }

    #[test]
    fn what_cannot_be_tested_says_why() {
        for (made, why) in [
            (two_means(&[1.0], &[1.0, 2.0]), "2 values or more"),
            (two_means(&[0.1; 3], &[0.3; 3]), "all the same"),
            (one_mean(&[1.0], 0.0, String::new()), "2 values or more"),
            (one_mean(&[0.1; 7], 0.0, String::new()), "all the same"),
            (known_spread(&[], 0.0, 1.0, String::new()), "a list"),
            (known_spread(&[1.0], 0.0, 0.0, String::new()), "over 0"),
            (counts(&[5.0], &[5.0], &figures), "2 counts"),
            (counts(&[5.5, 5.0], &[5.5, 5.0], &figures), "whole numbers"),
            (counts(&[5.0, 5.0], &[10.0, 0.0], &figures), "over 0"),
            (counts(&[5.0, 5.0], &[6.0, 4.0], &figures), "5 or more"),
            (counts(&[15.0, 5.0], &[9.0, 9.0], &figures), "add up to 20"),
        ] {
            let said = made.expect_err(why);
            assert!(said.contains(why), "{said}");
        }
        // One list without a spread is still compared with one that has some
        assert!(two_means(&[1.0, 1.0], &[2.0, 3.0]).is_ok());
    }
}
