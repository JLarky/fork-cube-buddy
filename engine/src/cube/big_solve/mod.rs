//! Short routes for a scrambled 5x5x5: turn it into a 3x3 in five phases,
//! then let the two-phase solver finish.
//!
//! The phases follow cube555 by Chen Shuang (see the licence below). What is
//! different here is the size of things: the tables are built in the browser
//! within seconds, so they only cover the states near each goal, and they are
//! dropped again as soon as their phase is done. That works because every
//! phase starts from many candidates, and only the lucky ones matter.
//!
//! 1. Left and right centres to the left and right.
//! 2. The other centres to the right axis, and an even order of the wings.
//! 3. All edge stickers to the right kind of side, so that inner layers only
//!    need half turns from here on.
//! 4. Four edges joined and out of the way.
//! 5. The other eight edges joined and all centres solved.
//!
//! cube555 is available under GPLv3 or, at our option, this licence:
//!
//! Copyright (c) 2023 Chen Shuang
//!
//! Permission is hereby granted, free of charge, to any person obtaining a copy
//! of this software and associated documentation files (the "Software"), to deal
//! in the Software without restriction, including without limitation the rights
//! to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
//! copies of the Software, and to permit persons to whom the Software is
//! furnished to do so, subject to the following conditions:
//!
//! The above copyright notice and this permission notice shall be included in all
//! copies or substantial portions of the Software.
//!
//! THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
//! IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
//! FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
//! AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
//! LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
//! OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
//! SOFTWARE.
mod centers;
mod orient;
mod pairs;
mod pieces;
mod search;
mod seven;
mod table;

pub use seven::Seven;

use super::big::{problems, FACES};
use super::{fast, SOLVED};
use pieces::{Geometry, Pieces};
use search::{Phase, Root, Search};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::hash::Hash;

/// Everything `next` can reach from `start`.
fn closure<T: Copy + Eq + Hash>(start: T, next: impl Fn(T) -> Vec<T>) -> Vec<T> {
    let mut all = vec![start];
    let mut seen = HashSet::from([start]);
    let mut i = 0;
    while let Some(&state) = all.get(i) {
        i += 1;
        all.extend(next(state).into_iter().filter(|&s| seen.insert(s)));
    }
    all
}

fn name(turn: u8) -> String {
    let wide = if turn >= 18 { "w" } else { "" };
    format!("{}{wide}{}", FACES[turn as usize % 18 / 3] as char, ["", "2", "'"][turn as usize % 3])
}

fn number(name: &str) -> Option<u8> {
    (0..36).find(|&t| self::name(t) == name)
}

/// A state on the way, as seen from some side, and how it got there.
#[derive(Clone)]
struct Candidate {
    pieces: Pieces,
    view: u8,
    /// Turns as seen from the front, and where each phase ended.
    route: Vec<u8>,
    ends: [u8; 5],
}

/// How much work to put into a search of all phases.
#[derive(Clone)]
pub struct Effort {
    /// How many results of each phase to carry on.
    pub keep: [usize; 5],
    /// How many million states each phase may look at once it has a result.
    /// A phase without any keeps going: one is always close enough.
    pub nodes: [u64; 5],
    /// How far the tables of phases 4 and 5 reach.
    pub deep: [u8; 4],
}

/// The first round finds a good route soon, the second one a better one.
/// More would help little: with twice the time, routes get one turn shorter.
pub const ROUNDS: [Effort; 2] = [
    Effort { keep: [500, 5000, 10_000, 2000, 50], nodes: [4, 20, 20, 20, 20], deep: [8, 7, 8, 9] },
    Effort { keep: [500, 10_000, 20_000, 5000, 500], nodes: [5, 40, 20, 40, 60], deep: [9, 8, 9, 10] },
];

/// The share of a round's time that has passed at the end of each phase, and
/// the share of all time that the first round takes.
const PACE: [f64; 5] = [0.1, 0.15, 0.4, 0.75, 0.85];
const QUICK: f64 = 0.3;
/// The most starting points for a phase. On a cube that is hardly mixed all of
/// them are close to the goal, far too many to keep. The first ones come from
/// the shortest routes.
const STARTS: usize = 200_000;
/// Endings to solve in one go.
const BATCH: usize = 10;

