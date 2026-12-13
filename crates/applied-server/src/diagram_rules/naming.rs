// Names as the naming conventions read them (docs/specs/database-design-checks.md, item 7): a
// name's words, its case (snake_case, camelCase, PascalCase), the page's own case taken from most
// of its names, a name written in another case, and an English word made singular or plural. Pure
// functions on strings, so the checks and their renames are tested alone.

/// Case
///
/// Usage:  a way of writing a name of several words.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Case {
    Snake,
    Camel,
    Pascal,
}

impl Case {
    /// name
    ///
    /// Returns: the case as the settings and the messages write it
    pub fn name(self) -> &'static str {
        match self {
            Case::Snake => "snake_case",
            Case::Camel => "camelCase",
            Case::Pascal => "PascalCase",
        }
    }

    /// named
    ///
    /// Args:    name: a case's as the settings write it
    /// Returns: the case, None for another word
    pub fn named(name: &str) -> Option<Case> {
        match name {
            "snake_case" => Some(Case::Snake),
            "camelCase" => Some(Case::Camel),
            "PascalCase" => Some(Case::Pascal),
            _ => None,
        }
    }
}

/// words
///
/// Args:    name: a name as written
/// Returns: its words in lower case: split at anything not an ASCII letter or digit, and where a
///          lower-case letter or a digit meets a capital (`orderItems`) or a run of capitals meets
///          a word (`HTTPServer` → http, server). Other characters are dropped
pub fn words(name: &str) -> Vec<String> {
    let chars: Vec<char> = name.chars().collect();
    let mut words: Vec<String> = Vec::new();
    let mut word = String::new();

    for (i, &c) in chars.iter().enumerate() {
        if !c.is_ascii_alphanumeric() {
            if !word.is_empty() {
                words.push(std::mem::take(&mut word));
            }
            continue;
        }

        if c.is_ascii_uppercase() && !word.is_empty() {
            let previous = chars[i - 1];
            let next_lower = chars.get(i + 1).is_some_and(char::is_ascii_lowercase);

            if previous.is_ascii_lowercase()
                || previous.is_ascii_digit()
                || (previous.is_ascii_uppercase() && next_lower)
            {
                words.push(std::mem::take(&mut word));
            }
        }

        word.push(c.to_ascii_lowercase());
    }

    if !word.is_empty() {
        words.push(word);
    }

    words
}

/// fits
///
/// Args:    name; case
/// Returns: whether the name is written in that case. A one-word lower-case name fits both
///          snake_case and camelCase
pub fn fits(name: &str, case: Case) -> bool {
    let mut chars = name.chars();
    let Some(first) = chars.next() else {
        return false;
    };
    let rest = chars.as_str();

    match case {
        Case::Snake => {
            first.is_ascii_lowercase()
                && rest
                    .chars()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_')
                && !name.contains("__")
                && !name.ends_with('_')
        }
        Case::Camel => {
            first.is_ascii_lowercase() && rest.chars().all(|c| c.is_ascii_alphanumeric())
        }
        Case::Pascal => {
            first.is_ascii_uppercase() && rest.chars().all(|c| c.is_ascii_alphanumeric())
        }
    }
}

/// style_of
///
/// Args:    name
/// Returns: the one case it shows: snake_case with an underscore, camelCase with a capital,
///          PascalCase; None for a one-word lower-case name (it shows none) or a name in no case
pub fn style_of(name: &str) -> Option<Case> {
    if fits(name, Case::Snake) && name.contains('_') {
        Some(Case::Snake)
    } else if fits(name, Case::Camel) && name.chars().any(|c| c.is_ascii_uppercase()) {
        Some(Case::Camel)
    } else if fits(name, Case::Pascal) {
        Some(Case::Pascal)
    } else {
        None
    }
}

