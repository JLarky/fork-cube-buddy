//! A seven contains two fives. First use three-layer turns for the five
//! with the inner wings, then two-layer turns for the other. These only
//! turn the faces of the first five, keeping its edges and centres together.
//! In between, see to the 48 oblique centres that belong to neither five:
//! `obliques` puts turns into the first route that the second five profits from.
use super::layers::{axis, extend, notation, TURNS};
use super::obliques::Obliques;
use super::pieces::Pieces;
use super::search::{beam, Guide, Root};
use super::{centers, fast, fifth, lingers, number, orient, pairs, problems, undo};
use super::{Candidate, Effort, Solver, Stage, FACES, SOLVED};
use crate::cube::big::Big;

const INNER: [usize; 5] = [0, 2, 3, 4, 6];
const OUTER: [usize; 5] = [0, 1, 3, 5, 6];
const EFFORT: Effort = Effort { keep: [100, 500, 5000, 2000, 500], nodes: [2, 4, 5, 5, 5], deep: [8, 6, 8, 9] };
/// How far the table of phase 3 reaches.
const THIRD: u8 = 6;
/// The most starting points for phase 4. Hardly mixed cubes have far more.
const ROOTS: usize = 20_000;
/// The beams of phases 4 and 5, and how much longer than the shortest result
/// others may be.
const WIDTHS: [usize; 2] = [20_000, 40_000];
const EXTRA: usize = 3;
/// How many endings to solve like a 3x3. Fewer than 19 turns can take ages.
const ENDINGS: usize = 50;
const SOON: usize = 19;

/// The five's phases 1 to 5, the obliques, phases 1 to 5 of the other five.
/// Then come the endings.
const PAIR: usize = 6;
const FINISH: usize = 12;
/// The share of the time that has passed before each step.
const PACE: [f64; FINISH + 1] = [0.0, 0.01, 0.08, 0.09, 0.15, 0.39, 0.51, 0.68, 0.75, 0.76, 0.82, 0.91, 0.99];

fn five(state: &str, layers: [usize; 5]) -> Solver {
    let cut: String =
        (0..150).map(|i| state.as_bytes()[49 * (i / 25) + 7 * layers[i / 5 % 5] + layers[i % 5]] as char).collect();
    Solver::new(&cut, &[EFFORT]).unwrap()
}

/// The turns that reduce a five, if it takes no more than a few.
fn short(mut five: Solver) -> Option<Vec<u8>> {
    five.advance();
    match five.best {
        Some(stages) => Some(stages[0].clone()),
        None => (five.step > 1).then(Vec::new),
    }
}

/// Make Rw 3Rw, and likewise on every face.
fn widen(route: &mut [u8]) {
    route.iter_mut().filter(|t| (18..36).contains(*t)).for_each(|t| *t += 18);
}

/// What a turn of the seven looks like on one of the fives.
fn seen(outer: bool, t: u8) -> Vec<u8> {
    let (side, wide) = (t % 18, t % 18 + 18);
    match (t / 18, outer) {
        (0, _) | (1, false) => vec![side],
        (1, true) | (2, _) => vec![wide],
        (3, true) | (4, false) => vec![wide, undo(side)],
        _ => vec![],
    }
}

fn apply(big: &Big, state: &str, path: &[u8]) -> String {
    big.apply(state, &path.iter().map(|&t| notation(t)).collect::<Vec<_>>().join(" ")).unwrap()
}

/// Tables of phases 3 to 5, which both fives need.
#[derive(Default)]
struct Tables {
    third: Option<orient::Third>,
    fourth: Option<pairs::Fourth>,
    fifth: Option<pairs::Fifth>,
}

pub struct Seven {
    big: Big,
    state: String,
    solver: Solver,
    /// The inner and the outer five to begin with.
    start: [Pieces; 2],
    tables: Tables,
    /// Routes in turns of the seven. The pieces are those of one five.
    now: Vec<Candidate>,
    step: usize,
    /// The reduction and the 3x3.
    best: Option<[Vec<u8>; 2]>,
}

impl Seven {
    pub fn new(state: &str) -> Option<Self> {
        if state.len() != 294 || !state.bytes().all(|c| FACES.contains(&c)) || !problems(state).is_empty() {
            return None;
        }
        let solver = five(state, INNER);
        let start = [&solver, &five(state, OUTER)].map(|five| five.geometry.parse(&five.state));
        let (tables, now, step, best) = (Tables::default(), vec![], 0, None);
        Some(Self { big: Big::new(7), state: state.into(), solver, start, tables, now, step, best })
    }