pub struct Solver {
    state: String,
    geometry: Geometry,
    rounds: Vec<Effort>,
    effort: Effort,
    now: Vec<Candidate>,
    /// What comes next: a phase of a round, or some of its endings.
    round: usize,
    step: usize,
    best: Option<Vec<Vec<u8>>>,
    /// The turns before each 3x3 tried so far. The same one often comes back.
    tried: HashMap<String, usize>,
}

/// Part of a route: turns that make the cube work like a 3x3 ("reduce"), or
/// those that solve that one ("finish").
#[derive(Serialize, Clone, PartialEq, Debug)]
pub struct Stage {
    pub kind: &'static str,
    pub moves: Vec<String>,
}

// Turns that the later phases keep, as a test on the turn.
fn half(t: u8) -> bool {
    t < 18 || t % 3 == 1
}
fn fourth(t: u8) -> bool {
    half(t) && (t % 3 == 1 || t / 3 % 3 == 0)
}
fn fifth(t: u8) -> bool {
    t % 3 == 1 && (t < 18 || t / 3 % 3 != 2) || t < 18 && t / 3 % 3 == 2
}

/// A phase's goal holds for longer than needed if its last turns are among
/// those that keep the goal. The same route turns up without them.
fn lingers(path: &[u8], keeps: impl Fn(u8) -> bool) -> bool {
    let Some(last) = path.last() else { return false };
    path.iter().rev().take_while(|&t| t / 3 % 3 == last / 3 % 3).any(|&t| keeps(t))
}

impl Solver {
    /// None if no 5x5x5 looks like this.
    pub fn new(state: &str, rounds: &[Effort]) -> Option<Self> {
        if state.len() != 150 || !state.bytes().all(|c| FACES.contains(&c)) || !problems(state).is_empty() {
            return None;
        }
        Some(Solver {
            state: state.into(),
            geometry: Geometry::new(),
            effort: rounds[0].clone(),
            rounds: rounds.to_vec(),
            now: vec![],
            round: 0,
            step: 0,
            best: None,
            tried: HashMap::new(),
        })
    }

    /// Do some work: up to a few seconds. False when all is done.
    pub fn advance(&mut self) -> bool {
        let step = self.step;
        self.step += 1;
        match step {
            0 if self.round == 0 && self.shortcut() => return false,
            0 => {
                let pieces = self.geometry.parse(&self.state);
                self.now = vec![Candidate { pieces, view: 0, route: vec![], ends: [0; 5] }];
                let solved = (0..24).all(|i| [pieces.x[i], pieces.t[i]] == [i as u8 / 4; 2] && pieces.w[i] == pieces.m[i]);
                if solved {
                    // It's a 3x3 already. Nothing else can be shorter.
                    (self.step, self.round) = (6, self.rounds.len() - 1);
                }
            }
            1 => self.first(),
            2 => self.second(),
            3 => self.third(),
            4 => self.fourth(),
            5 => self.fifth(),
            // Any 3x3 is done in 22 turns within moments. 20 takes a little
            // longer and, for rare positions, very long: have a route before.
            6 => self.finish(0, 22),
            _ => (0..BATCH).for_each(|i| self.finish((step - 7) * BATCH + i, 20)),
        }
        // Phases end empty-handed when they can't beat the best route.
        if self.step > 1 && self.now.is_empty() || self.step > 7 && (self.step - 7) * BATCH >= self.now.len() {
            self.round += 1;
            self.step = 0;
            match self.rounds.get(self.round) {
                Some(next) => self.effort = next.clone(),
                None => return false,
            }
        }
        true
    }

    /// 0 to 1, by the time it usually takes.
    pub fn progress(&self) -> f64 {
        let within = match self.step {
            0 | 1 => 0.0,
            2..=6 => PACE[self.step - 2],
            _ => {
                let rest = (self.step - 7) as f64 * BATCH as f64 / self.now.len() as f64;
                PACE[4] + (1.0 - PACE[4]) * rest.min(1.0)
            }
        };
        match self.round {
            0 => QUICK * within,
            1 => QUICK + (1.0 - QUICK) * within,
            _ => 1.0,
        }
    }

