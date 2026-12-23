//! A seven contains two fives. First use three-layer turns for the five
//! with the inner wings, then two-layer turns for the other. These only
//! turn the faces of the first five, keeping its edges and centres together.
//! The 48 oblique centres belong to neither five.
use super::{fast, name, number, problems, tidy, Effort, Solver, Stage, FACES, SOLVED};
use crate::cube::big::Big;
use std::collections::HashSet;

const INNER: [usize; 5] = [0, 2, 3, 4, 6];
const OUTER: [usize; 5] = [0, 1, 3, 5, 6];
// One pass per five. Carry a few endings of the second reduction on to
// the obliques, which can be much cheaper to solve after one than another.
const QUICK: Effort = Effort { keep: [80, 1000, 2000, 500, 5], nodes: [1, 4, 5, 5, 5], deep: [8, 7, 8, 9] };

fn five(state: &str, layers: [usize; 5]) -> Solver {
    let cut: String =
        (0..150).map(|i| state.as_bytes()[49 * (i / 25) + 7 * layers[i / 5 % 5] + layers[i % 5]] as char).collect();
    Solver::new(&cut, &[QUICK]).unwrap()
}

// Keep the five's first 36 codes. Then three layers, second alone, third alone.
fn notation(t: u8) -> String {
    match t / 18 {
        0 | 1 => name(t),
        2 => format!("3{}", name(t - 18)),
        3 => format!("2{}", name(t % 18)),
        _ => format!("3{}", name(t % 18)),
    }
}

fn apply(big: &Big, state: &str, path: &[u8]) -> String {
    big.apply(state, &path.iter().map(|&t| notation(t)).collect::<Vec<_>>().join(" ")).unwrap()
}

pub struct Seven {
    big: Big,
    state: String,
    five: Solver,
    first: Option<Vec<u8>>,
    obliques: Option<Obliques>,
    tried: usize,
    best: Option<Vec<Vec<u8>>>,
}

impl Seven {
    pub fn new(state: &str) -> Option<Self> {
        if state.len() != 294 || !state.bytes().all(|c| FACES.contains(&c)) || !problems(state).is_empty() {
            return None;
        }
        Some(Self {
            big: Big::new(7),
            state: state.into(),
            five: five(state, INNER),
            first: None,
            obliques: None,
            tried: 0,
            best: None,
        })
    }

    pub fn progress(&self) -> f64 {
        let half = self.first.is_some() as usize;
        0.45 * (half as f64 + self.five.step.min(6) as f64 / 6.0) + 0.1 * self.tried as f64 / QUICK.keep[4] as f64
    }

    pub fn route(&self) -> Option<Vec<Stage>> {
        let parts = self.best.as_ref()?;
        Some(
            parts
                .iter()
                .enumerate()
                .filter_map(|(i, part)| {
                    let end = i + 1 == parts.len();
                    (end || !part.is_empty()).then(|| Stage {
                        kind: if end { "finish" } else { "reduce" },
                        moves: part.iter().map(|&t| notation(t)).collect(),
                    })
                })
                .collect(),
        )
    }

