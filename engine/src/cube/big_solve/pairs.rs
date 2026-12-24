//! Phases 4 and 5 join edges. Only eight edge places are in play in each:
//! those that touch the two sides whose quarter turns are still allowed.
use super::{closure, fifth, fourth};
use super::pieces::{Geometry, Map, Pieces};
use super::search::{Guide, Phase, Root};
use super::table::{perm, rank_perm, Classes, Table};

/// The eight places as slots on a side `face` and its opposite.
fn near(face: usize) -> [usize; 8] {
    std::array::from_fn(|p| if p < 4 { face * 4 + p } else { face * 4 + 8 + p })
}

/// Where a turn or a view sends the eight places, for the middle edges and
/// for the wings on each side of them.
struct Seats {
    middle: [u8; 8],
    a: [u8; 8],
    b: [u8; 8],
}

impl Seats {
    fn new(g: &Geometry, near: &[usize; 8], map: &Map) -> Self {
        // The place of a slot, whichever sticker of the edge it is.
        let place = |slot: u8| {
            near.iter().position(|&n| n as u8 == slot || g.partner[n] == slot).unwrap() as u8
        };
        Seats {
            middle: near.map(|n| place(map.m[n])),
            a: near.map(|n| place(map.w[n])),
            b: near.map(|n| place(map.w[g.partner[n] as usize])),
        }
    }
}

/// Four of eight places as a number.
struct Fours {
    masks: Vec<u8>,
    number: [u8; 256],
}

impl Fours {
    fn new() -> Self {
        let masks: Vec<u8> = (0..=255u8).filter(|m| m.count_ones() == 4).collect();
        let mut number = [0; 256];
        for (i, &m) in masks.iter().enumerate() {
            number[m as usize] = i as u8;
        }
        Fours { masks, number }
    }
}

/// x and t centres of one pair of opposite sides: where one colour is.
fn read(p: &Pieces, face: usize) -> [u8; 2] {
    let bits = |slots: &[u8; 24]| (0..8).fold(0, |m, i| m | ((slots[near(face)[i]] as usize == face) as u8) << i);
    [bits(&p.x), bits(&p.t)]
}

/// What a turn does to those two masks. A view may also swap the colours.
fn carry(map: &Map, face: usize, [x, t]: [u8; 2], swap: bool) -> [u8; 2] {
    let near = near(face);
    let go = |to: &[u8; 24], mask: u8| {
        let moved = (0..8)
            .filter(|i| mask >> i & 1 == 1)
            .fold(0, |m, i| m | 1u8 << near.iter().position(|&n| n == to[near[i]] as usize).unwrap());
        if swap { !moved } else { moved }
    };
    [go(&map.x, x), go(&map.t, t)]
}

/// The centres of a pair of sides as numbers, with tables for turns and views.
struct Sides {
    face: usize,
    states: Vec<[u8; 2]>,
    number: Vec<u16>,
    turn: Vec<u16>,
    view: Vec<u16>,
}

impl Sides {
    fn new(g: &Geometry, face: usize, states: Vec<[u8; 2]>, turns: &[u8], views: &[usize]) -> Self {
        let key = |[x, t]: [u8; 2]| x as usize * 256 + t as usize;
        let mut number = vec![u16::MAX; 1 << 16];
        for (i, &s) in states.iter().enumerate() {
            number[key(s)] = i as u16;
        }
        let of = |s: [u8; 2]| number[key(s)];
        let turn = states
            .iter()
            .flat_map(|&s| turns.iter().map(move |&t| carry(&g.turns[t as usize], face, s, false)))
            .map(of)
            .collect();
        let view = states
            .iter()
            .flat_map(|&s| views.iter().map(move |&v| carry(&g.syms[v].slots, face, s, g.syms[v].faces[face] as usize != face)))
            .map(of)
            .collect();
        Sides { face, states, number, turn, view }
    }

    fn of(&self, p: &Pieces) -> usize {
        let [x, t] = read(p, self.face);
        self.number[x as usize * 256 + t as usize] as usize
    }
}