    /// The shortest route so far. The last stage is always the 3x3, even if
    /// nothing is left to do for it.
    pub fn route(&self) -> Option<Vec<Stage>> {
        let stages = self.best.as_ref()?;
        let last = stages.len() - 1;
        let kind = |i| if i == last { "finish" } else { "reduce" };
        let stages = stages.iter().enumerate().filter(|(i, s)| *i == last || !s.is_empty());
        Some(stages.map(|(i, s)| Stage { kind: kind(i), moves: s.iter().map(|&t| name(t)).collect() }).collect())
    }

    /// The phases go a long way round when only a few turns are needed. Try
    /// all routes of up to six: three from each end, until they meet.
    fn shortcut(&mut self) -> bool {
        let big = &self.geometry.big;
        let around = |start: Vec<u8>| {
            let mut seen = HashMap::from([(start.clone(), vec![])]);
            let mut now = vec![start];
            for _ in 0..3 {
                let mut after = vec![];
                for state in now {
                    let path: Vec<u8> = seen[&state].clone();
                    for t in (0..36).filter(|&t| search::follows(path.last().copied(), t)) {
                        let mut next = state.clone();
                        big.turn(&mut next, t as usize % 18 / 3, 0..1 + t as usize / 18, t as usize % 3 + 1);
                        if !seen.contains_key(&next) {
                            seen.insert(next.clone(), [&path[..], &[t]].concat());
                            after.push(next);
                        }
                    }
                }
                now = after;
            }
            seen
        };
        let end = around(big.solved().into_bytes());
        let start = around(self.state.clone().into_bytes());
        let meet = start.iter().filter_map(|(state, path)| Some((path, end.get(state)?)));
        let Some((there, back)) = meet.min_by_key(|(a, b)| a.len() + b.len()) else { return false };
        let undo = back.iter().rev().map(|t| t / 3 * 3 + 2 - t % 3);
        let route: Vec<u8> = there.iter().copied().chain(undo).collect();
        let wide = route.iter().rposition(|&t| t >= 18).map_or(0, |i| i + 1);
        self.offer(vec![route[..wide].to_vec(), route[wide..].to_vec()]);
        self.best.is_some()
    }

    /// Turns in the best route so far.
    fn shortest(&self) -> usize {
        self.best.as_ref().map_or(usize::MAX, |b| b.iter().map(Vec::len).sum())
    }

