// The arrangement of a database's blocks (docs/specs/database-diagram.md, item 15): each group's tables,
// then those of no group, in columns, the tables that are tied near each other; then the groups side by
// side, the whole about as wide beside its height as a screen is. Nothing here knows of the page: sizes
// and ties go in, places come out, the same for the same page each time.
//
// Both the order within a set and that of the sets are searched for by annealing: a change is tried at
// random, kept when it shortens the lines or, less and less often, when it does not. The number of tries
// is bounded, so that 200 tables take a fraction of a second.

/// How wide the whole is beside its height: what is left of a screen between the two side panels.
const WIDE: f64 = 1.55;

/// The room between two tables of a column, between two columns, and between two sets.
const GAP: f64 = 48.0;
const CHANNEL: f64 = 72.0;
const APART: f64 = 88.0;

/// A group's margin around its tables, and the room its name takes above its frame.
pub(super) const MARGIN: f64 = 32.0;
pub(super) const TITLE: f64 = 40.0;

/// The frame of a group of nothing yet.
pub(super) const EMPTY: (f64, f64) = (320.0, 200.0);

// The room a relation's line takes in a channel (LANE_GAP, database/lanes.ts), and what is left beside
// the lines for the marks of their ends
const LANE: f64 = 10.0;
const ENDS: f64 = 48.0;

// What a line costs past its length, in units of it: over a column it has to go around, for a crossing,
// and for coming back to its own column
const OVER: f64 = 260.0;
const CROSSED: f64 = 140.0;
const BACK: f64 = 70.0;

// The most tries for a set, and the most ties whose crossings are counted at each of them
const TRIES: usize = 24_000;
const COUNTED: usize = 160;

/// Piece
///
/// Usage:  a block to place: its size, and the set it is of (a group's, or the tables of none).
#[derive(Clone, Copy, Debug)]
pub(super) struct Piece {
    pub width: f64,
    pub height: f64,
    pub set: usize,
}

/// Tie
///
/// Usage:  two pieces to keep near each other, how far down each the line that ties them ends, and how
///         much it counts.
#[derive(Clone, Copy, Debug)]
pub(super) struct Tie {
    pub from: usize,
    pub from_y: f64,
    pub to: usize,
    pub to_y: f64,
    pub weight: f64,
}

/// Arranged
///
/// Usage:  the places found, from the corner of the whole: each piece's corner; each set's box, a group's
///         frame without its name; the whole's size.
#[derive(Debug, Default)]
pub(super) struct Arranged {
    pub pieces: Vec<(f64, f64)>,
    pub sets: Vec<(f64, f64, f64, f64)>,
    pub width: f64,
    pub height: f64,
}

// Numbers that look drawn at random, the same each time
struct Chance(u64);

impl Chance {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }

    fn below(&mut self, count: usize) -> usize {
        (self.next() % count.max(1) as u64) as usize
    }

    fn unit(&mut self) -> f64 {
        (self.next() % 1_000_000) as f64 / 1_000_000.0
    }
}

// A tie seen from a set: from one of its pieces to another of them, or to a point that does not move
#[derive(Clone, Copy)]
enum Other {
    Piece(usize, f64),
    Point(f64, f64),
}

#[derive(Clone, Copy)]
struct Line {
    piece: usize,
    y: f64,
    other: Other,
    weight: f64,
}

// A set's pieces in columns, and where that puts them
#[derive(Clone)]
struct Columns {
    columns: Vec<Vec<usize>>,
    places: Vec<(f64, f64)>,
    column_of: Vec<usize>,
    lefts: Vec<f64>,
    width: f64,
    height: f64,
}