fn all_sides() -> Vec<[u8; 2]> {
    let masks = Fours::new().masks;
    masks.iter().flat_map(|&x| masks.iter().map(move |&t| [x, t])).collect()
}

/// Every pattern of the top and bottom, and of the right and left centres,
/// that `turns` can make from a solved cube.
pub fn patterns(g: &Geometry, turns: &[u8]) -> Vec<[[u8; 2]; 2]> {
    closure([[0xf; 2]; 2], |[ud, rl]| {
        let maps = turns.iter().map(|&t| &g.turns[t as usize]);
        maps.map(|m| [carry(m, 0, ud, false), carry(m, 1, rl, false)]).collect()
    })
}

/// Rotations that keep every axis (4) or only front and back (8) in place,
/// identity first, and for each the number of the one that undoes it.
fn rotations(g: &Geometry, keeps: impl Fn(&[u8; 6]) -> bool) -> (Vec<usize>, Vec<u8>) {
    let views: Vec<usize> = (0..g.syms.len()).step_by(2).filter(|&s| keeps(&g.syms[s].faces)).collect();
    let inverse = views.iter().map(|&s| views.iter().position(|&v| v == g.syms[s].inverse as usize).unwrap() as u8);
    (views.clone(), inverse.collect())
}

/// Phase 4 joins four edges and puts them where turns of the front and the
/// back can't reach them: up right, up left, down right and down left. It
/// also leaves the centres in a pattern phase 5 can solve.
///
/// The four stay in the eight places on the top and bottom. Four of eight
/// places hold their middle edges; the wings are described relative to those:
/// four more places and which goes with which, 1680 ways per kind of wing.
pub struct Fourth {
    turns: Vec<u8>,
    near: [usize; 8],
    partner: [u8; 24],
    fours: Fours,
    ud: Sides,
    rl: Sides,
    /// Middle edges and one kind of wing, and their mirror image: the other.
    a: Classes,
    a_turn: Vec<u32>,
    b_turn: Vec<u16>,
    b_view: Vec<u16>,
    b_mirror: Vec<u32>,
    /// `turns`, as seen in the mirror.
    mirrored: Vec<u8>,
    sides: Vec<u8>,
    edges: Table,
    with_ud: Table,
    with_rl: Table,
}

const WAYS: usize = 1680;
const PLACED: usize = 70 * WAYS;
const ALL: usize = 70 * 70;

#[derive(Clone, Copy)]
pub struct Four {
    a: u32,
    b: u16,
    /// The wings of the other kind, in the mirror.
    c: u32,
    ud: u16,
    rl: u16,
    far: [u8; 5],
}

/// Move the middle edges one way and their wings another.
fn shift(fours: &Fours, placed: usize, middle: &[u8; 8], wing: &[u8; 8]) -> usize {
    let spots = |mask: u8| -> [u8; 4] {
        let mut bits = (0..8).filter(|i| mask >> i & 1 == 1);
        std::array::from_fn(|_| bits.next().unwrap())
    };
    let (ways, middles) = (placed % WAYS, spots(fours.masks[placed / WAYS]));
    let (wings, order) = (spots(fours.masks[ways / 24]), perm::<4>(ways % 24));
    let pairs = std::array::from_fn(|i| (middle[middles[i] as usize], wing[wings[order[i] as usize] as usize]));
    place(fours, pairs)
}

/// Number four middle edges and the wings that go with them.
fn place(fours: &Fours, mut pairs: [(u8, u8); 4]) -> usize {
    pairs.sort();
    let mask = |i: usize| pairs.iter().fold(0u8, |m, p| m | 1 << if i == 0 { p.0 } else { p.1 });
    let (middles, wings) = (mask(0), mask(1));
    let order = pairs.map(|p| (wings & ((1 << p.1) - 1)).count_ones() as u8);
    fours.number[middles as usize] as usize * WAYS + fours.number[wings as usize] as usize * 24 + rank_perm(&order)
}