    pub fn progress(&self) -> f64 {
        PACE[self.step.min(FINISH)]
    }

    pub fn route(&self) -> Option<Vec<Stage>> {
        let [reduce, finish] = self.best.as_ref()?;
        let stage = |kind, turns: &[u8]| Stage { kind, moves: turns.iter().map(|&t| notation(t)).collect() };
        let mut stages = vec![stage("reduce", reduce), stage("finish", finish)];
        stages.retain(|s| s.kind == "finish" || !s.moves.is_empty());
        Some(stages)
    }

    fn shortest(&self) -> usize {
        self.best.as_ref().map_or(usize::MAX, |parts| parts.concat().len())
    }

    /// One phase of a five, the obliques or one ending. False when done.
    pub fn advance(&mut self) -> bool {
        let step = self.step;
        self.step += 1;
        let outer = step > PAIR;
        match step {
            0 => return self.begin(),
            PAIR => self.pair(false),
            1 | 7 => self.phase(outer, |s, _| s.first(&centers::First::new(&s.geometry))),
            2 | 8 => self.phase(outer, |s, _| s.second(&centers::Second::new(&s.geometry))),
            3 | 9 => self.phase(outer, |s, tables| {
                s.third(tables.third.get_or_insert_with(|| orient::Third::new(&s.geometry, THIRD)))
            }),
            4 | 10 => self.phase(outer, |s, tables| {
                let [a, b, c, _] = EFFORT.deep;
                let table = tables.fourth.get_or_insert_with(|| pairs::Fourth::new(&s.geometry, [a, b, c]));
                let roots = s.now.iter().enumerate().flat_map(|(i, c)| table.roots(&c.pieces).into_iter().map(move |r| (i, r)));
                let roots = roots.take(ROOTS).collect();
                spread(s, table, 3, roots, fifth);
            }),
            5 | 11 => self.phase(outer, |s, tables| {
                let table = tables.fifth.get_or_insert_with(|| pairs::Fifth::new(&s.geometry, EFFORT.deep[3]));
                let roots = s.now.iter().enumerate().map(|(i, c)| (i, table.root(&c.pieces))).collect();
                spread(s, table, 4, roots, |t| t < 18);
            }),
            _ => {
                self.finish(step - FINISH);
                return self.step - FINISH < self.now.len().min(ENDINGS);
            }
        }
        true
    }

    /// See if there is little to do.
    fn begin(&mut self) -> bool {
        let solved = self.big.solved();
        if self.state == solved {
            self.best = Some([vec![], vec![]]);
            return false;
        }
        if let Some(t) = (0..TURNS).find(|&t| apply(&self.big, &self.state, &[t]) == solved) {
            self.best = Some(if t < 18 { [vec![], vec![t]] } else { [vec![t], vec![]] });
            return false;
        }
        let Some(mut route) = short(five(&self.state, INNER)) else {
            self.start_from(vec![vec![]]);
            return true;
        };
        widen(&mut route);
        // Is the other five easy, too? Then only obliques are left.
        let rest = short(five(&apply(&self.big, &self.state, &route), OUTER));
        let done = rest.is_some();
        route.extend(rest.unwrap_or_default());
        self.start_from(vec![route]);
        self.pair(done);
        self.step = if done { FINISH } else { PAIR + 1 };
        true
    }

    fn start_from(&mut self, routes: Vec<Vec<u8>>) {
        let candidate = |route: Vec<u8>| Candidate { pieces: self.start[0], view: 0, ends: [0; 5], route };
        self.now = routes.into_iter().map(candidate).collect();
    }

    /// Get all obliques beside their colours on the outer five.
    fn pair(&mut self, done: bool) {
        let routes = self.now.iter().map(|c| c.route.clone()).collect();
        self.start_from(Obliques::new(&self.big, &self.state).pair(routes, done));
    }