impl Columns {
    // The columns' room, from their widest piece, and each piece's place; `channels` the room after each
    // column, CHANNEL for one it does not say
    fn settle(&mut self, sizes: &[(f64, f64)], channels: &[f64]) {
        let mut x = 0.0;
        self.lefts.clear();
        (self.width, self.height) = (0.0, 0.0);

        for (at, column) in self.columns.iter().enumerate() {
            let (mut y, mut widest) = (0.0, 0.0_f64);
            self.lefts.push(x);

            for &piece in column {
                self.places[piece] = (x, y);
                self.column_of[piece] = at;
                y += sizes[piece].1 + GAP;
                widest = widest.max(sizes[piece].0);
            }

            if !column.is_empty() {
                self.width = x + widest;
                self.height = self.height.max(y - GAP);
                x += widest + channels.get(at).copied().unwrap_or(CHANNEL);
            }
        }
    }
}

// Where a line starts and ends, and what its length costs
struct Drawn {
    a: (f64, f64),
    b: (f64, f64),
    cost: f64,
}

fn drawn(line: &Line, now: &Columns, sizes: &[(f64, f64)]) -> Drawn {
    let (x, top) = now.places[line.piece];
    let (width, y) = (sizes[line.piece].0, top + line.y);
    let (left, right, other_y, over, back) = match line.other {
        Other::Piece(other, down) => {
            let (x, y) = now.places[other];
            let (a, b) = (now.column_of[line.piece], now.column_of[other]);
            let over = a.abs_diff(b).saturating_sub(1) as f64 * OVER;
            (x, x + sizes[other].0, y + down, over, a == b)
        }
        Other::Point(x, y) => (x, x, y, 0.0, false),
    };
    let (ax, bx) = if back {
        (x + width, right)
    } else if x + width <= left {
        (x + width, left)
    } else {
        (x, right)
    };
    let across = if back { BACK } else { (ax - bx).abs() };

    Drawn {
        a: (ax, y),
        b: (bx, other_y),
        cost: line.weight * (across + (y - other_y).abs() + over),
    }
}

fn crosses(one: &Drawn, two: &Drawn) -> bool {
    let side = |a: (f64, f64), b: (f64, f64), c: (f64, f64)| {
        (b.0 - a.0) * (c.1 - a.1) - (b.1 - a.1) * (c.0 - a.0)
    };

    side(one.a, one.b, two.a) * side(one.a, one.b, two.b) < 0.0
        && side(two.a, two.b, one.a) * side(two.a, two.b, one.b) < 0.0
}

// What a set's columns cost: its lines, their crossings, and a column that stands out of the others
fn cost(
    now: &Columns,
    lines: &[Line],
    sizes: &[(f64, f64)],
    fair: f64,
    scratch: &mut Vec<Drawn>,
) -> f64 {
    scratch.clear();
    scratch.extend(lines.iter().map(|line| drawn(line, now, sizes)));
    let mut total: f64 = scratch.iter().map(|line| line.cost).sum();

    if scratch.len() <= COUNTED {
        for (i, one) in scratch.iter().enumerate() {
            total += CROSSED
                * scratch[i + 1..]
                    .iter()
                    .filter(|two| crosses(one, two))
                    .count() as f64;
        }
    }

    total + (now.height - fair).max(0.0) * (4.0 + lines.len() as f64 * 0.4)
}