impl Fourth {
    pub fn new(g: &Geometry, deep: [u8; 3]) -> Self {
        let turns = &super::turns(fourth)[..];
        let near = near(0);
        let fours = Fours::new();
        let maps: Vec<Seats> = turns.iter().map(|&t| Seats::new(g, &near, &g.turns[t as usize])).collect();
        let (views, inverse) = rotations(g, |f| f[0] % 3 == 0 && f[1] % 3 == 1);
        let seats: Vec<Seats> = views.iter().map(|&v| Seats::new(g, &near, &g.syms[v].slots)).collect();
        let mirror = Seats::new(g, &near, &g.syms[1].slots);
        let mirrored = turns
            .iter()
            .map(|&t| turns.iter().position(|&u| u == g.syms[1].turns[t as usize]).unwrap() as u8)
            .collect();
        let a = Classes::new(PLACED, &inverse, |i, v| shift(&fours, i, &seats[v].middle, &seats[v].a));
        let all = 0..PLACED;
        let a_turn: Vec<u32> =
            all.clone().flat_map(|i| maps.iter().map(move |m| (i, m))).map(|(i, m)| shift(&fours, i, &m.middle, &m.a) as u32).collect();
        // The middle edges' part of the number is the same as in `a_turn`.
        let b_turn: Vec<u16> =
            all.clone().flat_map(|i| maps.iter().map(move |m| (i, m))).map(|(i, m)| (shift(&fours, i, &m.middle, &m.b) % WAYS) as u16).collect();
        let b_view: Vec<u16> =
            all.clone().flat_map(|i| seats.iter().map(move |m| (i, m))).map(|(i, m)| (shift(&fours, i, &m.middle, &m.b) % WAYS) as u16).collect();
        let b_mirror = all.map(|i| shift(&fours, i, &mirror.middle, &mirror.b) as u32).collect();

        let mut with_mirror = views.clone();
        with_mirror.push(1);
        let ud = Sides::new(g, 0, all_sides(), turns, &with_mirror);
        let half_turned = closure([0xf; 2], |s| turns.iter().map(|&t| carry(&g.turns[t as usize], 1, s, false)).collect());
        let rl = Sides::new(g, 1, half_turned, turns, &with_mirror);

        // Solved: the four are joined in the four places off front and back.
        let mask = (0..8)
            .filter(|&p| {
                let touches = |slot: usize| slot / 4 % 3 == 2;
                !touches(near[p]) && !touches(g.partner[near[p]] as usize)
            })
            .fold(0u8, |m, p| m | 1 << p);
        let mut spots = (0..8).filter(|i| mask >> i & 1 == 1);
        let goal = place(&fours, std::array::from_fn(|_| spots.next().map(|p| (p, p)).unwrap()));
        let centers = patterns(g, &super::turns(fifth));
        let number = |s: &Sides, [x, t]: [u8; 2]| s.number[x as usize * 256 + t as usize] as usize;
        let n = turns.len();

        let mut far = vec![u8::MAX; ALL * rl.states.len()];
        let mut queue = vec![];
        for p in &centers {
            let i = number(&ud, p[0]) * rl.states.len() + number(&rl, p[1]);
            far[i] = 0;
            queue.push(i);
        }
        let mut i = 0;
        while let Some(&state) = queue.get(i) {
            i += 1;
            let (u, r) = (state / rl.states.len(), state % rl.states.len());
            for k in 0..n {
                let next = ud.turn[u * n + k] as usize * rl.states.len() + rl.turn[r * n + k] as usize;
                if far[next] == u8::MAX {
                    far[next] = far[state] + 1;
                    queue.push(next);
                }
            }
        }

        let none = || Table::new(0, 0, &[], |_, _| {});
        let mut p = Fourth {
            turns: turns.to_vec(),
            near,
            partner: g.partner,
            fours,
            ud,
            rl,
            a,
            a_turn,
            b_turn,
            b_view,
            b_mirror,
            mirrored,
            sides: far,
            edges: none(),
            with_ud: none(),
            with_rl: none(),
        };
        // The goal may look different from another side; list each view.
        let starts = |size: usize, seconds: Vec<usize>, view: &dyn Fn(usize, usize) -> usize| {
            let class = p.a.of[goal] as usize;
            let mut goals = vec![];
            for second in seconds {
                let second = view(second, class & 31);
                p.a.twins(class >> 5, |v| view(second, v), |s| goals.push((class >> 5) * size + s));
            }
            goals.sort();
            goals.dedup();
            goals
        };
        let sided = |s: &Sides, k: usize| {
            let size = s.states.len();
            starts(size, centers.iter().map(|c| number(s, c[k])).collect(), &|i, v| s.view[i * 5 + v] as usize)
        };
        let (goals_ud, goals_rl) = (sided(&p.ud, 0), sided(&p.rl, 1));
        // A view of the goal keeps its middle edges in place.
        let middles = goal / WAYS * WAYS;
        let goals = starts(WAYS, vec![goal % WAYS], &|b, v| p.b_view[(middles + b) * 4 + v] as usize);
        p.with_rl = Table::new(p.a.len() * p.rl.states.len(), deep[0], &goals_rl, |i, each| p.around_sides(&p.rl, i, each));
        p.with_ud = Table::new(p.a.len() * ALL, deep[1], &goals_ud, |i, each| p.around_sides(&p.ud, i, each));
        p.edges = Table::new(p.a.len() * WAYS, deep[2], &goals, |i, each| p.around_edges(i, each));
        p
    }

