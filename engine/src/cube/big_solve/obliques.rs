//! The 48 oblique centres of a seven, which are in neither of its two fives.
//!
//! Turns of the outer five never part one of its side centres from the two
//! obliques next to it. Once every oblique is beside its own colour, solving
//! the outer five brings all of them home. And the inner five doesn't notice
//! turns of the outer five's slices, so these may go anywhere into a route
//! that solves the inner five. A single one can bring many obliques to the
//! right places, as the turns after it carry them on. It is even free where it
//! joins a turn that is there: R and 2R are one turn, Rw.
use super::layers::{axis, ending, extend, face, fewest, SECOND, THIRD, TURNS};
use super::undo;
use crate::cube::big::Big;
use std::collections::HashSet;

/// The colours of the obliques, then of the 24 side centres between them.
type Slots = [u8; 72];
const OBLIQUES: usize = 48;

/// How many routes of each length to carry on, how many changes to try for
/// each number of turns they add, and how many results to return.
const WIDTH: usize = 50;
const CHANGES: usize = 50;
const RESULTS: usize = 100;

/// Turns that change nothing but where `N` obliques are.
struct Trade<const N: usize> {
    turns: Vec<u8>,
    /// The last few turns matter to the outer five only.
    loose: usize,
    /// From where to where.
    moved: [[u8; 2]; N],
}

#[derive(Clone)]
pub struct Route {
    pub turns: Vec<u8>,
    /// Obliques that are not beside their colour.
    wrong: usize,
}

pub struct Obliques {
    start: Slots,
    /// Where each turn takes each slot.
    turns: Vec<Slots>,
    /// The side centre next to each oblique.
    beside: [u8; OBLIQUES],
    /// Two crossing slices.
    crossings: Vec<Trade<6>>,
    /// Two parallel slices with a turn of a side in between.
    bars: Vec<Trade<3>>,
    /// How many turns the layers of a side need, by their quarter turns.
    count: [usize; 64],
}

/// Turns to put into a route at a gap.
#[derive(Clone, Copy)]
struct Change {
    wrong: usize,
    route: usize,
    gap: usize,
    /// A number in a list of turns that go first.
    setup: usize,
    what: What,
}
#[derive(Clone, Copy)]
enum What {
    Turn(u8),
    Crossing(usize),
    Bar(usize),
}

/// First `a`, then `b`, then take back `a` and `b`.
fn trade<const N: usize>(turns: &[Slots], a: &[u8], b: &[u8], loose: usize) -> Trade<N> {
    let path = [a, b, &back(a), &back(b)].concat();
    let to = |i| path.iter().fold(i, |i, &t| turns[t as usize][i as usize]);
    let moved: Vec<_> = (0..72).map(|i| [i, to(i)]).filter(|[i, j]| i != j).collect();
    Trade { turns: path, loose, moved: moved.try_into().unwrap() }
}

fn back(turns: &[u8]) -> Vec<u8> {
    turns.iter().rev().map(|&t| undo(t)).collect()
}

/// Tell `found` about each trade that gets more obliques right, and how many.
/// `pairs` are the obliques, each with the side centre it will be beside.
fn gains<const N: usize>(trades: &[Trade<N>], now: &Slots, pairs: &[[u8; 2]; OBLIQUES], mut found: impl FnMut(usize, usize)) {
    // With room for any index there is no need to check them.
    let (mut slots, mut want, mut right) = ([0; 256], [0; 256], [0; 256]);
    slots[..now.len()].copy_from_slice(now);
    for &[i, j] in pairs {
        want[i as usize] = slots[j as usize];
        right[i as usize] = (slots[i as usize] == slots[j as usize]) as i32;
    }
    for (k, trade) in trades.iter().enumerate() {
        let gain = |&[i, j]: &[u8; 2]| (slots[i as usize] == want[j as usize]) as i32 - right[j as usize];
        let gain: i32 = trade.moved.iter().map(gain).sum();
        if gain > 0 {
            found(k, gain as usize);
        }
    }
}