// The pieces in `count` columns, each next to those it is tied to as far as the search finds
fn in_columns(
    sizes: &[(f64, f64)],
    lines: &[Line],
    count: usize,
    from: Option<&Columns>,
    chance: &mut Chance,
) -> Columns {
    let total: f64 = sizes.iter().map(|(_, height)| height + GAP).sum();
    let tallest = sizes.iter().map(|(_, height)| *height).fold(0.0, f64::max);
    // As high as the columns would be if a table could be cut
    let fair = (total / count as f64 - GAP).max(tallest);
    let mut now = from.cloned().unwrap_or_else(|| {
        let mut columns = vec![Vec::new(); count];
        let mut heights = vec![0.0; count];

        for piece in walked(sizes.len(), lines) {
            // The first column with room for it, else the shortest
            let at = (0..count)
                .find(|at| heights[*at] + sizes[piece].1 <= fair + GAP)
                .unwrap_or_else(|| {
                    (0..count)
                        .min_by(|a, b| heights[*a].total_cmp(&heights[*b]))
                        .unwrap_or(0)
                });
            heights[at] += sizes[piece].1 + GAP;
            columns[at].push(piece);
        }

        Columns {
            columns,
            places: vec![(0.0, 0.0); sizes.len()],
            column_of: vec![0; sizes.len()],
            lefts: Vec::new(),
            width: 0.0,
            height: 0.0,
        }
    });
    now.settle(sizes, &[]);

    if sizes.len() < 2 {
        return now;
    }

    let mut scratch = Vec::with_capacity(lines.len());
    let mut spent = cost(&now, lines, sizes, fair, &mut scratch);
    let (mut best, mut least) = (now.clone(), spent);
    let tries = (sizes.len() * sizes.len() * 60).clamp(600, TRIES);
    // From what a line of a few columns costs, down to nothing; what is given to be bettered is only
    // stirred a little
    let first = if from.is_some() { 60.0 } else { 500.0 };
    let last: f64 = 2.0;

    for step in 0..tries {
        let heat = first * (last / first).powf(step as f64 / tries as f64);
        let a = chance.below(sizes.len());
        let from = now.column_of[a];
        let at = now.columns[from].iter().position(|p| *p == a).unwrap_or(0);
        let swap = chance.below(2) == 0;
        let (to, place) = if swap {
            let b = chance.below(sizes.len());

            if a == b {
                continue;
            }

            let to = now.column_of[b];
            (
                to,
                now.columns[to].iter().position(|p| *p == b).unwrap_or(0),
            )
        } else {
            let to = chance.below(count);
            now.columns[from].remove(at);
            (to, chance.below(now.columns[to].len() + 1))
        };

        if swap {
            let b = now.columns[to][place];
            now.columns[to][place] = a;
            now.columns[from][at] = b;
        } else {
            now.columns[to].insert(place, a);
        }

        now.settle(sizes, &[]);
        let next = cost(&now, lines, sizes, fair, &mut scratch);

        if next <= spent || chance.unit() < ((spent - next) / heat).exp() {
            spent = next;

            if spent < least {
                least = spent;
                best.clone_from(&now);
            }
        } else {
            // Put back as it was
            if swap {
                let b = now.columns[from][at];
                now.columns[from][at] = a;
                now.columns[to][place] = b;
            } else {
                now.columns[to].remove(place);
                now.columns[from].insert(at, a);
            }

            now.settle(sizes, &[]);
        }
    }

    best.columns.retain(|column| !column.is_empty());
    best.settle(sizes, &[]);
    best
}

// The pieces from the most tied one outward, so that the search starts with neighbours together
fn walked(count: usize, lines: &[Line]) -> Vec<usize> {
    let mut near: Vec<Vec<usize>> = vec![Vec::new(); count];

    for line in lines {
        if let Other::Piece(other, _) = line.other {
            near[line.piece].push(other);
            near[other].push(line.piece);
        }
    }

    let mut order: Vec<usize> = (0..count).collect();
    order.sort_by_key(|piece| std::cmp::Reverse(near[*piece].len()));
    let mut seen = vec![false; count];
    let mut out = Vec::with_capacity(count);

    for start in order {
        let mut queue = vec![start];
        let mut at = 0;

        while let Some(&piece) = queue.get(at) {
            at += 1;

            if !std::mem::replace(&mut seen[piece], true) {
                out.push(piece);
                queue.extend(near[piece].iter().copied().filter(|other| !seen[*other]));
            }
        }
    }

    out
}