    /// Continue the routes with a phase of the solver for one of the fives.
    fn phase(&mut self, outer: bool, run: impl FnOnce(&mut Solver, &mut Tables)) {
        let g = &self.solver.geometry;
        for c in &mut self.now {
            let turns = c.route.iter().flat_map(|&t| seen(outer, t));
            let pieces = turns.fold(self.start[outer as usize], |p, t| g.turn(&p, t));
            c.pieces = g.view(&pieces, c.view as usize);
        }
        self.solver.now = std::mem::take(&mut self.now);
        run(&mut self.solver, &mut self.tables);
        self.now = std::mem::take(&mut self.solver.now);
        if !outer {
            self.now.iter_mut().for_each(|c| widen(&mut c.route));
        }
    }

    /// Solve an ending like a 3x3.
    fn finish(&mut self, i: usize) {
        let mut reduce = self.now[i].route.clone();
        let state = apply(&self.big, &self.state, &reduce);
        let outline: String = self.big.skeleton().iter().map(|&i| state.as_bytes()[i] as char).collect();
        // Any 3x3 is done in 22 turns within moments. Later ones have to be
        // better than that.
        let limit = if self.best.is_none() { 22 } else { (self.shortest() - 1).saturating_sub(reduce.len()).min(20) };
        if limit < SOON {
            return;
        }
        let Some(end) = fast(&outline, SOLVED, limit as u8) else { return };
        let mut finish: Vec<u8> = end.split_whitespace().map(|m| number(m).unwrap()).collect();
        // Turns that join the last ones of the reduction are free there.
        while let Some(k) = (0..finish.len()).take_while(|&k| axis(finish[k]) == axis(finish[0])).find(|&k| {
            let mut joined = reduce.clone();
            extend(&mut joined, &finish[k..=k]);
            joined.len() <= reduce.len()
        }) {
            extend(&mut reduce, &[finish.remove(k)]);
        }
        if reduce.len() + finish.len() < self.shortest() {
            self.best = Some([reduce, finish]);
        }
    }
}

/// Phase 4 or 5 with a beam. Take the long way in case it finds nothing.
fn spread<P: Guide>(s: &mut Solver, phase: &P, index: usize, roots: Vec<(usize, Root<P::Node>)>, keeps: impl Fn(u8) -> bool) {
    let starts: Vec<_> = roots.iter().map(|(i, r)| (s.now[*i].route.len(), r.node)).collect();
    let mut found: Vec<Candidate> = beam(phase, &starts, WIDTHS[index - 3], EXTRA)
        .into_iter()
        .filter(|(_, path)| !lingers(path, &keeps))
        .map(|(r, path)| s.now[roots[r].0].then(&s.geometry, &path))
        .collect();
    if found.is_empty() {
        return s.phase(phase, index, roots, |g, from, path, out| {
            if !lingers(path, &keeps) {
                out.push(from.then(g, path));
            }
        });
    }
    found.sort_by_key(|c| c.route.len());
    s.now = found;
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Solve it and check the route with the general cube.
    fn length(state: &str) -> usize {
        let mut search = Seven::new(state).unwrap();
        let mut progress = 0.0;
        while search.advance() {
            assert!((progress..=1.0).contains(&search.progress()));
            progress = search.progress();
        }
        let route = search.route().unwrap();
        assert!(route.last().unwrap().moves.iter().all(|m| "URFDLB".contains(&m[..1]) && !m.contains('w')));
        let moves: Vec<String> = route.into_iter().flat_map(|s| s.moves).collect();
        let big = Big::new(7);
        assert_eq!(big.apply(state, &moves.join(" ")).unwrap(), big.solved());
        moves.len()
    }

    #[test]
    fn every_one_turn() {
        let big = Big::new(7);
        for t in 0..TURNS {
            assert_eq!(length(&apply(&big, &big.solved(), &[t])), 1, "{}", notation(t));
        }
    }

    #[test]
    fn mixed_cubes() {
        let big = Big::new(7);
        let mut s = 7u32;
        // From a few turns, which are easier for one or both fives, to many.
        for (count, most) in [(0, 0), (2, 25), (5, 45), (12, 160), (200, 160)] {
            let turns: Vec<u8> = (0..count)
                .map(|_| {
                    s = s.wrapping_mul(48271) % 0x7fff_ffff;
                    (s >> 8) as u8 % TURNS
                })
                .collect();
            let length = length(&apply(&big, &big.solved(), &turns));
            assert!(length <= most, "{length} turns after {count}");
        }
    }
}