/// One more turn before a trade: any that the inner five doesn't mind.
fn longer(setups: &[Vec<u8>]) -> Vec<Vec<u8>> {
    let more = setups.iter().flat_map(|s| (0..18).chain(SECOND).map(move |t| [&s[..], &[t]].concat()));
    setups.iter().cloned().chain(more).collect()
}

impl Obliques {
    pub fn new(big: &Big, state: &str) -> Self {
        let kind = |kind| {
            (0..big.len()).filter(move |&i| {
                let (_, r, c) = big.place(i);
                let (r, c) = (r.abs_diff(3), c.abs_diff(3));
                (r.min(c), r.max(c)) == kind
            })
        };
        let slots: Vec<usize> = kind((1, 2)).chain(kind((0, 2))).collect();
        let number = |i: usize| slots.iter().position(|&j| j == i).unwrap() as u8;
        let turns: Vec<Slots> = (0..TURNS as usize)
            .map(|t| {
                let layers = [0..1, 0..2, 0..3, 1..2, 2..3][t / 18].clone();
                let turn = |i| (0..=t % 3).flat_map(|_| layers.clone()).fold(i, |i, layer| big.image(t % 18 / 3, layer, i));
                std::array::from_fn(|k| number(turn(slots[k])))
            })
            .collect();
        let beside = std::array::from_fn(|k| {
            let (f, r, c) = big.place(slots[k]);
            number(if r.abs_diff(3) == 1 { big.at(f, 3, c) } else { big.at(f, r, 3) })
        });
        let mut crossings = vec![];
        let mut bars = vec![];
        for a in THIRD {
            for b in SECOND.filter(|&b| axis(b) != axis(a)) {
                crossings.push(trade(&turns, &[a], &[b], 1));
                crossings.push(trade(&turns, &[b], &[a], 0));
            }
            for f in (0..18).filter(|&f| axis(f) != axis(a) && f % 3 != 1) {
                for b in SECOND.filter(|&b| axis(b) == axis(a)) {
                    bars.push(trade(&turns, &[a], &[f, b, undo(f)], 3));
                }
            }
        }
        let start = std::array::from_fn(|k| state.as_bytes()[slots[k]]);
        let count = std::array::from_fn(|q| fewest(0, [q / 16, q / 4 % 4, q % 4].map(|q| q as u8)).len());
        Obliques { start, turns, beside, crossings, bars, count }
    }

    fn turn(&self, slots: &Slots, turn: u8) -> Slots {
        let mut next = *slots;
        for (&colour, &to) in slots.iter().zip(&self.turns[turn as usize]) {
            next[to as usize] = colour;
        }
        next
    }

    fn follow(&self, slots: Slots, turns: &[u8]) -> Slots {
        turns.iter().fold(slots, |slots, &t| self.turn(&slots, t))
    }

    fn route(&self, turns: Vec<u8>) -> (Route, Slots) {
        let slots = self.follow(self.start, &turns);
        let wrong = (0..OBLIQUES).filter(|&i| slots[i] != slots[self.beside[i] as usize]).count();
        (Route { turns, wrong }, slots)
    }