// The room each channel needs for the lines that go down it, one lane each
fn channels(now: &Columns, lines: &[Line], sizes: &[(f64, f64)]) -> Vec<f64> {
    let mut spans: Vec<Vec<(f64, f64)>> = vec![Vec::new(); now.columns.len()];

    for line in lines {
        let line_drawn = drawn(line, now, sizes);
        let own = now.column_of[line.piece];
        let channel = match line.other {
            Other::Piece(other, _) => own.min(now.column_of[other]),
            Other::Point(x, _) if x > line_drawn.a.0 => own,
            Other::Point(..) if own > 0 => own - 1,
            Other::Point(..) => continue,
        };
        let (a, b) = (line_drawn.a.1, line_drawn.b.1);
        spans[channel].push((a.min(b), a.max(b)));
    }

    spans
        .iter()
        .map(|spans| {
            let most = spans
                .iter()
                .map(|(at, _)| spans.iter().filter(|(a, b)| a <= at && at <= b).count())
                .max()
                .unwrap_or(0);

            (ENDS + most as f64 * LANE).max(CHANNEL).round()
        })
        .collect()
}

// A set as the search of the whole sees it: the shapes it may take, a frame's margins with them
struct Shaped {
    framed: bool,
    pieces: Vec<usize>,
    shapes: Vec<Columns>,
}

impl Shaped {
    fn room(&self, shape: usize) -> (f64, f64) {
        let shape = &self.shapes[shape];
        let (width, height) = if self.pieces.is_empty() {
            EMPTY
        } else {
            (shape.width, shape.height)
        };

        if self.framed {
            (width + MARGIN * 2.0, height + MARGIN * 2.0 + TITLE)
        } else {
            (width, height)
        }
    }

    // Where its pieces begin in its room
    fn inset(&self) -> (f64, f64) {
        if self.framed {
            (MARGIN, MARGIN + TITLE)
        } else {
            (0.0, 0.0)
        }
    }
}

// The sets as they are packed: their order, the shape each has, how wide the whole may be
#[derive(Clone)]
struct Packing {
    order: Vec<usize>,
    shape: Vec<usize>,
    most: f64,
}

// Rooms put one after the other where they fit the highest, then the furthest left: each one's corner
fn packed(packing: &Packing, sets: &[Shaped]) -> (Vec<(f64, f64)>, f64, f64) {
    let mut corners = vec![(0.0, 0.0); sets.len()];
    let mut line: Vec<(f64, f64, f64)> = vec![(0.0, f64::MAX, 0.0)];
    let (mut wide, mut high) = (0.0_f64, 0.0_f64);

    for &at in &packing.order {
        let (width, height) = sets[at].room(packing.shape[at]);
        let (mut x, mut y) = (0.0, f64::MAX);

        for &(left, _, _) in &line {
            if left > 0.0 && left + width > packing.most {
                continue;
            }

            let top = line
                .iter()
                .filter(|(a, b, _)| *a < left + width + APART && *b > left)
                .map(|(_, _, top)| *top)
                .fold(0.0, f64::max);

            if top < y {
                (x, y) = (left, top);
            }
        }

        corners[at] = (x, y);
        (wide, high) = (wide.max(x + width), high.max(y + height));
        let (end, bottom) = (x + width + APART, y + height + APART);
        let mut next = Vec::with_capacity(line.len() + 2);

        for &(a, b, top) in &line {
            if a < x {
                next.push((a, b.min(x), top));
            }

            if b > end {
                next.push((a.max(end), b, top));
            }
        }

        next.retain(|(a, b, _)| a < b);
        next.push((x, end, bottom));
        next.sort_by(|a, b| a.0.total_cmp(&b.0));
        line = next;
    }

    (corners, wide, high)
}

