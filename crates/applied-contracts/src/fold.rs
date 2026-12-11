// A text folded for the search, as packages/contracts/src/board.fold.ts folds it: lower case, the
// Latin letters' accents taken away ("Réunion" and "reunion" alike), æ, œ, ß and þ written out,
// and the combining marks dropped, so a word is found however it was accented. The shared
// fixtures (packages/contracts/fixtures/fold.json) hold both sides to the same folds.

// Each base letter and the letters folded to it, lower case
const ACCENTED: [(&str, &str); 23] = [
    ("a", "àáâãäåāăą"),
    ("c", "çćĉċč"),
    ("d", "ďđð"),
    ("e", "èéêëēĕėęě"),
    ("g", "ĝğġģ"),
    ("h", "ĥħ"),
    ("i", "ìíîïĩīĭįı"),
    ("j", "ĵ"),
    ("k", "ķ"),
    ("l", "ĺļľŀł"),
    ("n", "ñńņňŉ"),
    ("o", "òóôõöøōŏő"),
    ("r", "ŕŗř"),
    ("s", "śŝşš"),
    ("t", "ţťŧ"),
    ("u", "ùúûüũūŭůűų"),
    ("w", "ŵ"),
    ("y", "ýÿŷ"),
    ("z", "źżž"),
    ("ae", "æ"),
    ("oe", "œ"),
    ("ss", "ß"),
    ("th", "þ"),
];

// A lower-case letter's fold: its base letter, or itself
fn fold_letter(letter: char, into: &mut String) {
    if ('\u{300}'..='\u{36f}').contains(&letter) {
        return;
    }

    if letter.is_ascii() {
        into.push(letter);
        return;
    }

    match ACCENTED
        .iter()
        .find(|(_, letters)| letters.contains(letter))
    {
        Some((base, _)) => into.push_str(base),
        None => into.push(letter),
    }
}

/// fold
///
/// Args:    text: any
/// Returns: the text as the search compares it: lower case, Latin accents taken away, æ, œ, ß
///          and þ written out, combining marks dropped
pub fn fold(text: &str) -> String {
    let mut folded = String::with_capacity(text.len());
    fold_into(text, &mut folded);
    folded
}

/// fold_into
///
/// Args:    text: any; into: emptied, then the text folded into it
/// Purpose: the search folds every brick's text: one buffer kept for them all
pub fn fold_into(text: &str, into: &mut String) {
    into.clear();

    for char in text.chars() {
        if char.is_ascii() {
            into.push(char.to_ascii_lowercase());
            continue;
        }

        for letter in char.to_lowercase() {
            fold_letter(letter, into);
        }
    }
}