    #[inline(always)]
    fn at_sides(&self, s: &Sides, a: usize, side: usize) -> usize {
        let class = self.a.of[a] as usize;
        (class >> 5) * s.states.len() + s.view[side * 5 + (class & 31)] as usize
    }

    fn around_sides(&self, s: &Sides, i: usize, each: &mut dyn FnMut(usize)) {
        let (size, n) = (s.states.len(), self.turns.len());
        let (a, side) = (self.a.chosen[i / size] as usize, i % size);
        for k in 0..n {
            let next = self.at_sides(s, self.a_turn[a * n + k] as usize, s.turn[side * n + k] as usize);
            let (class, side) = (next / size, next % size);
            self.a.twins(class, |v| s.view[side * 5 + v] as usize, |side| each(class * size + side));
        }
    }

    #[inline(always)]
    fn at_edges(&self, a: usize, b: usize) -> usize {
        let class = self.a.of[a] as usize;
        (class >> 5) * WAYS + self.b_view[(a / WAYS * WAYS + b) * 4 + (class & 31)] as usize
    }

    fn around_edges(&self, i: usize, each: &mut dyn FnMut(usize)) {
        let n = self.turns.len();
        let a = self.a.chosen[i / WAYS] as usize;
        let b = a / WAYS * WAYS + i % WAYS;
        for k in 0..n {
            let next = self.at_edges(self.a_turn[a * n + k] as usize, self.b_turn[b * n + k] as usize);
            let (class, b) = (next / WAYS, next % WAYS);
            let middles = self.a.chosen[class] as usize / WAYS * WAYS;
            self.a.twins(class, |v| self.b_view[(middles + b) * 4 + v] as usize, |b| each(class * WAYS + b));
        }
    }

    /// Edges with a piece that is off the top and bottom can't be joined
    /// here. There must be four others: this says which ones are free.
    pub fn free(&self, p: &Pieces) -> Vec<u8> {
        let edge = |h: u8| h.min(self.partner[h as usize]);
        let outside = |i: &usize| !self.near.contains(i) && !self.near.contains(&(self.partner[*i] as usize));
        let stuck: Vec<u8> = (0..24).filter(outside).flat_map(|i| [edge(p.w[i]), edge(p.m[i])]).collect();
        (0..24).filter(|&h| edge(h) == h && !stuck.contains(&h)).collect()
    }