/// arrange
///
/// Args:    pieces; ties: between them; framed: for each set, whether it is a group's
/// Returns: where each goes
pub(super) fn arrange(pieces: &[Piece], ties: &[Tie], framed: &[bool]) -> Arranged {
    let mut chance = Chance(0x9e37_79b9_7f4a_7c15);
    let mut index = vec![0; pieces.len()];
    let mut sets: Vec<Shaped> = framed
        .iter()
        .enumerate()
        .map(|(set, framed)| {
            let own: Vec<usize> = (0..pieces.len())
                .filter(|i| pieces[*i].set == set)
                .collect();

            for (at, piece) in own.iter().enumerate() {
                index[*piece] = at;
            }

            Shaped {
                framed: *framed,
                pieces: own,
                shapes: Vec::new(),
            }
        })
        .collect();
    let sizes: Vec<Vec<(f64, f64)>> = sets
        .iter()
        .map(|set| {
            set.pieces
                .iter()
                .map(|i| (pieces[*i].width, pieces[*i].height))
                .collect()
        })
        .collect();
    let own_lines = |set: usize| -> Vec<Line> {
        ties.iter()
            .filter(|tie| pieces[tie.from].set == set && pieces[tie.to].set == set)
            .filter(|tie| tie.from != tie.to)
            .map(|tie| Line {
                piece: index[tie.from],
                y: tie.from_y,
                other: Other::Piece(index[tie.to], tie.to_y),
                weight: tie.weight,
            })
            .collect()
    };

    for set in 0..sets.len() {
        let lines = own_lines(set);
        let counts = column_counts(&sizes[set], sets.len() == 1);
        sets[set].shapes = counts
            .into_iter()
            .map(|count| in_columns(&sizes[set], &lines, count, None, &mut chance))
            .collect();
    }

    let away: Vec<&Tie> = ties
        .iter()
        .filter(|tie| pieces[tie.from].set != pieces[tie.to].set)
        .collect();
    let packing = pack(&sets, pieces, &index, &away, &mut chance);
    // Only the shape chosen is left of each
    let mut packing = Packing {
        shape: vec![0; sets.len()],
        order: packing.order.clone(),
        most: {
            for (set, shape) in sets.iter_mut().zip(&packing.shape) {
                set.shapes.swap(0, *shape);
                set.shapes.truncate(1);
            }
            packing.most
        },
    };

    // The sets where they are, each one's tables are placed again for what ties them to the others; the
    // channels are then given the room their lines take
    for last in [false, true] {
        let (corners, ..) = packed(&packing, &sets);
        let point = |piece: usize, y: f64, sets: &[Shaped]| {
            let set = pieces[piece].set;
            let (dx, dy) = sets[set].inset();
            let (x, top) = sets[set].shapes[0].places[index[piece]];
            (
                corners[set].0 + dx + x + pieces[piece].width / 2.0,
                corners[set].1 + dy + top + y,
            )
        };

        for set in 0..sets.len() {
            let (dx, dy) = sets[set].inset();
            let origin = (corners[set].0 + dx, corners[set].1 + dy);
            let mut lines = own_lines(set);
            lines.extend(away.iter().filter_map(|tie| {
                let (own, own_y, other, y) = if pieces[tie.from].set == set {
                    (tie.from, tie.from_y, tie.to, tie.to_y)
                } else if pieces[tie.to].set == set {
                    (tie.to, tie.to_y, tie.from, tie.from_y)
                } else {
                    return None;
                };
                let (x, y) = point(other, y, &sets);
                Some(Line {
                    piece: index[own],
                    y: own_y,
                    other: Other::Point(x - origin.0, y - origin.1),
                    weight: tie.weight,
                })
            }));

            let shape = if last || away.is_empty() {
                sets[set].shapes[0].clone()
            } else {
                let count = sets[set].shapes[0].columns.len().max(1);
                in_columns(
                    &sizes[set],
                    &lines,
                    count,
                    Some(&sets[set].shapes[0]),
                    &mut chance,
                )
            };
            sets[set].shapes[0] = shape;

            if last {
                let shape = &mut sets[set].shapes[0];
                let room = channels(shape, &lines, &sizes[set]);
                shape.settle(&sizes[set], &room);
            }
        }
    }

    // The room given to the channels may have pushed a set to the next row: a little more is allowed
    packing.most *= 1.08;
    let (corners, width, height) = packed(&packing, &sets);
    let mut arranged = Arranged {
        pieces: vec![(0.0, 0.0); pieces.len()],
        sets: Vec::with_capacity(sets.len()),
        width,
        height,
    };

    for (set, corner) in sets.iter().zip(&corners) {
        let (dx, dy) = set.inset();
        let (width, height) = set.room(0);
        let title = if set.framed { TITLE } else { 0.0 };
        arranged
            .sets
            .push((corner.0, corner.1 + title, width, height - title));

        for (at, piece) in set.pieces.iter().enumerate() {
            let (x, y) = set.shapes[0].places[at];
            arranged.pieces[*piece] = (corner.0 + dx + x, corner.1 + dy + y);
        }
    }

    arranged
}