    /// One phase of a five or one complete ending. False when done.
    pub fn advance(&mut self) -> bool {
        if self.first.is_none() && self.five.step == 0 {
            let solved = self.big.solved();
            if self.state == solved {
                self.best = Some(vec![vec![]]);
                return false;
            }
            if let Some(t) = (0..90).find(|&t| apply(&self.big, &self.state, &[t]) == solved) {
                self.best = Some(if t < 18 { vec![vec![t]] } else { vec![vec![t], vec![]] });
                return false;
            }
        }
        // Stop before the five's 3x3 search. On a short scramble its shortcut
        // may already have found a solution, including an outer-turn suffix.
        if self.five.step < 6 {
            let more = self.five.advance();
            if more && self.five.step < 6 {
                return true;
            }
        }
        let route =
            if let Some(short) = &self.five.best { short[0].clone() } else { self.five.now[self.tried].route.clone() };
        if self.first.is_none() {
            // Widen Rw to 3Rw, and likewise on every face.
            let first: Vec<_> = route.iter().map(|&t| if t >= 18 { t + 18 } else { t }).collect();
            let state = apply(&self.big, &self.state, &first);
            self.first = Some(first);
            self.five = five(&state, OUTER);
            self.state = state;
            return true;
        }
        let state = apply(&self.big, &self.state, &route);
        let obliques = self.obliques.get_or_insert_with(|| Obliques::new(&self.big));
        let centers = obliques.solve(&state);
        // Centre commutators leave the outline unchanged.
        let outline: String = self.big.skeleton().iter().map(|&i| state.as_bytes()[i] as char).collect();
        if let Some(end) = fast(&outline, SOLVED, 22) {
            let finish = end.split_whitespace().map(|m| number(m).unwrap()).collect();
            let mut parts = vec![self.first.clone().unwrap(), route, centers, finish];
            tidy(&mut parts);
            let length = |v: &Vec<Vec<u8>>| v.iter().map(Vec::len).sum::<usize>();
            if self.best.as_ref().is_none_or(|best| length(&parts) < length(best)) {
                self.best = Some(parts);
            }
        }
        self.tried += 1;
        self.tried < self.five.now.len()
    }
}

fn undo(t: u8) -> u8 {
    t / 3 * 3 + 2 - t % 3
}

// Each cycle sends a -> b -> c -> a. A repeated index is a no-op.
type Cycles = [[usize; 3]; 2];

struct Obliques {
    slots: [usize; 48],
    moves: Vec<(Cycles, Vec<u8>)>,
}

impl Obliques {
    fn new(big: &Big) -> Self {
        let slots: [usize; 48] = (0..294)
            .filter(|&i| {
                let (_, r, c) = big.place(i);
                matches!((r.abs_diff(3), c.abs_diff(3)), (1, 2) | (2, 1))
            })
            .collect::<Vec<_>>()
            .try_into()
            .unwrap();
        let turns: Vec<_> = (0usize..90)
            .map(|t| {
                slots.map(|mut i| {
                    for _ in 0..=t % 3 {
                        i = big.image(t % 18 / 3, (t / 18).saturating_sub(2), i);
                    }
                    slots.iter().position(|&j| j == i).unwrap()
                })
            })
            .collect();
        let mut moves = vec![];
        let mut seen = HashSet::new();
        // A cycle has three equivalent spellings. Start with the lowest
        // numbered sticker so the breadth-first traversal keeps only one.
        let mut fresh = |mut cycles: Cycles| {
            for c in &mut cycles {
                let start = c.iter().enumerate().min_by_key(|&(_, i)| i).unwrap().0;
                c.rotate_left(start);
            }
            cycles.sort();
            seen.insert(cycles).then_some(cycles)
        };
        // Perpendicular inner slices meet at two opposite centres. Their
        // commutator cycles three stickers at each intersection. Turning one
        // face between parallel slices instead leaves just one intersection.
        for a in 54..72 {
            for b in 72..90 {
                let mut cycle = |path: Vec<u8>| {
                    let to = |i| path.iter().fold(i, |j, &t| turns[t as usize][j]);
                    let mut cycles = [[0; 3]; 2];
                    let mut count = 0;
                    for i in 0..48 {
                        let j = to(i);
                        if i < j && i < to(j) {
                            cycles[count] = [i, j, to(j)];
                            count += 1;
                        }
                    }
                    if let Some(cycles) = fresh(cycles) {
                        moves.push((cycles, path));
                    }
                };
                if a / 3 % 3 != b / 3 % 3 {
                    cycle(vec![a, b, undo(a), undo(b)]);
                    cycle(vec![b, a, undo(b), undo(a)]);
                } else {
                    for f in (0..18).filter(|&f| f / 3 % 3 != a / 3 % 3 && f % 3 != 1) {
                        cycle(vec![a, f, b, undo(f), undo(a), f, undo(b), undo(f)]);
                    }
                }
            }
        }
        // Conjugate by setup turns. One setup suffices for a useful choice
        // of doubles. For singles continue until all 2 * 24*23*22/3 cycles
        // are covered, including cycles with two slots on the same face.
        let mut i = 0;
        while i < moves.len() {
            let (cycles, path) = moves[i].clone();
            i += 1;
            if cycles[0] != [0; 3] && path.len() > 4 {
                continue;
            }
            for t in (0..18).chain(54..90) {
                let moved = cycles.map(|c| if c == [0; 3] { c } else { c.map(|j| turns[t as usize][j]) });
                if let Some(moved) = fresh(moved) {
                    moves.push((moved, [&[undo(t)][..], &path, &[t]].concat()));
                }
            }
        }
        Self { slots, moves }
    }

