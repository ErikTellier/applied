// The lines of a project calculated together (docs/specs/formulas.md, items 40 to 42 and "Calculating"):
// a graph of who reads whom, kept between changes. A change calculates the lines after it in order, and
// stops where a result comes out the same. The lines that read one another in a ring are each told the
// ring; a line that reads a fault says which first fault it waits for; one that reads a line deleted
// says so, and is calculated again if the line comes back.

use std::collections::{BTreeSet, VecDeque};
use std::sync::Arc;

use crate::algebra::{exactly, exactly_complex};
use crate::complex::is_meant;
use crate::eval::{Lines, evaluate};
use crate::fault::Fault;
use crate::ids::{IdMap, IdSet};
use crate::parse::Formula;
use crate::plot::{Kept, Sight};
use crate::unit::{Held, PLAIN, Unit};
use crate::value::{List, Quantity, Shown, Value};

/// The steps one line may spend.
pub const LINE_STEPS: u64 = 2_000_000;
/// The steps a whole change may spend.
pub const CHANGE_STEPS: u64 = 20_000_000;

/// What a line is given.
#[derive(Debug, Clone, PartialEq)]
pub enum Given {
    Value(Quantity),
    /// A list kept on a variables page, its values given (docs/specs/plots-and-algebra.md, item 24).
    List(List),
    /// A formula, settled, its lines by their ids.
    Formula(Formula),
    /// What was typed and could not be read.
    Fault(Fault),
}

/// Line
///
/// Usage:  a line as the sheet calculates it: its id, what it is given, the unit chosen for its result, if
///         any, and whether it is calculated without units, its values those of the SI.
#[derive(Debug, Clone, PartialEq)]
pub struct Line {
    pub id: i64,
    pub given: Given,
    pub chosen: Option<Unit>,
    pub loose: bool,
}

impl Line {
    /// A line given a value.
    pub fn value(id: i64, quantity: Quantity) -> Line {
        Line {
            id,
            given: Given::Value(quantity),
            chosen: None,
            loose: false,
        }
    }

    /// formula
    ///
    /// Args:    id: the line; stored: its formula as stored, "{12} * 3"
    /// Returns: the line; a formula that cannot be read keeps its fault
    pub fn formula(id: i64, stored: &str) -> Line {
        Line {
            id,
            given: match Formula::read(stored).and_then(Formula::settle) {
                Ok(formula) => Given::Formula(formula),
                Err(fault) => Given::Fault(fault),
            },
            chosen: None,
            loose: false,
        }
    }

    /// The same line, its result shown in a unit chosen.
    pub fn in_unit(self, chosen: Option<Unit>) -> Line {
        Line { chosen, ..self }
    }

    fn reads(&self) -> Vec<i64> {
        match &self.given {
            Given::Formula(formula) => formula.reads(),
            _ => Vec::new(),
        }
    }
}

/// What a line is worth, or why it is worth nothing.
pub type Outcome = Result<Value, Fault>;

/// Sheet
///
/// Usage:  `set` and `remove` lines, then `calculate`; `outcome` and `shown` read the results.
#[derive(Debug, Clone, Default)]
pub struct Sheet {
    /// Shared by the sheets copied from one: a trial copies a project's lines at each move of a slider.
    lines: IdMap<Arc<(Line, Vec<i64>)>>,
    /// Who reads each line, a line deleted included, so that it is read again if it comes back.
    readers: IdMap<Arc<BTreeSet<i64>>>,
    outcomes: IdMap<Outcome>,
    dirty: BTreeSet<i64>,
    /// The lines that ran out of steps because the change had spent them, to try again.
    starved: BTreeSet<i64>,
    /// The plots zoomed or panned, with what they show.
    views: IdMap<Sight>,
    /// The plots whose height is held, with its bottom and its top.
    held: IdMap<(f64, f64)>,
    /// How many lines the last `calculate` calculated.
    calculated: usize,
}

impl Sheet {
    /// An empty sheet.
    pub fn new() -> Sheet {
        Sheet::default()
    }

    /// set
    ///
    /// Args:    line: a line new or changed
    /// Purpose: it and what reads it are calculated at the next `calculate`
    pub fn set(&mut self, line: Line) {
        let id = line.id;
        let reads = line.reads();

        if let Some(old) = self.lines.remove(&id) {
            for read in &old.1 {
                if let Some(readers) = self.readers.get_mut(read) {
                    Arc::make_mut(readers).remove(&id);
                }
            }
        }

        for read in &reads {
            Arc::make_mut(self.readers.entry(*read).or_default()).insert(id);
        }

        self.lines.insert(id, Arc::new((line, reads)));
        self.dirty.insert(id);
    }