// How many columns a set may be in: about a screen's proportions; one more or one less, for the whole to
// choose what fits beside the others
fn column_counts(sizes: &[(f64, f64)], alone: bool) -> Vec<usize> {
    if sizes.is_empty() {
        return vec![1];
    }

    let count = sizes.len() as f64;
    let width = sizes.iter().map(|(width, _)| width).sum::<f64>() / count + CHANNEL;
    let height = sizes.iter().map(|(_, height)| height + GAP).sum::<f64>();
    let fair = (WIDE * height / width).sqrt();
    let near = [
        fair.floor(),
        fair.ceil(),
        fair.floor() - 1.0,
        fair.ceil() + 1.0,
    ];
    let mut counts: Vec<usize> = near
        .iter()
        .take(if alone { 1 } else { 4 })
        .map(|count| count.max(1.0) as usize)
        .map(|count| count.min(sizes.len()))
        .collect();

    if alone {
        counts = vec![(fair.round().max(1.0) as usize).min(sizes.len())];
    }

    counts.sort_unstable();
    counts.dedup();
    counts
}

// The sets' order and shapes: a whole of a screen's proportions, those tied near each other
fn pack(
    sets: &[Shaped],
    pieces: &[Piece],
    index: &[usize],
    away: &[&Tie],
    chance: &mut Chance,
) -> Packing {
    let area: f64 = sets
        .iter()
        .map(|set| set.room(0))
        .map(|(width, height)| (width + APART) * (height + APART))
        .sum();
    let fair = (area * WIDE).sqrt();
    let mut now = Packing {
        order: (0..sets.len()).collect(),
        shape: vec![0; sets.len()],
        most: fair,
    };

    if sets.len() < 2 {
        return now;
    }

    let price = |packing: &Packing| {
        let (corners, width, height) = packed(packing, sets);
        let point = |piece: usize, y: f64| {
            let set = pieces[piece].set;
            let (x, top) = sets[set].shapes[packing.shape[set]].places[index[piece]];
            (corners[set].0 + x, corners[set].1 + top + y)
        };
        let lines: f64 = away
            .iter()
            .map(|tie| {
                let (a, b) = (point(tie.from, tie.from_y), point(tie.to, tie.to_y));
                tie.weight * ((a.0 - b.0).abs() + (a.1 - b.1).abs())
            })
            .sum();
        // What does not fit a screen makes all of it smaller to read
        (width / WIDE).max(height) * (6.0 + away.len() as f64 * 1.2) + lines
    };
    let mut spent = price(&now);
    let (mut best, mut least) = (now.clone(), spent);
    let tries = (sets.len() * 700).min(16_000);

    for step in 0..tries {
        let heat = fair * 1.5 * 0.004_f64.powf(step as f64 / tries as f64);
        let mut next = now.clone();

        match chance.below(4) {
            0 | 1 => {
                let (a, b) = (chance.below(sets.len()), chance.below(sets.len()));
                next.order.swap(a, b);
            }
            2 => {
                let set = chance.below(sets.len());
                next.shape[set] = chance.below(sets[set].shapes.len());
            }
            _ => next.most = fair * (0.85 + chance.unit() * 0.6),
        }

        let price = price(&next);

        if price <= spent || chance.unit() < ((spent - price) / heat).exp() {
            (now, spent) = (next, price);

            if spent < least {
                least = spent;
                best = now.clone();
            }
        }
    }

    best
}