/// dominant
///
/// Args:    names: a page's tables' or columns' names
/// Returns: the page's own case: the one of at least 3 in 4 of the names that show one, when at
///          least 5 do; None for a small or a mixed page
pub fn dominant<'a>(names: impl Iterator<Item = &'a str>) -> Option<Case> {
    let mut counts = [0usize; 3];

    for name in names {
        match style_of(name) {
            Some(Case::Snake) => counts[0] += 1,
            Some(Case::Camel) => counts[1] += 1,
            Some(Case::Pascal) => counts[2] += 1,
            None => {}
        }
    }

    let total: usize = counts.iter().sum();
    let (index, most) = counts
        .iter()
        .enumerate()
        .max_by_key(|(_, count)| **count)
        .map(|(index, count)| (index, *count))
        .unwrap_or((0, 0));

    if total < 5 || most * 4 < total * 3 {
        return None;
    }

    Some([Case::Snake, Case::Camel, Case::Pascal][index])
}

/// convert
///
/// Args:    name; case
/// Returns: the name's words written in that case; empty when it has no word
pub fn convert(name: &str, case: Case) -> String {
    join(&words(name), case)
}

/// join
///
/// Args:    words: in lower case; case
/// Returns: the words written in that case
pub fn join(words: &[String], case: Case) -> String {
    let capital = |word: &str| {
        let mut chars = word.chars();
        chars
            .next()
            .map(|first| first.to_ascii_uppercase().to_string() + chars.as_str())
            .unwrap_or_default()
    };

    match case {
        Case::Snake => words.join("_"),
        Case::Camel => words
            .iter()
            .enumerate()
            .map(|(i, word)| if i == 0 { word.clone() } else { capital(word) })
            .collect(),
        Case::Pascal => words.iter().map(|word| capital(word)).collect(),
    }
}

// Words whose singular and plural are one
const UNCOUNTABLE: [&str; 16] = [
    "audio",
    "data",
    "equipment",
    "feedback",
    "info",
    "information",
    "media",
    "metadata",
    "money",
    "news",
    "series",
    "sheep",
    "software",
    "species",
    "staff",
    "status",
];

// Irregular words: singular, plural
const IRREGULAR: [(&str, &str); 9] = [
    ("person", "people"),
    ("child", "children"),
    ("man", "men"),
    ("woman", "women"),
    ("mouse", "mice"),
    ("goose", "geese"),
    ("tooth", "teeth"),
    ("foot", "feet"),
    ("index", "indexes"),
];

/// is_plural
///
/// Args:    word: in lower case
/// Returns: whether it is plural, by English rules; None for a word both singular and plural
///          (`data`, `status`), which is never hinted
pub fn is_plural(word: &str) -> Option<bool> {
    if UNCOUNTABLE.contains(&word) {
        return None;
    }
    if IRREGULAR.iter().any(|(_, plural)| *plural == word) {
        return Some(true);
    }
    if IRREGULAR.iter().any(|(singular, _)| *singular == word) {
        return Some(false);
    }
    if word.ends_with("ss") || word.ends_with("us") || word.ends_with("is") {
        return Some(false);
    }

    Some(word.ends_with('s'))
}

/// plural
///
/// Args:    word: singular, in lower case
/// Returns: its plural: `-ies` after a consonant's y, `-es` after s, x, z, ch, sh, `-s` otherwise
pub fn plural(word: &str) -> String {
    if let Some((_, plural)) = IRREGULAR.iter().find(|(singular, _)| *singular == word) {
        return (*plural).to_owned();
    }

    let before_y = word.len() >= 2 && !"aeiou".contains(&word[word.len() - 2..word.len() - 1]);

    if word.ends_with('y') && before_y {
        format!("{}ies", &word[..word.len() - 1])
    } else if ["s", "x", "z", "ch", "sh"]
        .iter()
        .any(|end| word.ends_with(end))
    {
        format!("{word}es")
    } else {
        format!("{word}s")
    }
}