    pub fn roots(&self, p: &Pieces) -> Vec<Root<Four>> {
        let free = self.free(p);
        let edge = |h: u8| h.min(self.partner[h as usize]);
        // For each free edge: its middle, then its two wings.
        let find = |slots: &[u8; 24], at: &dyn Fn(usize) -> usize, e: u8| {
            (0..8).find(|&i| edge(slots[at(self.near[i])]) == e).unwrap() as u8
        };
        let spots: Vec<[u8; 3]> = free
            .iter()
            .map(|&e| {
                let across = |n: usize| self.partner[n] as usize;
                [find(&p.m, &|n| n, e), find(&p.w, &|n| n, e), find(&p.w, &across, e)]
            })
            .collect();
        let (ud, rl) = (self.ud.of(p), self.rl.of(p));
        let mut roots = vec![];
        for mask in (0..1usize << free.len()).filter(|m| m.count_ones() == 4) {
            let mut four = (0..free.len()).filter(|i| mask >> i & 1 == 1).map(|i| spots[i]);
            let four: [[u8; 3]; 4] = std::array::from_fn(|_| four.next().unwrap());
            let a = place(&self.fours, four.map(|s| (s[0], s[1])));
            let b = place(&self.fours, four.map(|s| (s[0], s[2])));
            let (a, c) = (a as u32, self.b_mirror[b]);
            let mut node = Four { a, b: (b % WAYS) as u16, c, ud: ud as u16, rl: rl as u16, far: [0; 5] };
            let at = self.places(&node);
            node.far = [
                self.edges.far(at[0], |i, each| self.around_edges(i, each)),
                self.with_rl.far(at[1], |i, each| self.around_sides(&self.rl, i, each)),
                self.with_rl.far(at[2], |i, each| self.around_sides(&self.rl, i, each)),
                self.with_ud.far(at[3], |i, each| self.around_sides(&self.ud, i, each)),
                self.with_ud.far(at[4], |i, each| self.around_sides(&self.ud, i, each)),
            ];
            let sides = self.sides[ud * self.rl.states.len() + rl];
            roots.push(Root { far: node.far.into_iter().max().unwrap().max(sides), node });
        }
        roots
    }

    #[inline(always)]
    fn places(&self, n: &Four) -> [usize; 5] {
        let (a, c, ud, rl) = (n.a as usize, n.c as usize, n.ud as usize, n.rl as usize);
        [
            self.at_edges(a, n.b as usize),
            self.at_sides(&self.rl, a, rl),
            self.at_sides(&self.rl, c, self.rl.view[rl * 5 + 4] as usize),
            self.at_sides(&self.ud, a, ud),
            self.at_sides(&self.ud, c, self.ud.view[ud * 5 + 4] as usize),
        ]
    }
}

impl Phase for Fourth {
    type Node = Four;

    fn turns(&self) -> &[u8] {
        &self.turns
    }

    #[inline(always)]
    fn step(&self, node: &Four, k: usize, left: u8) -> Result<Four, u8> {
        let n = self.turns.len();
        let (ud, rl) = (self.ud.turn[node.ud as usize * n + k], self.rl.turn[node.rl as usize * n + k]);
        let far = self.sides[ud as usize * self.rl.states.len() + rl as usize];
        if far > left {
            return Err(far - left);
        }
        let mut next = Four {
            a: self.a_turn[node.a as usize * n + k],
            b: self.b_turn[(node.a as usize / WAYS * WAYS + node.b as usize) * n + k],
            c: self.a_turn[node.c as usize * n + self.mirrored[k] as usize],
            ud,
            rl,
            far: [0; 5],
        };
        let tables = [&self.edges, &self.with_rl, &self.with_rl, &self.with_ud, &self.with_ud];
        let at = self.places(&next);
        for i in 0..5 {
            next.far[i] = tables[i].step(at[i], node.far[i]);
            if next.far[i] > left {
                return Err(next.far[i] - left);
            }
        }
        Ok(next)
    }
}

impl Guide for Fourth {
    fn far(&self, n: &Four) -> u8 {
        let sides = self.sides[n.ud as usize * self.rl.states.len() + n.rl as usize];
        n.far.into_iter().fold(sides, u8::max)
    }