    /// Put turns into the routes until every oblique is beside its own colour.
    /// If the outer five is `done`, keep it that way. Shortest results first.
    pub fn pair(&self, routes: Vec<Vec<u8>>, done: bool) -> Vec<Vec<u8>> {
        let mut lengths: Vec<Vec<Route>> = vec![];
        let add = |lengths: &mut Vec<Vec<Route>>, at: usize, route: Route| {
            lengths.resize(lengths.len().max(at + 1), vec![]);
            lengths[at].push(route);
        };
        for turns in routes {
            add(&mut lengths, turns.len(), self.route(turns).0);
        }
        let mut seen = HashSet::new();
        let mut results: Vec<Vec<u8>> = vec![];
        let mut setups = longer(&[vec![]]);
        let mut length = lengths.iter().position(|l| !l.is_empty()).unwrap_or(0);
        let mut last = usize::MAX;
        // Long before this there are results, unless a trade needs more setup.
        let mut patience = length + 60;
        while length < lengths.len() && length <= last {
            let mut now = std::mem::take(&mut lengths[length]);
            now.sort_by_key(|r| r.wrong);
            now.truncate(WIDTH);
            let right = now.partition_point(|r| r.wrong == 0);
            results.extend(now.drain(..right).map(|r| r.turns));
            if right > 0 {
                last = last.min(length + 1);
            }
            for c in self.changes(&now, &setups, done) {
                let (route, slots) = self.route(self.changed(&now[c.route].turns, &c, &setups[c.setup], done));
                if seen.insert((route.turns.len(), slots)) {
                    add(&mut lengths, route.turns.len().max(length), route);
                }
            }
            // Free changes lead to more routes of this length.
            if !lengths[length].is_empty() {
                continue;
            }
            length += 1;
            if results.is_empty() && !now.is_empty() && (length == lengths.len() || length == patience) {
                setups = longer(&setups);
                patience += 30;
                add(&mut lengths, length, now.swap_remove(0));
            }
        }
        results.sort_by_key(Vec::len);
        results.truncate(RESULTS);
        results
    }

    fn changed(&self, turns: &[u8], c: &Change, setup: &[u8], done: bool) -> Vec<u8> {
        let (what, loose) = match c.what {
            What::Turn(t) => (&vec![t], 0),
            What::Crossing(k) => (&self.crossings[k].turns, self.crossings[k].loose),
            What::Bar(k) => (&self.bars[k].turns, self.bars[k].loose),
        };
        let mut route = turns[..c.gap].to_vec();
        extend(&mut route, setup);
        if done {
            extend(&mut route, what);
            extend(&mut route, &back(setup));
        } else {
            let loose = if c.gap == turns.len() { loose } else { 0 };
            extend(&mut route, &what[..what.len() - loose]);
        }
        extend(&mut route, &turns[c.gap..]);
        route
    }

    /// The changes that help most, for each number of turns they add.
    fn changes(&self, routes: &[Route], setups: &[Vec<u8>], done: bool) -> Vec<Change> {
        const COSTS: usize = 12;
        // One more than the turns added, as a change can also save one.
        let mut lists: [Vec<Change>; COSTS] = std::array::from_fn(|_| vec![]);
        let mut offer = |cost: usize, change: Change| {
            let list = &mut lists[cost.min(COSTS - 1)];
            list.push(change);
            if list.len() > 4 * CHANGES {
                list.select_nth_unstable_by_key(CHANGES, |c| c.wrong);
                list.truncate(CHANGES);
            }
        };
        for (n, route) in routes.iter().enumerate() {
            let end = route.turns.len();
            let mut before = vec![self.start];
            for &t in &route.turns {
                before.push(self.turn(&before[before.len() - 1], t));
            }
            // What is in these slots at the gap ends up in slots 0, 1, 2...
            let mut source: Slots = std::array::from_fn(|i| i as u8);
            for gap in (0..=end).rev() {
                let next = route.turns.get(gap);
                if let Some(&t) = next {
                    let back = &self.turns[undo(t) as usize];
                    source = source.map(|i| back[i as usize]);
                }
                let slots = &before[gap];
                // Each oblique and the side centre it will be beside.
                let pairs: [[u8; 2]; OBLIQUES] = std::array::from_fn(|i| [source[i], source[self.beside[i] as usize]]);
                let change = |wrong, setup, what| Change { wrong, route: n, gap, setup, what };
                // After a parallel turn it would be the same.
                for t in SECOND.filter(|&t| !done && next.is_none_or(|&u| axis(u) != axis(t))) {
                    let from = &self.turns[undo(t) as usize];
                    let colour = |i: u8| slots[from[i as usize] as usize];
                    let wrong = pairs.iter().filter(|&&[i, j]| colour(i) != colour(j)).count();
                    let [a, b, c] = ending(&route.turns[..gap], face(t)).map(usize::from);
                    let count = |b: usize| self.count[a * 16 + b % 4 * 4 + c];
                    let (old, new) = (count(b), count(b + t as usize % 3 + 1));
                    if wrong < route.wrong || wrong == route.wrong && new > old {
                        offer(1 + new - old, change(wrong, 0, What::Turn(t)));
                    }
                }
                if gap < end {
                    gains(&self.crossings, slots, &pairs, |k, gain| offer(1 + 4, change(route.wrong - gain, 0, What::Crossing(k))));
                    continue;
                }
                for (s, setup) in setups.iter().enumerate() {
                    let slots = self.follow(*slots, setup);
                    let cost = |turns: usize, loose| if done { turns + 2 * setup.len() } else { turns - loose + setup.len() };
                    gains(&self.crossings, &slots, &pairs, |k, gain| {
                        offer(1 + cost(4, self.crossings[k].loose), change(route.wrong - gain, s, What::Crossing(k)))
                    });
                    gains(&self.bars, &slots, &pairs, |k, gain| {
                        offer(1 + cost(8, self.bars[k].loose), change(route.wrong - gain, s, What::Bar(k)))
                    });
                }
            }
        }
        for list in &mut lists {
            list.sort_by_key(|c| c.wrong);
            list.truncate(CHANGES);
        }
        lists.concat()
    }
}