    fn solve(&self, state: &str) -> Vec<u8> {
        let tiles = self.slots.map(|i| state.as_bytes()[i]);
        let goal = self.slots.map(|i| FACES[i / 49]);
        let wrong = tiles.iter().zip(goal).filter(|(a, b)| **a != *b).count();
        let mut beam = vec![(0, wrong, tiles, Vec::new())];
        // A strictly improving single always exists. Send a misplaced tile
        // home, displacing another wrong tile to a third wrong slot. For a
        // final swap use an identical tile as the third, absorbing parity.
        // Keep a few alternatives, charging three turns per remaining error.
        const KEEP: usize = 8;
        loop {
            let mut next = Vec::new();
            let mut limit = usize::MAX;
            for (_, wrong, tiles, path) in beam {
                if wrong == 0 {
                    return path;
                }
                for (cycles, turns) in &self.moves {
                    let mut gain = 0;
                    for &[a, b, c] in cycles {
                        let delta = |i: usize, j: usize| (tiles[i] == goal[j]) as i32 - (tiles[j] == goal[j]) as i32;
                        gain += delta(a, b) + delta(b, c) + delta(c, a);
                    }
                    if gain <= 0 {
                        continue;
                    }
                    let left = wrong - gain as usize;
                    let cost = path.len() + turns.len() + left * 3;
                    if cost >= limit {
                        continue;
                    }
                    let mut after = tiles;
                    for &[a, b, c] in cycles {
                        (after[a], after[b], after[c]) = (tiles[c], tiles[a], tiles[b]);
                    }
                    if next.iter().any(|&(_, _, t, _)| t == after) {
                        continue;
                    }
                    let mut route = path.clone();
                    route.extend(turns);
                    next.push((cost, left, after, route));
                    next.sort_by_key(|x| x.0);
                    next.truncate(KEEP);
                    if next.len() == KEEP {
                        limit = next[KEEP - 1].0;
                    }
                }
            }
            beam = next;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn commutators_move_only_the_claimed_obliques() {
        let big = Big::new(7);
        let table = Obliques::new(&big);
        let mut singles = HashSet::new();
        for &(cycles, ref path) in &table.moves {
            if cycles[0] == [0; 3] {
                singles.insert(cycles[1]);
            }
            // Track distinct labels, including stickers outside the two orbits.
            let mut expected: [usize; 294] = std::array::from_fn(|i| i);
            for [a, b, c] in cycles.map(|cycle| cycle.map(|i| table.slots[i])) {
                expected[a] = b;
                expected[b] = c;
                expected[c] = a;
            }
            for (i, to) in expected.into_iter().enumerate() {
                let mut j = i;
                for &t in path {
                    let depth = (t as usize / 18).saturating_sub(2);
                    for _ in 0..=t % 3 {
                        j = big.image(t as usize % 18 / 3, depth, j);
                    }
                }
                assert_eq!(j, to, "{path:?} at {i}");
            }
        }
        assert_eq!(singles.len(), 2 * 24 * 23 * 22 / 3);
    }

    #[test]
    fn every_one_turn() {
        let big = Big::new(7);
        for t in 0..90 {
            let state = apply(&big, &big.solved(), &[t]);
            let mut search = Seven::new(&state).unwrap();
            assert!(!search.advance());
            let route = search.route().unwrap();
            let moves: Vec<_> = route.iter().flat_map(|s| &s.moves).collect();
            assert_eq!(moves, [&notation(undo(t))]);
        }
    }
}