    fn score(&self, n: &Four) -> u32 {
        let sides = self.sides[n.ud as usize * self.rl.states.len() + n.rl as usize];
        n.far.into_iter().chain([sides]).map(u32::from).sum()
    }

    fn key(&self, n: &Four) -> u64 {
        // All wings follow from where the middle edges and their wings are.
        [n.b as u64, n.c as u64, n.ud as u64, n.rl as u64].iter().zip([11, 17, 13, 6]).fold(n.a as u64, |key, (x, bits)| key << bits | x)
    }
}

/// Phase 5 joins the other eight edges and solves all centres, with quarter
/// turns of the front and the back. The order of the wings relative to their
/// middle edges is all that counts: 8! ways for each kind of wing.
pub struct Fifth {
    turns: Vec<u8>,
    near: [usize; 8],
    partner: [u8; 24],
    fb: Sides,
    bars: Vec<[[u8; 2]; 2]>,
    /// Bars and front/back centres after a turn, and the distance of both.
    bars_turn: Vec<u8>,
    sides: Vec<u8>,
    a: Classes,
    a_turn: Vec<u16>,
    b_mirror: Vec<u16>,
    mirrored: Vec<u8>,
    with_fb: Table,
}

#[derive(Clone, Copy)]
pub struct Eight {
    a: u16,
    c: u16,
    fb: u16,
    bars: u8,
    far: [u8; 2],
}

fn relabel(order: usize, middle: &[u8; 8], wing: &[u8; 8]) -> usize {
    let p = perm::<8>(order);
    let mut q = [0; 8];
    for i in 0..8 {
        q[wing[i] as usize] = middle[p[i] as usize];
    }
    rank_perm(&q)
}

impl Fifth {
    pub fn new(g: &Geometry, deep: u8) -> Self {
        let turns = &super::turns(fifth)[..];
        let near = near(2);
        let maps: Vec<Seats> = turns.iter().map(|&t| Seats::new(g, &near, &g.turns[t as usize])).collect();
        let (views, inverse) = rotations(g, |f| f[2] % 3 == 2);
        let seats: Vec<Seats> = views.iter().map(|&v| Seats::new(g, &near, &g.syms[v].slots)).collect();
        let mirror = Seats::new(g, &near, &g.syms[1].slots);
        let mut with_mirror = views.clone();
        with_mirror.push(1);
        let fb = Sides::new(g, 2, all_sides(), turns, &with_mirror);
        let n = turns.len();
        let bars = patterns(g, turns);
        let bars_turn: Vec<u8> = bars
            .iter()
            .flat_map(|&[ud, rl]| {
                turns.iter().map(move |&t| [carry(&g.turns[t as usize], 0, ud, false), carry(&g.turns[t as usize], 1, rl, false)])
            })
            .map(|b| bars.iter().position(|c| *c == b).unwrap() as u8)
            .collect();
        let start = fb.number[0xf0f] as usize;
        let mut sides = vec![u8::MAX; bars.len() * ALL];
        let mut queue = vec![bars.iter().position(|b| *b == [[0xf; 2]; 2]).unwrap() * ALL + start];
        sides[queue[0]] = 0;
        let mut i = 0;
        while let Some(&state) = queue.get(i) {
            i += 1;
            for k in 0..n {
                let next = bars_turn[state / ALL * n + k] as usize * ALL + fb.turn[state % ALL * n + k] as usize;
                if sides[next] == u8::MAX {
                    sides[next] = sides[state] + 1;
                    queue.push(next);
                }
            }
        }
        let mut p = Fifth {
            turns: turns.to_vec(),
            near,
            partner: g.partner,
            bars,
            bars_turn,
            sides,
            a: Classes::new(40320, &inverse, |i, v| relabel(i, &seats[v].middle, &seats[v].a)),
            a_turn: (0..40320).flat_map(|i| maps.iter().map(move |m| relabel(i, &m.middle, &m.a) as u16)).collect(),
            b_mirror: (0..40320).map(|i| relabel(i, &mirror.middle, &mirror.b) as u16).collect(),
            mirrored: turns
                .iter()
                .map(|&t| turns.iter().position(|&u| u == g.syms[1].turns[t as usize]).unwrap() as u8)
                .collect(),
            fb,
            with_fb: Table::new(0, 0, &[], |_, _| {}),
        };
        // Solved looks solved from every side.
        let goal = p.at(0, start);
        p.with_fb = Table::new(p.a.len() * ALL, deep, &[goal], |i, each| p.around(i, each));
        p
    }