    /// Search from all candidates at once, shortest total first, and keep
    /// what `accept` makes of the results.
    fn phase<P: Phase>(
        &mut self,
        phase: &P,
        index: usize,
        mut roots: Vec<(usize, Root<P::Node>)>,
        accept: impl Fn(&Geometry, &Candidate, &[u8], &mut Vec<Candidate>),
    ) {
        let cost = |c: &Vec<Candidate>, r: &(usize, Root<P::Node>)| c[r.0].route.len() + r.1.far as usize;
        roots.sort_by_cached_key(|r| (cost(&self.now, r), self.now[r.0].route.len()));
        let mut results: Vec<Candidate> = vec![];
        let mut nodes = 0;
        let mut total = roots.first().map_or(0, |r| cost(&self.now, r));
        let shortest = self.shortest();
        'all: while total < shortest && !roots.is_empty() {
            for r in roots.iter().take_while(|r| cost(&self.now, r) <= total) {
                let from = &self.now[r.0];
                let any = !results.is_empty();
                let mut found = |path: &[u8]| {
                    accept(&self.geometry, from, path, &mut results);
                    (!results.is_empty(), results.len() >= self.effort.keep[index])
                };
                let mut search = Search { path: vec![], nodes, limit: self.effort.nodes[index] * 1_000_000, any, found: &mut found };
                let stop = search.run(phase, &r.1.node, (total - from.route.len()) as u8);
                nodes = search.nodes;
                if stop {
                    break 'all;
                }
            }
            total += 1;
        }
        // Later phases move these ends on.
        for c in &mut results {
            c.ends[index..].fill(c.route.len() as u8);
        }
        self.now = results;
    }

    fn first(&mut self) {
        let table = centers::First::new(&self.geometry);
        // Any pair of colours can go first.
        let start = self.now.remove(0);
        self.now = self.turned(&start);
        let roots = self.now.iter().enumerate().map(|(i, c)| (i, table.root(&c.pieces))).collect();
        self.phase(&table, 0, roots, |g, from, path, out| {
            if !lingers(path, |t| t < 18 || t % 3 == 1 || t / 3 % 3 == 1) {
                out.push(from.then(g, path));
            }
        });
    }

    /// A candidate held three ways, with a different axis left to right.
    fn turned(&self, c: &Candidate) -> Vec<Candidate> {
        let g = &self.geometry;
        let spin = (0..pieces::SYMS).step_by(2).find(|&s| g.syms[s].faces[..3] == [1, 2, 0]).unwrap();
        (0..3)
            .scan(c.clone(), |c, _| {
                let now = c.clone();
                *c = c.viewed(g, spin);
                Some(now)
            })
            .collect()
    }

    fn second(&mut self) {
        let table = centers::Second::new(&self.geometry);
        let roots = self.now.iter().enumerate().map(|(i, c)| (i, table.root(&c.pieces))).collect();
        self.phase(&table, 1, roots, |g, from, path, out| {
            if !lingers(path, half) {
                out.push(from.then(g, path));
            }
        });
    }

    fn third(&mut self) {
        let later: Vec<u8> = (0..36).filter(|&t| fourth(t)).collect();
        let table = orient::Third::new(&self.geometry, &later);
        self.now = self.now.iter().flat_map(|c| self.turned(c)).collect();
        let mut roots = vec![];
        for most in 8.. {
            for (i, c) in self.now.iter().enumerate() {
                roots.extend(table.roots(&c.pieces, most).into_iter().map(|r| (i, r)));
                if roots.len() > STARTS {
                    break;
                }
            }
            if !roots.is_empty() {
                break;
            }
        }
        let g = &self.geometry;
        let tip = (0..pieces::SYMS).step_by(2).find(|&s| g.syms[s].faces[..2] == [2, 1]).unwrap();
        self.phase(&table, 2, roots, |g, from, path, out| {
            let c = from.then(g, path);
            // Phase 4 turns the top and bottom freely, or after tipping the
            // cube over what was the front and back.
            for axis in [0, 2] {
                if four_free(g, &c.pieces, axis) && !lingers(path, |t| fourth(t) && t / 3 % 3 == axis) {
                    out.push(if axis == 0 { c.clone() } else { c.viewed(g, tip) });
                }
            }
        });
    }

    fn fourth(&mut self) {
        let turns: Vec<u8> = (0..36).filter(|&t| fourth(t)).collect();
        let later: Vec<u8> = (0..36).filter(|&t| fifth(t)).collect();
        let [a, b, c, _] = self.effort.deep;
        let table = pairs::Fourth::new(&self.geometry, &turns, &later, [a, b, c]);
        let all = self.now.iter().enumerate().flat_map(|(i, c)| table.roots(&c.pieces).into_iter().map(move |r| (i, r)));
        let roots = all.take(STARTS).collect();
        self.phase(&table, 3, roots, |g, from, path, out| {
            if !lingers(path, fifth) {
                out.push(from.then(g, path));
            }
        });
    }

    fn fifth(&mut self) {
        let turns: Vec<u8> = (0..36).filter(|&t| fifth(t)).collect();
        let table = pairs::Fifth::new(&self.geometry, &turns, self.effort.deep[3]);
        let roots = self.now.iter().enumerate().map(|(i, c)| (i, table.root(&c.pieces))).collect();
        self.phase(&table, 4, roots, |g, from, path, out| {
            if !lingers(path, |t| t < 18) {
                out.push(from.then(g, path));
            }
        });
    }

    fn finish(&mut self, i: usize, limit: u8) {
        let Some(c) = self.now.get(i) else { return };
        let big = &self.geometry.big;
        let names: Vec<String> = c.route.iter().map(|&t| name(t)).collect();
        let state = big.apply(&self.state, &names.join(" ")).unwrap();
        let outline: String = big.skeleton().iter().map(|&i| state.as_bytes()[i] as char).collect();
        // The first one gets a second try, with a lower limit.
        let before = self.tried.insert(outline.clone(), if limit > 20 { usize::MAX } else { c.route.len() });
        if before.is_some_and(|turns| turns <= c.route.len()) || c.route.len() >= self.shortest() {
            return;
        }
        let Some(end) = fast(&outline, SOLVED, limit) else { return };
        let mut stages = vec![];
        let mut from = 0;
        for end in c.ends {
            stages.push(c.route[from..end as usize].to_vec());
            from = end as usize;
        }
        stages.push(end.split_whitespace().map(|m| number(m).unwrap()).collect());
        tidy(&mut stages);
        self.offer(stages);
    }

    fn offer(&mut self, stages: Vec<Vec<u8>>) {
        let moves: Vec<String> = stages.iter().flatten().map(|&t| name(t)).collect();
        let big = &self.geometry.big;
        if big.apply(&self.state, &moves.join(" ")) != Some(big.solved()) {
            return;
        }
        if moves.len() < self.shortest() {
            self.best = Some(stages);
        }
    }
}