    /// remove
    ///
    /// Args:    id: a line deleted
    /// Purpose: what reads it says so at the next `calculate`
    pub fn remove(&mut self, id: i64) {
        if let Some(old) = self.lines.remove(&id) {
            for read in &old.1 {
                if let Some(readers) = self.readers.get_mut(read) {
                    Arc::make_mut(readers).remove(&id);
                }
            }
        }

        self.outcomes.remove(&id);
        self.dirty.remove(&id);
        self.starved.remove(&id);

        if let Some(readers) = self.readers.get(&id) {
            self.dirty.extend(readers.iter().copied());
        }
    }

    /// behind
    ///
    /// Args:    id: a line
    /// Returns: a sheet of that line and of those it depends on alone, near or far
    /// Purpose: a line calculated again and again (a curve, a value looked for, a doubt) without the
    ///          rest of the project
    pub fn behind(&self, id: i64) -> Sheet {
        let mut seen = IdSet::default();
        let mut stack = vec![id];
        let mut behind = Sheet::new();

        while let Some(id) = stack.pop() {
            if !seen.insert(id) {
                continue;
            }

            if let Some((line, reads)) = self.lines.get(&id).map(Arc::as_ref) {
                behind.set(line.clone());
                stack.extend(reads.iter().copied());
            }
        }

        behind.calculate();
        behind
    }

    /// reaches
    ///
    /// Args:    id: a line; wanted: asked of each line it depends on, near or far, and of itself
    /// Returns: whether one of them is wanted, nothing being calculated
    pub fn reaches(&self, id: i64, wanted: &dyn Fn(i64) -> bool) -> bool {
        let mut seen = IdSet::default();
        let mut stack = vec![id];

        while let Some(id) = stack.pop() {
            if !seen.insert(id) {
                continue;
            }

            if wanted(id) {
                return true;
            }

            if let Some(held) = self.lines.get(&id) {
                stack.extend(held.1.iter().copied());
            }
        }

        false
    }

    /// A line as it was set.
    pub fn line(&self, id: i64) -> Option<&Line> {
        self.lines.get(&id).map(|held| &held.0)
    }