    #[inline(always)]
    fn at(&self, a: usize, fb: usize) -> usize {
        let class = self.a.of[a] as usize;
        (class >> 5) * ALL + self.fb.view[fb * 9 + (class & 31)] as usize
    }

    fn around(&self, i: usize, each: &mut dyn FnMut(usize)) {
        let n = self.turns.len();
        let (a, fb) = (self.a.chosen[i / ALL] as usize, i % ALL);
        for k in 0..n {
            let next = self.at(self.a_turn[a * n + k] as usize, self.fb.turn[fb * n + k] as usize);
            let (class, fb) = (next / ALL, next % ALL);
            self.a.twins(class, |v| self.fb.view[fb * 9 + v] as usize, |fb| each(class * ALL + fb));
        }
    }

    pub fn root(&self, p: &Pieces) -> Root<Eight> {
        // For each wing, the place of the middle edge it belongs to.
        let order = |slot: &dyn Fn(usize) -> usize| {
            let home = |i: usize| (0..8).position(|j| p.m[slot(self.near[j])] == p.w[slot(self.near[i])]).unwrap() as u8;
            rank_perm(&std::array::from_fn::<u8, 8, _>(home))
        };
        let a = order(&|n| n);
        let c = self.b_mirror[order(&|n| self.partner[n] as usize)] as usize;
        let fb = self.fb.of(p);
        let bars = self.bars.iter().position(|b| *b == [read(p, 0), read(p, 1)]).unwrap();
        let far = [(a, fb), (c, self.fb.view[fb * 9 + 8] as usize)]
            .map(|(a, fb)| self.with_fb.far(self.at(a, fb), |i, each| self.around(i, each)));
        Root {
            far: far[0].max(far[1]).max(self.sides[bars * ALL + fb]),
            node: Eight { a: a as u16, c: c as u16, fb: fb as u16, bars: bars as u8, far },
        }
    }
}

impl Phase for Fifth {
    type Node = Eight;

    fn turns(&self) -> &[u8] {
        &self.turns
    }

    #[inline(always)]
    fn step(&self, node: &Eight, k: usize, left: u8) -> Result<Eight, u8> {
        let n = self.turns.len();
        let bars = self.bars_turn[node.bars as usize * n + k];
        let fb = self.fb.turn[node.fb as usize * n + k];
        let far = self.sides[bars as usize * ALL + fb as usize];
        if far > left {
            return Err(far - left);
        }
        let a = self.a_turn[node.a as usize * n + k];
        let first = self.with_fb.step(self.at(a as usize, fb as usize), node.far[0]);
        if first > left {
            return Err(first - left);
        }
        let c = self.a_turn[node.c as usize * n + self.mirrored[k] as usize];
        let second = self.with_fb.step(self.at(c as usize, self.fb.view[fb as usize * 9 + 8] as usize), node.far[1]);
        if second > left {
            return Err(second - left);
        }
        Ok(Eight { a, c, fb, bars, far: [first, second] })
    }
}

impl Guide for Fifth {
    fn far(&self, n: &Eight) -> u8 {
        n.far[0].max(n.far[1]).max(self.sides[n.bars as usize * ALL + n.fb as usize])
    }

    fn score(&self, n: &Eight) -> u32 {
        let sides = self.sides[n.bars as usize * ALL + n.fb as usize];
        [n.far[0], n.far[1], sides].map(u32::from).iter().sum()
    }

    fn key(&self, n: &Eight) -> u64 {
        (n.a as u64) << 48 | (n.c as u64) << 32 | (n.fb as u64) << 16 | n.bars as u64
    }
}
