// What a brick's look asks of its text past its font (docs/specs/inspector-looks.md, items 13 to 17),
// as the server measures and paints it: the space added between its letters, its capitals, its place
// from top to bottom and the most lines it shows. The same rules as the front's
// (apps/web/src/board/text-looks.ts), so that a box an agent makes hug its text is as tall as the page
// makes it, and a thumbnail shows the words the board shows. The text stored is never changed: its
// case is given to what is measured and painted alone.

use std::borrow::Cow;

use applied_contracts::style_more::{StyleMore, TextCase, VerticalAlign, parse_style};

/// TextLooks
///
/// Usage:  a look's words about its text: the space after each letter but a line's last, in percent
/// of the size; its case, None as typed; its place, None for the middle; the most lines it is drawn
/// on, None for all. The default is every text before.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct TextLooks {
    pub spacing: i32,
    pub case: Option<TextCase>,
    pub vertical: Option<VerticalAlign>,
    pub lines: Option<usize>,
}

impl TextLooks {
    /// of
    ///
    /// Args:    style_more: a brick's
    /// Returns: what it says of its text
    pub fn of(style_more: &str) -> Self {
        if style_more.is_empty() {
            return Self::default();
        }

        let StyleMore {
            spacing,
            case,
            vertical,
            lines,
            ..
        } = parse_style(style_more);

        Self {
            spacing: spacing.unwrap_or(0),
            case,
            vertical,
            lines: lines.and_then(|most| usize::try_from(most).ok()),
        }
    }

    /// spaced
    ///
    /// Returns: the space after a letter, as a share of its size
    pub fn spaced(&self) -> f64 {
        f64::from(self.spacing) / 100.0
    }

    /// most
    ///
    /// Args:    lines: how many a box holds
    /// Returns: how many are shown in it
    pub fn most(&self, lines: usize) -> usize {
        self.lines.map_or(lines, |most| most.min(lines))
    }

    /// placed_down
    ///
    /// Args:    room, block: the height the text lies in and its lines' together, in board units
    /// Returns: how far its middle is below its room's, 0 for a text that fills it
    pub fn placed_down(&self, room: f64, block: f64) -> f64 {
        let left = (room - block).max(0.0) / 2.0;

        match self.vertical {
            Some(VerticalAlign::Top) => -left,
            Some(VerticalAlign::Bottom) => left,
            _ => 0.0,
        }
    }

    /// drawn
    ///
    /// Args:    text: as typed
    /// Returns: the text as it is drawn (text-looks.ts, drawnCase): in capitals, in small letters, or
    ///          each word's first letter in capital, the others left as typed; an apostrophe is inside
    ///          its word, a hyphen is not
    pub fn drawn<'a>(&self, text: &'a str) -> Cow<'a, str> {
        match self.case {
            None => Cow::Borrowed(text),
            Some(TextCase::Upper) => Cow::Owned(text.to_uppercase()),
            Some(TextCase::Lower) => Cow::Owned(text.to_lowercase()),
            Some(TextCase::Title) => {
                let mut drawn = String::with_capacity(text.len());
                let mut inside = false;

                for c in text.chars() {
                    let letter = c.is_alphanumeric() || ('\u{300}'..='\u{36f}').contains(&c);

                    if letter && !inside {
                        drawn.extend(c.to_uppercase());
                    } else {
                        drawn.push(c);
                    }

                    inside = letter || (inside && matches!(c, '\'' | '’'));
                }

                Cow::Owned(drawn)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // The front's words too (apps/web/test/board/text-looks.spec.ts)
    #[test]
    fn a_text_is_drawn_in_its_case() {
        let drawn = |style: &str, text: &str| TextLooks::of(style).drawn(text).into_owned();

        assert_eq!(drawn("", "Réserver le refuge"), "Réserver le refuge");
        assert_eq!(drawn("case:upper", "étape, straße"), "ÉTAPE, STRASSE");
        assert_eq!(drawn("case:lower", "ÉTAPE 2"), "étape 2");
        assert_eq!(
            drawn("case:title", "l'été à saint-jean, 3 JOURS"),
            "L'été À Saint-Jean, 3 JOURS"
        );
    }

    #[test]
    fn a_text_lies_where_its_look_says() {
        let down =
            |style: &str, room: f64, block: f64| TextLooks::of(style).placed_down(room, block);

        assert_eq!(down("", 100.0, 20.0), 0.0);
        assert_eq!(down("valign:top", 100.0, 20.0), -40.0);
        assert_eq!(down("valign:bottom", 100.0, 20.0), 40.0);
        assert_eq!(down("valign:bottom", 10.0, 20.0), 0.0);
    }
}