    /// The lines' ids, in no order.
    pub fn ids(&self) -> impl Iterator<Item = i64> + '_ {
        self.lines.keys().copied()
    }

    /// The lines given a value, in the order of their ids.
    pub fn given(&self) -> Vec<(i64, &Quantity)> {
        let mut given: Vec<(i64, &Quantity)> = self
            .lines
            .iter()
            .filter_map(|(id, held)| match &held.0.given {
                Given::Value(quantity) => Some((*id, quantity)),
                _ => None,
            })
            .collect();
        given.sort_unstable_by_key(|(id, _)| *id);
        given
    }

    /// empties
    ///
    /// Args:    id: a line
    /// Returns: the values nobody has filled that it waits for, near or far, in the order of their ids
    pub fn empties(&self, id: i64) -> Vec<i64> {
        let mut seen = IdSet::default();
        let mut stack = vec![id];
        let mut empties = Vec::new();

        while let Some(id) = stack.pop() {
            if !seen.insert(id) {
                continue;
            }

            if let Some((line, reads)) = self.lines.get(&id).map(Arc::as_ref) {
                if line.given == Given::Fault(Fault::Empty) {
                    empties.push(id);
                }

                stack.extend(reads.iter().copied());
            }
        }

        empties.sort_unstable();
        empties
    }

    /// The outcome of a line, once calculated.
    pub fn outcome(&self, id: i64) -> Option<&Outcome> {
        self.outcomes.get(&id)
    }

    /// The result of a line as it is written, in its unit chosen.
    pub fn shown(&self, id: i64) -> Option<Result<Shown, Fault>> {
        let line = self.line(id)?;
        let outcome = self.outcomes.get(&id)?;
        Some(
            outcome
                .as_ref()
                .map(|value| value.shown(line.chosen.as_ref()))
                .map_err(Clone::clone),
        )
    }

    /// trial
    ///
    /// Args:    lines: lines changed while a slider is dragged or a formula typed
    /// Returns: the outcomes they change, calculated apart: the sheet itself is left as it was
    pub fn trial(&self, lines: Vec<Line>) -> Vec<(i64, Outcome)> {
        let mut trial = self.clone();

        for line in lines {
            trial.set(line);
        }

        trial
            .calculate()
            .into_iter()
            .filter_map(|id| trial.outcomes.get(&id).map(|outcome| (id, outcome.clone())))
            .collect()
    }

    /// set_view
    ///
    /// Args:    id: a line's; view: what its plot shows, None for its formula's own range
    /// Purpose: read by the next `calculate`
    pub fn set_view(&mut self, id: i64, view: Option<Sight>) {
        match view {
            Some(view) => self.views.insert(id, view),
            None => self.views.remove(&id),
        };
        self.dirty.insert(id);
    }

    /// hold_views
    ///
    /// Args:    but: the lines tried, whose own plot is what is being changed
    /// Purpose: every other plot keeps the height it shows while a value it reads is dragged: refitted at each move,
    ///          `a sin(x)` would stand still and only its axis's numbers would change
    pub fn hold_views(&mut self, but: &[i64]) {
        self.held = self
            .outcomes
            .iter()
            .filter_map(|(id, outcome)| match outcome {
                Ok(Value::Plot(plot)) if !but.contains(id) => Some((*id, plot.view.y)),
                Ok(Value::Surfaces(drawn)) if !but.contains(id) => Some((*id, drawn.height)),
                _ => None,
            })
            .collect();
    }

    /// resume
    ///
    /// Args:    before: a sheet calculated, of this project as it was or of any other
    /// Purpose: the lines that are the same in both, and read the same, keep their outcome at the next `calculate`: a
    ///          project read again after a write calculates what the write changed, not its thousand plots
    pub fn resume(&mut self, before: &Sheet) {
        // Outcomes of heights held, or not brought up to date, are not those of the lines alone
        if !before.held.is_empty() || !before.dirty.is_empty() {
            return;
        }

        let mut changed: Vec<i64> = before
            .lines
            .keys()
            .filter(|id| !self.lines.contains_key(id))
            .copied()
            .collect();

        for (id, held) in &self.lines {
            let same = before.lines.get(id).is_some_and(|old| old == held)
                && self.views.get(id) == before.views.get(id)
                && !before.starved.contains(id);

            match before.outcomes.get(id).filter(|_| same) {
                Some(outcome) => {
                    self.outcomes.insert(*id, outcome.clone());
                    self.dirty.remove(id);
                }
                None => changed.push(*id),
            }
        }

        // What reads them is calculated again even when they come out the same: a line's unit is read beside its value
        for id in changed {
            if let Some(readers) = self.readers.get(&id) {
                self.dirty.extend(readers.iter().copied());
            }
        }
    }

    /// calculate
    ///
    /// Returns: the lines whose outcome changed, in the order they were calculated
    /// Purpose: brings every outcome up to date after `set` and `remove`
    pub fn calculate(&mut self) -> Vec<i64> {
        let affected = self.affected();
        let order = rings(&affected, |id| {
            self.lines
                .get(&id)
                .map(|held| held.1.as_slice())
                .unwrap_or_default()
        });
        let mut changed: IdSet = IdSet::default();
        let mut changes = Vec::new();
        let mut left = CHANGE_STEPS;
        self.calculated = 0;

        for ring in order {
            let looped = ring.len() > 1
                || self
                    .lines
                    .get(&ring[0])
                    .is_some_and(|held| held.1.contains(&ring[0]));
            let mut found: Vec<(i64, Outcome)> = Vec::new();

            if looped {
                let members: IdSet = ring.iter().copied().collect();

                for id in &ring {
                    found.push((*id, Err(Fault::Loop(self.cycle(*id, &members)))));
                }
            } else {
                let id = ring[0];
                let (line, reads) = self.lines[&id].as_ref();
                let due = self.dirty.contains(&id)
                    || reads.iter().any(|read| changed.contains(read))
                    || self.starved.contains(&id)
                    || !self.outcomes.contains_key(&id);

                if !due {
                    continue;
                }

                let given = LINE_STEPS.min(left);
                let mut steps = given;
                let outcome = self.evaluate(line, &mut steps);
                left -= given - steps;

                if outcome == Err(Fault::TooLong) && given < LINE_STEPS {
                    self.starved.insert(id);
                } else {
                    self.starved.remove(&id);
                }

                found.push((id, outcome));
            }

            self.calculated += found.len();

            for (id, outcome) in found {
                if self.outcomes.get(&id) != Some(&outcome) {
                    changed.insert(id);
                    changes.push(id);
                    self.outcomes.insert(id, outcome);
                }
            }
        }

        self.dirty.clear();
        changes
    }

    /// How many lines the last `calculate` calculated, those that came out the same included, and none of those whose
    /// outcome was kept.
    pub fn calculated(&self) -> usize {
        self.calculated
    }

    // The lines dirty and all that read them, near or far
    fn affected(&self) -> Vec<i64> {
        let mut affected: Vec<i64> = self
            .reached(&[])
            .into_iter()
            .filter(|id| self.lines.contains_key(id))
            .collect();
        affected.sort_unstable();
        affected
    }

    /// reached
    ///
    /// Args:    from: lines changed in what the sheet does not know, a name or a tolerance; none for the sheet's own
    /// Returns: those, the lines the next `calculate` starts from, and all that read them, near or far: any other line
    ///          is what it was, as is all it depends on
    pub fn reached(&self, from: &[i64]) -> IdSet {
        let mut seen = IdSet::default();
        let mut stack: Vec<i64> = self.dirty.iter().chain(from).copied().collect();

        // A line the change left without steps tries again
        stack.extend(self.starved.iter().copied());

        while let Some(id) = stack.pop() {
            if !seen.insert(id) {
                continue;
            }

            if let Some(readers) = self.readers.get(&id) {
                stack.extend(readers.iter().copied());
            }
        }

        seen
    }

    fn evaluate(&self, line: &Line, steps: &mut u64) -> Outcome {
        let value = match &line.given {
            Given::Value(quantity) => Value::Number(quantity.clone()),
            Given::List(list) => Value::List(list.clone()),
            Given::Fault(fault) => return Err(fault.clone()),
            Given::Formula(formula) => {
                let lines = Lines {
                    own: line.id,
                    value: &|id| self.read(id),
                    unit: &|id| self.unit_beside(id),
                    view: {
                        let held = self.held.get(&line.id).copied();
                        let sight = self.views.get(&line.id).copied().unwrap_or_default();
                        Kept {
                            x: sight.view.map(|view| view.x),
                            y: sight.view.map_or(held, |view| Some(view.y)),
                            turn: sight.turn,
                            tall: held,
                        }
                    },
                };
                let mut value = evaluate(formula, &lines, line.loose, steps)?;

                // The one place where a value is said to be known exactly: 1/3, 2√2
                if let Value::Number(own) = &mut value
                    && own.known.is_none()
                    && own.is_plain()
                    && !own.loose
                    && line.chosen.is_none()
                    && formula.over.is_none()
                {
                    own.known = exactly(formula, own.value, &|id| self.read(id).ok());
                }

                if let Value::Complex(own) = &mut value {
                    own.meant = formula.root.writes_i()
                        || formula
                            .reads()
                            .into_iter()
                            .any(|id| self.read(id).is_ok_and(|read| is_meant(&read)));

                    if own.known.is_none() {
                        own.known = exactly_complex(formula, own.value, &|id| self.read(id).ok());
                    }
                }

                value
            }
        };

        match (&line.chosen, value) {
            (Some(_), Value::Complex(_)) => Err(Fault::Refused(
                "A complex number has no unit: leave its unit empty".to_owned(),
            )),
            (Some(chosen), Value::Number(quantity)) => {
                in_chosen(quantity, chosen).map(Value::Number)
            }
            // Numbers alone take the unit chosen, as a number alone does
            (Some(chosen), Value::List(list))
                if !list.tests
                    && list.dims == PLAIN
                    && list.hint.is_none()
                    && chosen.dims != PLAIN =>
            {
                Ok(Value::List(List::of(
                    &list.values,
                    Some(&chosen.clone().into()),
                )))
            }
            // A list in another unit than the one chosen says so, as a number does
            (Some(chosen), Value::List(list))
                if !list.loose && !list.tests && list.dims != chosen.dims && list.dims != PLAIN =>
            {
                Err(Fault::ChosenUnit {
                    result: list.quantity(1.0).unit_words(),
                    chosen: chosen.text(),
                })
            }
            (_, value) => Ok(value),
        }
    }

    // The unit a line is shown in, when it was typed or chosen
    fn unit_beside(&self, id: i64) -> Option<Held> {
        let line = self.line(id)?;

        match (&line.chosen, &line.given) {
            (Some(chosen), _) => Some(chosen.clone().into()),
            (None, Given::Value(quantity)) => quantity.hint.clone(),
            (None, Given::List(list)) => list.hint.clone(),
            _ => None,
        }
    }

    // A line's value as a formula reads it, or the fault it waits for
    fn read(&self, id: i64) -> Result<Value, Fault> {
        if !self.lines.contains_key(&id) {
            return Err(Fault::Deleted(id));
        }

        match self.outcomes.get(&id) {
            Some(Ok(value)) => Ok(value.clone()),
            Some(Err(Fault::Waits(first))) => Err(Fault::Waits(*first)),
            _ => Err(Fault::Waits(id)),
        }
    }

    // The shortest way round a ring from a line back to it: [A, B, A]
    fn cycle(&self, start: i64, members: &IdSet) -> Vec<i64> {
        let mut came_from: IdMap<i64> = IdMap::default();
        let mut queue = VecDeque::from([start]);

        while let Some(id) = queue.pop_front() {
            let reads = self
                .lines
                .get(&id)
                .map(|held| held.1.as_slice())
                .unwrap_or_default();

            for read in reads.iter().filter(|read| members.contains(read)) {
                if *read == start {
                    let mut path = vec![id];
                    let mut at = id;

                    while at != start {
                        at = came_from[&at];
                        path.push(at);
                    }

                    path.reverse();
                    path.push(start);
                    return path;
                }

                if !came_from.contains_key(read) && *read != start {
                    came_from.insert(*read, id);
                    queue.push_back(*read);
                }
            }
        }

        vec![start, start]
    }
}

