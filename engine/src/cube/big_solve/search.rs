//! The two searches the phases share: depth-first, which finds the shortest
//! ways, and a beam, which finds good ones in a fixed time.
use std::collections::HashSet;
use std::hash::{BuildHasherDefault, Hasher};

pub trait Phase {
    type Node: Copy;
    fn turns(&self) -> &[u8];
    /// The state after turn number `k`, if it may be `left` turns from the
    /// goal; otherwise how many turns too far it is at least.
    fn step(&self, node: &Self::Node, k: usize, left: u8) -> Result<Self::Node, u8>;
}

/// Where a phase starts: a state and its least possible distance.
pub struct Root<N> {
    pub node: N,
    pub far: u8,
}

/// Can `turn` follow `last`? Turns about one axis commute, so allow them in
/// a single order only.
#[inline]
pub fn follows(last: Option<u8>, turn: u8) -> bool {
    match last {
        Some(last) => last / 3 % 3 != turn / 3 % 3 || last / 3 < turn / 3,
        None => true,
    }
}

pub struct Search<'a> {
    pub path: Vec<u8>,
    /// States looked at so far, and when to stop looking for more results.
    /// The limit doesn't count until there is one.
    pub nodes: u64,
    pub limit: u64,
    pub any: bool,
    /// Gets each way to the goal. Says if there are any results, and if
    /// there are enough.
    pub found: &'a mut dyn FnMut(&[u8]) -> (bool, bool),
}

impl Search<'_> {
    /// Try every way to the goal in exactly `left` turns. True if stopped.
    pub fn run<P: Phase>(&mut self, phase: &P, node: &P::Node, left: u8) -> bool {
        if left == 0 {
            let (more, stop) = (self.found)(&self.path);
            self.any |= more;
            return stop;
        }
        let turns = phase.turns();
        let last = self.path.last().copied();
        let mut k = 0;
        while k < turns.len() {
            let turn = turns[k];
            k += 1;
            if !follows(last, turn) {
                continue;
            }
            self.nodes += 1;
            match phase.step(node, k - 1, left - 1) {
                Ok(next) => {
                    self.path.push(turn);
                    if self.run(phase, &next, left - 1) {
                        return true;
                    }
                    self.path.pop();
                }
                // More or less of the same turn is one turn away from here.
                Err(2..) => {
                    while k < turns.len() && turns[k] / 3 == turn / 3 {
                        k += 1;
                    }
                }
                Err(_) => {}
            }
        }
        self.any && self.nodes > self.limit
    }
}

/// What a beam needs to know about a state.
pub trait Guide: Phase {
    /// Its least possible distance; only the goal has 0.
    fn far(&self, node: &Self::Node) -> u8;
    /// How far it seems, in any unit.
    fn score(&self, node: &Self::Node) -> u32;
    fn key(&self, node: &Self::Node) -> u64;
}

/// The keys are numbers with gaps. Multiplying mixes them enough.
#[derive(Default)]
struct Mix(u64);
impl Hasher for Mix {
    fn write(&mut self, _: &[u8]) {
        unreachable!()
    }
    fn write_u64(&mut self, key: u64) {
        let mixed = (key ^ key >> 31).wrapping_mul(0x9e37_79b9_7f4a_7c15);
        self.0 = mixed ^ mixed >> 32;
    }
    fn finish(&self) -> u64 {
        self.0
    }
}

struct Spot<N> {
    node: N,
    /// Its place in the list before, or the number of its root.
    from: u32,
    turn: Option<u8>,
}

/// Find ways to the goal that keep only the best `width` states of each
/// length. A root is a length to start with and a state. Results are numbers
/// of roots and the turns from there: those with the least total length, and
/// up to `extra` more. None if the beam strays.
pub fn beam<P: Guide>(phase: &P, roots: &[(usize, P::Node)], width: usize, extra: usize) -> Vec<(usize, Vec<u8>)> {
    const STRAY: usize = 30;
    let mut results = vec![];
    let Some(start) = roots.iter().map(|r| r.0).min() else { return results };
    let mut last = roots.iter().map(|r| r.0).max().unwrap() + STRAY;
    let mut past: Vec<Vec<(u32, Option<u8>)>> = vec![];
    let mut now: Vec<Spot<P::Node>> = vec![];
    let mut length = start;
    while length <= last {
        let new = roots.iter().enumerate().filter(|(_, r)| r.0 == length);
        now.extend(new.map(|(i, r)| Spot { node: r.1, from: i as u32, turn: None }));
        past.push(now.iter().map(|s| (s.from, s.turn)).collect());
        let mut next: Vec<(u32, Spot<P::Node>)> = vec![];
        let mut seen: HashSet<u64, BuildHasherDefault<Mix>> = HashSet::default();
        let mut limit = u32::MAX;
        for (i, spot) in now.iter().enumerate() {
            if phase.far(&spot.node) == 0 {
                last = last.min(length + extra);
                let mut path = vec![];
                let mut at = (spot.from, spot.turn);
                while let (from, Some(turn)) = at {
                    path.push(turn);
                    at = past[length - start - path.len()][from as usize];
                }
                path.reverse();
                results.push((at.0 as usize, path));
                continue;
            }
            for (k, &turn) in phase.turns().iter().enumerate() {
                if !follows(spot.turn, turn) {
                    continue;
                }
                let Ok(node) = phase.step(&spot.node, k, u8::MAX) else { continue };
                let score = phase.score(&node);
                // Different ways to the goal all count.
                if score < limit && (seen.insert(phase.key(&node)) || phase.far(&node) == 0) {
                    next.push((score, Spot { node, from: i as u32, turn: Some(turn) }));
                    if next.len() == 4 * width {
                        next.select_nth_unstable_by_key(width, |n| n.0);
                        next.truncate(width);
                        limit = next.iter().map(|n| n.0).max().unwrap();
                    }
                }
            }
        }
        if next.len() > width {
            next.select_nth_unstable_by_key(width, |n| n.0);
            next.truncate(width);
        }
        now = next.into_iter().map(|n| n.1).collect();
        length += 1;
    }
    results
}