/// Can phase 4 join four edges with the sides of `axis` turning freely?
fn four_free(g: &Geometry, p: &Pieces, axis: u8) -> bool {
    let edge = |h: u8| h.min(g.partner[h as usize]);
    let off = |i: &usize| *i as u8 / 4 % 3 != axis && g.partner[*i] / 4 % 3 != axis;
    let stuck = (0..24).filter(off).fold(0u32, |m, i| m | 1 << edge(p.w[i]) | 1 << edge(p.m[i]));
    stuck.count_ones() <= 8
}

impl Candidate {
    fn then(&self, g: &Geometry, path: &[u8]) -> Self {
        let mut c = self.clone();
        let back = &g.syms[g.syms[self.view as usize].inverse as usize].turns;
        for &t in path {
            c.pieces = g.turn(&c.pieces, t);
            c.route.push(back[t as usize]);
        }
        c
    }

    fn viewed(&self, g: &Geometry, sym: usize) -> Self {
        let view = g.compose(self.view as usize, sym) as u8;
        Candidate { pieces: g.view(&self.pieces, sym), view, ..self.clone() }
    }
}

/// Merge turns of one axis that meet where stages join, or cancel them.
/// What is left of such a group stays with the first stage that has some.
fn tidy(stages: &mut [Vec<u8>]) {
    loop {
        let flat: Vec<(usize, u8)> =
            stages.iter().enumerate().flat_map(|(s, turns)| turns.iter().map(move |&t| (s, t))).collect();
        let mut result: Vec<Vec<u8>> = vec![vec![]; stages.len()];
        for group in flat.chunk_by(|a, b| a.1 / 3 % 3 == b.1 / 3 % 3) {
            // Six faces times five turn types on the seven (two on the five).
            let mut quarters = [0; 30];
            for &(_, t) in group {
                quarters[t as usize / 3] += t % 3 + 1;
            }
            let count = quarters.iter().filter(|&&q| q % 4 != 0).count();
            if count == group.len() {
                group.iter().for_each(|&(s, t)| result[s].push(t));
                continue;
            }
            for (layer, q) in quarters.iter().enumerate().filter(|(_, q)| *q % 4 != 0) {
                let stage = group.iter().find(|(_, t)| *t as usize / 3 == layer).unwrap().0;
                result[stage].push(layer as u8 * 3 + q % 4 - 1);
            }
        }
        if result.iter().map(Vec::len).sum::<usize>() == flat.len() {
            return;
        }
        stages.clone_from_slice(&result);
    }
}

#[cfg(test)]
mod tests;