// A result in the unit chosen for it: a number alone takes it, one whose unit could not be followed is
// written in it, and one of another kind cannot be
fn in_chosen(quantity: Quantity, chosen: &Unit) -> Result<Quantity, Fault> {
    if quantity.loose {
        return Ok(Quantity {
            value: quantity.value,
            dims: chosen.dims,
            hint: Some(chosen.clone().into()),
            loose: false,
            known: None,
        });
    }

    if quantity.dims == chosen.dims || quantity.is_nothing() {
        return Ok(quantity);
    }

    if quantity.is_bare() && chosen.dims != PLAIN {
        return Ok(Quantity::of(quantity.value, &chosen.clone().into()));
    }

    Err(Fault::ChosenUnit {
        result: quantity.unit_words(),
        chosen: chosen.text(),
    })
}

/// rings
///
/// Args:    ids: lines; reads: what a line reads
/// Returns: the lines grouped in rings (Tarjan's strongly connected parts, without recursion), each
///          ring after those it reads: the order to calculate them in
fn rings<'a>(ids: &[i64], reads: impl Fn(i64) -> &'a [i64]) -> Vec<Vec<i64>> {
    let at: IdMap<usize> = ids.iter().enumerate().map(|(i, id)| (*id, i)).collect();
    let edges: Vec<Vec<usize>> = ids
        .iter()
        .map(|id| {
            reads(*id)
                .iter()
                .filter_map(|read| at.get(read).copied())
                .collect()
        })
        .collect();
    let count = ids.len();
    let mut index = vec![usize::MAX; count];
    let mut low = vec![0; count];
    let mut on_stack = vec![false; count];
    let mut stack = Vec::new();
    let mut next = 0;
    let mut found = Vec::new();

    for root in 0..count {
        if index[root] != usize::MAX {
            continue;
        }

        // Each frame: a node and how far its edges were followed
        let mut frames: Vec<(usize, usize)> = vec![(root, 0)];
        index[root] = next;
        low[root] = next;
        next += 1;
        stack.push(root);
        on_stack[root] = true;

        while let Some(&mut (node, ref mut edge)) = frames.last_mut() {
            if let Some(&target) = edges[node].get(*edge) {
                *edge += 1;

                if index[target] == usize::MAX {
                    index[target] = next;
                    low[target] = next;
                    next += 1;
                    stack.push(target);
                    on_stack[target] = true;
                    frames.push((target, 0));
                } else if on_stack[target] {
                    low[node] = low[node].min(index[target]);
                }

                continue;
            }

            frames.pop();

            if let Some(&(parent, _)) = frames.last() {
                low[parent] = low[parent].min(low[node]);
            }

            if low[node] == index[node] {
                let mut ring = Vec::new();

                while let Some(member) = stack.pop() {
                    on_stack[member] = false;
                    ring.push(ids[member]);

                    if member == node {
                        break;
                    }
                }

                ring.sort_unstable();
                found.push(ring);
            }
        }
    }

    found
}