/// singular
///
/// Args:    word: plural, in lower case
/// Returns: its singular, the rules of `plural` undone
pub fn singular(word: &str) -> String {
    if let Some((singular, _)) = IRREGULAR.iter().find(|(_, plural)| *plural == word) {
        return (*singular).to_owned();
    }

    if let Some(stem) = word.strip_suffix("ies") {
        return format!("{stem}y");
    }
    for end in ["sses", "xes", "zes", "ches", "shes"] {
        if word.ends_with(end) {
            return word[..word.len() - 2].to_owned();
        }
    }

    word.strip_suffix('s').unwrap_or(word).to_owned()
}

/// with_number
///
/// Args:    name: a table's; plural: the number wanted
/// Returns: the name with its last word made singular or plural, written as the name is (its
///          case, or snake_case for a name in none); None when its last word already is, or is
///          both (`data`)
pub fn with_number(name: &str, plural_wanted: bool) -> Option<String> {
    let mut list = words(name);
    let last = list.last()?;

    if is_plural(last)? == plural_wanted {
        return None;
    }

    let changed = if plural_wanted {
        plural(last)
    } else {
        singular(last)
    };
    *list.last_mut()? = changed;
    let case = style_of(name).unwrap_or(if fits(name, Case::Snake) {
        Case::Snake
    } else if name.starts_with(|c: char| c.is_ascii_uppercase()) {
        Case::Pascal
    } else {
        Case::Snake
    });

    Some(join(&list, case))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_names_words() {
        assert_eq!(words("order_items"), ["order", "items"]);
        assert_eq!(words("orderItems"), ["order", "items"]);
        assert_eq!(words("OrderItems"), ["order", "items"]);
        assert_eq!(words("HTTPServer2Log"), ["http", "server2", "log"]);
        assert_eq!(words("unit price"), ["unit", "price"]);
        assert_eq!(words("café-bar"), ["caf", "bar"]);
    }

    #[test]
    fn cases_and_styles() {
        assert!(fits("email", Case::Snake) && fits("email", Case::Camel));
        assert!(!fits("Email", Case::Snake));
        assert_eq!(style_of("email"), None);
        assert_eq!(style_of("order_items"), Some(Case::Snake));
        assert_eq!(style_of("orderItems"), Some(Case::Camel));
        assert_eq!(style_of("Orders"), Some(Case::Pascal));
        assert_eq!(style_of("unit price"), None);
        assert_eq!(convert("OrderItems", Case::Snake), "order_items");
        assert_eq!(convert("order_items", Case::Camel), "orderItems");
        assert_eq!(convert("order_items", Case::Pascal), "OrderItems");
    }

    #[test]
    fn the_pages_own_case() {
        let snake = [
            "order_items",
            "customer_id",
            "created_at",
            "unit_price",
            "OrderLines",
        ];
        // 4 of 5 is past 3 in 4
        assert_eq!(dominant(snake.into_iter()), Some(Case::Snake));
        // Fewer than 5 names showing a case: none; one-word names show none
        assert_eq!(dominant(["order_items", "id", "email"].into_iter()), None);
        // Mixed: none
        let mixed = ["a_b", "c_d", "e_f", "gH", "iJ", "kL"];
        assert_eq!(dominant(mixed.into_iter()), None);
    }

    #[test]
    fn singular_and_plural() {
        assert_eq!(is_plural("customers"), Some(true));
        assert_eq!(is_plural("address"), Some(false));
        assert_eq!(is_plural("status"), None);
        assert_eq!(is_plural("people"), Some(true));
        assert_eq!(plural("category"), "categories");
        assert_eq!(plural("day"), "days");
        assert_eq!(plural("box"), "boxes");
        assert_eq!(plural("address"), "addresses");
        assert_eq!(singular("categories"), "category");
        assert_eq!(singular("addresses"), "address");
        assert_eq!(singular("orders"), "order");
        assert_eq!(with_number("customer", true).as_deref(), Some("customers"));
        assert_eq!(
            with_number("OrderItem", true).as_deref(),
            Some("OrderItems")
        );
        assert_eq!(
            with_number("order_items", false).as_deref(),
            Some("order_item")
        );
        assert_eq!(with_number("customers", true), None);
        assert_eq!(with_number("metadata", true), None);
    }
}
