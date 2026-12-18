//! Phases 1 and 2 sort the centres by axis and fix the wing parity.
use super::pieces::{Geometry, Pieces};
use super::search::{Phase, Root};
use super::table::Mover;

/// A set of slots: those whose centre shows one of two opposite colours.
fn colours(slots: &[u8; 24], axis: u8) -> u32 {
    (0..24).filter(|&i| slots[i] % 3 == axis).fold(0, |mask, i| mask | 1 << i)
}
fn home(axis: usize) -> u32 {
    0xf << (4 * axis) | 0xf << (4 * axis + 12)
}

#[derive(Clone, Copy)]
pub struct Two {
    x: u32,
    t: u32,
    odd: bool,
}

/// Phase 1 brings the left and right centres to those two sides. All states
/// within six turns of that fit in a small hash table, so the search only
/// has to run forward until it meets one of them.
pub struct First {
    turns: Vec<u8>,
    movers: Vec<[Mover; 2]>,
    views: Vec<[Mover; 2]>,
    /// 29 bits of the state's hash and its distance + 1; 0 is empty.
    near: Vec<u32>,
}

const REACH: u8 = 6;
const SLOTS: usize = 1 << 21;

impl First {
    pub fn new(g: &Geometry) -> Self {
        let movers = |x: &[u8; 24], t: &[u8; 24]| [Mover::new(x), Mover::new(t)];
        let mut p = First {
            turns: (0..36).collect(),
            movers: g.turns.iter().map(|m| movers(&m.x, &m.t)).collect(),
            views: g.syms.iter().filter(|s| s.faces[1] % 3 == 1).map(|s| movers(&s.slots.x, &s.slots.t)).collect(),
            near: vec![0; SLOTS],
        };
        let solved = (home(1), home(1));
        p.claim(p.key(solved), 0);
        let mut now = vec![solved];
        for depth in 1..=REACH {
            let mut after = vec![];
            for state in now {
                for [x, t] in &p.movers {
                    let next = (x.go(state.0), t.go(state.1));
                    let key = p.key(next);
                    if !p.known(key) {
                        Self::put(&mut p.near, key, depth);
                        if depth < REACH {
                            after.push(next);
                        }
                    }
                }
            }
            now = after;
        }
        p
    }

    /// The same for all views of a state that keep left and right in line.
    fn key(&self, (x, t): (u32, u32)) -> u64 {
        let least = self.views.iter().map(|[vx, vt]| (vx.go(x) as u64) << 24 | vt.go(t) as u64).min().unwrap();
        let mixed = (least ^ least >> 23).wrapping_mul(0x9e37_79b9_7f4a_7c15);
        (mixed ^ mixed >> 32) >> 4
    }

    fn put(near: &mut [u32], key: u64, depth: u8) {
        let mut i = key as usize % SLOTS;
        while near[i] != 0 {
            i = (i + 1) % SLOTS;
        }
        near[i] = (key >> 21) as u32 >> 3 << 3 | (depth + 1) as u32;
    }

    fn claim(&mut self, key: u64, depth: u8) {
        Self::put(&mut self.near, key, depth);
    }

    fn known(&self, key: u64) -> bool {
        self.distance(key) <= REACH
    }

    fn distance(&self, key: u64) -> u8 {
        let mut i = key as usize % SLOTS;
        let tag = (key >> 21) as u32 >> 3;
        loop {
            match self.near[i] {
                0 => return REACH + 1,
                entry if entry >> 3 == tag => return (entry & 7) as u8 - 1,
                _ => i = (i + 1) % SLOTS,
            }
        }
    }

    pub fn root(&self, p: &Pieces) -> Root<Two> {
        let node = Two { x: colours(&p.x, 1), t: colours(&p.t, 1), odd: false };
        Root { far: self.distance(self.key((node.x, node.t))), node }
    }
}

impl Phase for First {
    type Node = Two;

    fn turns(&self) -> &[u8] {
        &self.turns
    }

    #[inline]
    fn step(&self, node: &Two, k: usize, left: u8) -> Result<Two, u8> {
        let [x, t] = &self.movers[k];
        let next = Two { x: x.go(node.x), t: t.go(node.t), odd: false };
        let far = if left > REACH { 0 } else { self.distance(self.key((next.x, next.t))) };
        if far > left { Err(far - left) } else { Ok(next) }
    }
}

/// Phase 2 sorts the other centres by axis and makes the order of the wings
/// an even one, which the half turns that follow can't change.
pub struct Second {
    turns: Vec<u8>,
    movers: Vec<[Mover; 2]>,
    /// Distances for the x and the t centres, each with the parity.
    far: [Vec<u8>; 2],
}

// Pack the 16 slots of the U, F, D and B sides.
fn pack(mask: u32) -> usize {
    (mask & 0xf | mask >> 4 & 0xff0 | mask >> 8 & 0xf000) as usize
}

fn odd(order: &[u8; 24]) -> bool {
    (0..24).map(|i| order[i + 1..].iter().filter(|&&x| x < order[i]).count()).sum::<usize>() % 2 == 1
}

// A quarter turn of an inner layer is an odd change to the wings.
fn flips(turn: u8) -> bool {
    turn >= 18 && turn % 3 != 1
}

impl Second {
    pub fn new(g: &Geometry) -> Self {
        let turns: Vec<u8> = (0..36)
            .filter(|t| if t % 9 / 3 == 1 { *t >= 18 } else { *t < 18 || t % 3 == 1 })
            .collect();
        let movers: Vec<[Mover; 2]> = turns
            .iter()
            .map(|&t| [Mover::new(&g.turns[t as usize].x), Mover::new(&g.turns[t as usize].t)])
            .collect();
        let far = [0, 1].map(|kind| {
            let mut far = vec![u8::MAX; 2 << 16];
            far[pack(home(0))] = 0;
            let mut queue = vec![(home(0), false)];
            let mut i = 0;
            while let Some(&(mask, parity)) = queue.get(i) {
                i += 1;
                let depth = far[pack(mask) | (parity as usize) << 16];
                for (k, &turn) in turns.iter().enumerate() {
                    let next = (movers[k][kind].go(mask), parity ^ flips(turn));
                    let cell = &mut far[pack(next.0) | (next.1 as usize) << 16];
                    if *cell == u8::MAX {
                        *cell = depth + 1;
                        queue.push(next);
                    }
                }
            }
            far
        });
        Second { turns, movers, far }
    }

    fn distance(&self, n: &Two) -> u8 {
        let odd = (n.odd as usize) << 16;
        self.far[0][pack(n.x) | odd].max(self.far[1][pack(n.t) | odd])
    }

    pub fn root(&self, p: &Pieces) -> Root<Two> {
        let node = Two { x: colours(&p.x, 0), t: colours(&p.t, 0), odd: odd(&p.w) };
        Root { far: self.distance(&node), node }
    }
}

impl Phase for Second {
    type Node = Two;

    fn turns(&self) -> &[u8] {
        &self.turns
    }

    #[inline]
    fn step(&self, node: &Two, k: usize, left: u8) -> Result<Two, u8> {
        let [x, t] = &self.movers[k];
        let next = Two { x: x.go(node.x), t: t.go(node.t), odd: node.odd ^ flips(self.turns[k]) };
        let far = self.distance(&next);
        if far > left { Err(far - left) } else { Ok(next) }
    }
}