#[cfg(test)]
mod tests {
    use super::super::layers::notation;
    use super::*;

    fn mixed(mut s: u32, list: &mut [u8]) {
        for i in (1..list.len()).rev() {
            s = s.wrapping_mul(48271) % 0x7fff_ffff;
            list.swap(i, s as usize % (i + 1));
        }
    }

    /// Any arrangement can be paired, with nothing or all else to look after.
    #[test]
    fn pairs_any_obliques() {
        let big = Big::new(7);
        let solved = big.solved();
        let after = |state: &str, route: &[u8]| {
            let moves: Vec<String> = route.iter().map(|&t| notation(t)).collect();
            big.apply(state, &moves.join(" ")).unwrap()
        };
        let orbits = big.orbits();
        let oblique = |i: usize| {
            let (_, r, c) = big.place(i);
            matches!((r.abs_diff(3), c.abs_diff(3)), (1, 2) | (2, 1))
        };
        for seed in 1..4 {
            let mut state = solved.clone().into_bytes();
            for orbit in orbits.iter().filter(|o| oblique(o[0])) {
                let mut colours: Vec<u8> = orbit.iter().map(|&i| state[i]).collect();
                // First only two, then all of them.
                if seed == 1 {
                    colours.swap(0, 23);
                } else {
                    mixed(seed, &mut colours);
                }
                orbit.iter().zip(colours).for_each(|(&i, c)| state[i] = c);
            }
            let state = String::from_utf8(state).unwrap();
            let obliques = Obliques::new(&big, &state);
            for done in [false, true] {
                let routes = obliques.pair(vec![vec![]], done);
                for route in &routes {
                    assert_eq!(obliques.route(route.clone()).0.wrong, 0);
                    let end = after(&state, route);
                    if done {
                        assert_eq!(end, solved);
                    }
                    // The inner five still is like a 3x3.
                    let same = |f, a: (usize, usize), b: (usize, usize)| end.as_bytes()[big.at(f, a.0, a.1)] == end.as_bytes()[big.at(f, b.0, b.1)];
                    for (f, k) in (0..6).flat_map(|f| [2, 4].map(|k| (f, k))) {
                        assert!([(2, k), (4, k), (3, k), (k, 3)].iter().all(|&at| same(f, at, (3, 3))));
                        assert!([0, 6].iter().all(|&e| same(f, (e, k), (e, 3)) && same(f, (k, e), (3, e))));
                    }
                }
                let most = if seed == 1 { 20 } else if done { 75 } else { 50 };
                assert!(routes[0].len() < most, "{} turns", routes[0].len());
            }
        }
    }
}
