// The lines of a project calculated together (docs/specs/formulas.md, items 40 to 42 and "Calculating"):
// a graph of who reads whom, kept between changes. A change calculates the lines after it in order, and
// stops where a result comes out the same. The lines that read one another in a ring are each told the
// ring; a line that reads a fault says which first fault it waits for; one that reads a line deleted
// says so, and is calculated again if the line comes back.

use std::collections::{BTreeSet, HashMap, HashSet, VecDeque};
use std::sync::Arc;

use crate::eval::evaluate;
use crate::fault::Fault;
use crate::parse::Formula;
use crate::unit::Unit;
use crate::value::{Quantity, Shown, Value};

/// The steps one line may spend.
pub const LINE_STEPS: u64 = 2_000_000;
/// The steps a whole change may spend.
pub const CHANGE_STEPS: u64 = 20_000_000;

/// What a line is given.
#[derive(Debug, Clone, PartialEq)]
pub enum Given {
    Value(Quantity),
    /// A formula, settled, its lines by their ids.
    Formula(Formula),
    /// What was typed and could not be read.
    Fault(Fault),
}

/// Line
///
/// Usage:  a line as the sheet calculates it: its id, what it is given, and the unit chosen for its
///         result, if any.
#[derive(Debug, Clone, PartialEq)]
pub struct Line {
    pub id: i64,
    pub given: Given,
    pub chosen: Option<Unit>,
}

impl Line {
    /// A line given a value.
    pub fn value(id: i64, quantity: Quantity) -> Line {
        Line {
            id,
            given: Given::Value(quantity),
            chosen: None,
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
    lines: HashMap<i64, Arc<(Line, Vec<i64>)>>,
    /// Who reads each line, a line deleted included, so that it is read again if it comes back.
    readers: HashMap<i64, Arc<BTreeSet<i64>>>,
    outcomes: HashMap<i64, Outcome>,
    dirty: BTreeSet<i64>,
    /// The lines that ran out of steps because the change had spent them, to try again.
    starved: BTreeSet<i64>,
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
        let mut seen = HashSet::new();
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

    /// A line as it was set.
    pub fn line(&self, id: i64) -> Option<&Line> {
        self.lines.get(&id).map(|held| &held.0)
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

    /// calculate
    ///
    /// Returns: the lines whose outcome changed, in the order they were calculated
    /// Purpose: brings every outcome up to date after `set` and `remove`
    pub fn calculate(&mut self) -> Vec<i64> {
        let affected = self.affected();
        let order = rings(&affected, |id| {
            self.lines
                .get(&id)
                .map(|held| held.1.clone())
                .unwrap_or_default()
        });
        let mut changed: HashSet<i64> = HashSet::new();
        let mut changes = Vec::new();
        let mut left = CHANGE_STEPS;

        for ring in order {
            let looped = ring.len() > 1
                || self
                    .lines
                    .get(&ring[0])
                    .is_some_and(|held| held.1.contains(&ring[0]));
            let mut found: Vec<(i64, Outcome)> = Vec::new();

            if looped {
                let members: HashSet<i64> = ring.iter().copied().collect();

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

    // The lines dirty and all that read them, near or far
    fn affected(&self) -> Vec<i64> {
        let mut seen = HashSet::new();
        let mut affected = Vec::new();
        let mut stack: Vec<i64> = self.dirty.iter().copied().collect();

        // A line the change left without steps tries again
        stack.extend(self.starved.iter().copied());

        while let Some(id) = stack.pop() {
            if !seen.insert(id) || !self.lines.contains_key(&id) {
                continue;
            }

            affected.push(id);

            if let Some(readers) = self.readers.get(&id) {
                stack.extend(readers.iter().copied());
            }
        }

        affected.sort_unstable();
        affected
    }

    fn evaluate(&self, line: &Line, steps: &mut u64) -> Outcome {
        let value = match &line.given {
            Given::Value(quantity) => Value::Number(quantity.clone()),
            Given::Fault(fault) => return Err(fault.clone()),
            Given::Formula(formula) => evaluate(formula, &|id| self.read(id), steps)?,
        };

        if let (Value::Number(quantity), Some(chosen)) = (&value, &line.chosen)
            && quantity.dims != chosen.dims
            && !quantity.is_nothing()
        {
            return Err(Fault::ChosenUnit {
                result: quantity.unit_words(),
                chosen: chosen.text(),
            });
        }

        Ok(value)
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
    fn cycle(&self, start: i64, members: &HashSet<i64>) -> Vec<i64> {
        let mut came_from: HashMap<i64, i64> = HashMap::new();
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

/// rings
///
/// Args:    ids: lines; reads: what a line reads
/// Returns: the lines grouped in rings (Tarjan's strongly connected parts, without recursion), each
///          ring after those it reads: the order to calculate them in
fn rings(ids: &[i64], reads: impl Fn(i64) -> Vec<i64>) -> Vec<Vec<i64>> {
    let at: HashMap<i64, usize> = ids.iter().enumerate().map(|(i, id)| (*id, i)).collect();
    let edges: Vec<Vec<usize>> = ids
        .iter()
        .map(|id| {
            reads(*id)
                .into_iter()
                .filter_map(|read| at.get(&read).copied())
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
