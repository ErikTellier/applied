// A project written as a person writes it, for the engine's tests: lines with their page, their
// section, and a value or a formula typed with names. `run` binds the formulas, stores them with ids,
// and calculates the sheet, as the server will.

#![allow(dead_code)]

use applied_formulas::{Entry, Line, Names, Place, Quantity, Sheet, Unit, bind, show};

enum Kind {
    Value(String, String),
    Formula(String),
}

/// A project of lines.
pub struct Book {
    entries: Vec<Entry>,
    kinds: Vec<(i64, Kind, Option<String>)>,
    pub sheet: Sheet,
    /// Each formula as stored, by its line.
    pub stored: Vec<(i64, String)>,
}

impl Book {
    pub fn new() -> Book {
        Book {
            entries: Vec::new(),
            kinds: Vec::new(),
            sheet: Sheet::new(),
            stored: Vec::new(),
        }
    }

    fn add(&mut self, page: &str, section: Option<&str>, name: &str, kind: Kind) -> i64 {
        let id = i64::try_from(self.entries.len()).unwrap_or(0) + 1;
        self.entries.push(Entry {
            id,
            name: name.to_owned(),
            page: page.to_owned(),
            section: section.map(str::to_owned),
        });
        self.kinds.push((id, kind, None));
        id
    }

    /// A line given a value, "12" in "V".
    pub fn value(&mut self, page: &str, name: &str, number: &str, unit: &str) -> i64 {
        self.add(
            page,
            None,
            name,
            Kind::Value(number.to_owned(), unit.to_owned()),
        )
    }

    /// A line given a value, in a section.
    pub fn value_in(&mut self, page: &str, section: &str, name: &str, number: &str) -> i64 {
        self.add(
            page,
            Some(section),
            name,
            Kind::Value(number.to_owned(), String::new()),
        )
    }

    /// A line given a formula typed with names.
    pub fn formula(&mut self, page: &str, name: &str, text: &str) -> i64 {
        self.add(page, None, name, Kind::Formula(text.to_owned()))
    }

    /// A line given a formula, in a section.
    pub fn formula_in(&mut self, page: &str, section: &str, name: &str, text: &str) -> i64 {
        self.add(page, Some(section), name, Kind::Formula(text.to_owned()))
    }

    /// The line's result shown in a unit chosen.
    pub fn choose(&mut self, id: i64, unit: &str) {
        if let Some(kind) = self.kinds.iter_mut().find(|(own, _, _)| *own == id) {
            kind.2 = Some(unit.to_owned());
        }
    }

    pub fn names(&self) -> Names {
        Names::new(self.entries.clone())
    }

    fn place(&self, id: i64) -> Place {
        let entry = self.entries.iter().find(|entry| entry.id == id);
        Place {
            page: entry.map(|entry| entry.page.clone()).unwrap_or_default(),
            section: entry.and_then(|entry| entry.section.clone()),
        }
    }

    /// The line as the sheet takes it: a formula bound with the names, stored, then read back.
    pub fn line(&self, id: i64) -> Line {
        self.line_with(id, &self.names())
    }

    fn line_with(&self, id: i64, names: &Names) -> Line {
        let (_, kind, chosen) = self
            .kinds
            .iter()
            .find(|(own, _, _)| *own == id)
            .expect("a line of the book");
        let line = match kind {
            Kind::Value(number, unit) => match Quantity::read(number, unit) {
                Ok(quantity) => Line::value(id, quantity),
                Err(fault) => Line {
                    id,
                    given: applied_formulas::Given::Fault(fault),
                    chosen: None,
                    loose: false,
                },
            },
            Kind::Formula(text) => match bind(text, names, &self.place(id)) {
                Ok(formula) => Line::formula(id, &formula.stored()),
                Err(fault) => Line {
                    id,
                    given: applied_formulas::Given::Fault(fault),
                    chosen: None,
                    loose: false,
                },
            },
        };
        let chosen = chosen
            .as_ref()
            .and_then(|unit| Unit::read(unit).ok().flatten());
        line.in_unit(chosen)
    }

    /// Every line set and calculated.
    pub fn run(&mut self) -> Vec<i64> {
        let ids: Vec<i64> = self.kinds.iter().map(|(id, _, _)| *id).collect();
        let names = self.names();

        for id in ids {
            let line = self.line_with(id, &names);

            if let applied_formulas::Given::Formula(formula) = &line.given {
                self.stored.push((id, formula.stored()));
            }

            self.sheet.set(line);
        }

        self.sheet.calculate()
    }

    /// A line's name, a deleted one's too.
    pub fn name(&self, id: i64) -> String {
        self.entries
            .iter()
            .find(|entry| entry.id == id)
            .map_or_else(|| format!("{{{id}}}"), |entry| entry.name.clone())
    }

    /// What a line's block shows: its result, or its error in words.
    pub fn shown(&self, id: i64) -> String {
        match self.sheet.shown(id) {
            Some(Ok(shown)) => shown.text(),
            Some(Err(fault)) => fault.words(&|id| self.name(id)),
            None => "nothing".to_owned(),
        }
    }

    /// A formula stored, shown with names from its line's place.
    pub fn show(&self, id: i64) -> String {
        let stored = &self
            .stored
            .iter()
            .find(|(own, _)| *own == id)
            .expect("a formula")
            .1;
        let formula = applied_formulas::Formula::read(stored).expect("a formula stored reads");
        show(&formula, &self.names(), &self.place(id))
    }

    /// Renames a line, as a person does on its block.
    pub fn rename(&mut self, id: i64, name: &str) {
        if let Some(entry) = self.entries.iter_mut().find(|entry| entry.id == id) {
            entry.name = name.to_owned();
        }
    }
}

/// calc
///
/// Args:    text: a formula that reads no line
/// Returns: what its block would show
pub fn calc(text: &str) -> String {
    let mut book = Book::new();
    let id = book.formula("Page", "x", text);
    book.run();
    book.shown(id)
}
