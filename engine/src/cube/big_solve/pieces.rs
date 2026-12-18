//! The 5x5x5 as the solver sees it: four kinds of movable pieces in 24 slots
//! each, and how every turn and every symmetry of the cube moves them.
//!
//! Slots are numbered face * 4 + k (URFDLB). `k` walks the four inner corners
//! (x centres), the four inner sides (t centres) or the four outer sides
//! (edges) of a face, row by row. An outer side holds one sticker of a middle
//! edge and, next to it, the leading sticker of exactly one wing, so a middle
//! edge and a wing with the same slot number belong together: an edge is
//! paired when both hold the same number.
use crate::cube::big::{Big, FACES};

/// A turn is face * 3 + (quarter turns - 1), plus 18 for a two-layer turn.
pub const TURNS: usize = 36;
pub const SYMS: usize = 48;

/// What is in each slot: the colour of a centre, the home slot of a sticker
/// of an edge.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Pieces {
    pub x: [u8; 24],
    pub t: [u8; 24],
    pub w: [u8; 24],
    pub m: [u8; 24],
}

/// Where a turn or a symmetry sends each slot.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Map {
    pub x: [u8; 24],
    pub t: [u8; 24],
    pub w: [u8; 24],
    pub m: [u8; 24],
}

pub struct Sym {
    pub slots: Map,
    pub faces: [u8; 6],
    /// The turn that does after the symmetry what this turn does before it.
    pub turns: [u8; TURNS],
    pub inverse: u8,
}

pub struct Geometry {
    pub big: Big,
    pub turns: Vec<Map>,
    /// Bit 3 and up: rotations. An odd number is mirrored left to right.
    pub syms: Vec<Sym>,
    /// The other sticker of the edge in this slot.
    pub partner: [u8; 24],
    x: [usize; 24],
    t: [usize; 24],
    w: [[usize; 2]; 24],
    m: [[usize; 2]; 24],
}

fn slot(list: &[usize; 24], facelet: usize) -> u8 {
    list.iter().position(|&i| i == facelet).unwrap() as u8
}

impl Geometry {
    pub fn new() -> Self {
        let big = Big::new(5);
        let spots = |at: [(usize, usize); 4]| -> [usize; 24] {
            std::array::from_fn(|i| big.at(i / 4, at[i % 4].0, at[i % 4].1))
        };
        let x = spots([(1, 1), (1, 3), (3, 1), (3, 3)]);
        let t = spots([(1, 2), (2, 1), (2, 3), (3, 2)]);
        let sides = spots([(0, 2), (2, 0), (2, 4), (4, 2)]);
        let left = spots([(0, 1), (1, 0), (1, 4), (4, 1)]);
        let right = spots([(0, 3), (3, 0), (3, 4), (4, 3)]);
        let pieces = big.pieces();
        let other = |i: usize| -> usize {
            let piece = pieces.iter().find(|p| p.contains(&i)).unwrap();
            *piece.iter().find(|&&j| j != i).unwrap()
        };
        // Any one of the two wing orbits leads; its stickers are all on
        // different sides.
        let orbits = big.orbits();
        let lead = orbits.iter().find(|o| o.contains(&left[0])).unwrap();
        let w: [[usize; 2]; 24] = std::array::from_fn(|i| {
            let a = if lead.contains(&left[i]) { left[i] } else { right[i] };
            [a, other(a)]
        });
        let m: [[usize; 2]; 24] = std::array::from_fn(|i| [sides[i], other(sides[i])]);
        let partner = std::array::from_fn(|i| slot(&sides, m[i][1]));
        let map = |go: &dyn Fn(usize) -> usize| Map {
            x: x.map(|i| slot(&x, go(i))),
            t: t.map(|i| slot(&t, go(i))),
            w: w.map(|[i, _]| {
                // A mirror swaps the stickers' roles: follow the piece.
                let j = go(i);
                w.iter().position(|&[a, b]| a == j || b == j).unwrap() as u8
            }),
            m: sides.map(|i| slot(&sides, go(i))),
        };
        let turns = (0..TURNS)
            .map(|turn| {
                map(&|mut i| {
                    for _ in 0..=turn % 3 {
                        for depth in 0..=turn / 18 {
                            i = big.image(turn % 18 / 3, depth, i);
                        }
                    }
                    i
                })
            })
            .collect::<Vec<_>>();
        let rotate = |face: usize, i: usize| (0..5).fold(i, |i, depth| big.image(face, depth, i));
        let mut syms: Vec<(Map, [u8; 6])> = vec![];
        for code in 0..2 * 6 * 4 {
            let go = |mut i: usize| {
                if code % 2 == 1 {
                    let (f, r, c) = big.place(i);
                    i = big.at([0, 4, 2, 3, 1, 5][f], r, 4 - c);
                }
                // Put another face on top, then spin about the new top.
                let first: &[usize] = [&[][..], &[1], &[1, 1], &[1, 1, 1], &[2], &[2, 2, 2]][code / 8];
                for &face in first {
                    i = rotate(face, i);
                }
                for _ in 0..code / 2 % 4 {
                    i = rotate(0, i);
                }
                i
            };
            syms.push((map(&go), std::array::from_fn(|f| (go(big.at(f, 2, 2)) / 25) as u8)));
        }
        let syms = syms
            .iter()
            .enumerate()
            .map(|(k, (slots, faces))| Sym {
                slots: *slots,
                faces: *faces,
                turns: std::array::from_fn(|t| {
                    let power = if k % 2 == 1 { 2 - t % 3 } else { t % 3 };
                    t as u8 / 18 * 18 + faces[t % 18 / 3] * 3 + power as u8
                }),
                inverse: syms
                    .iter()
                    .position(|(b, _)| (0..24).all(|i| b.m[slots.m[i] as usize] == i as u8))
                    .unwrap() as u8,
            })
            .collect();
        Geometry { big, turns, syms, partner, x, t, w, m }
    }

    /// Read a state that `big::problems` has no complaints about.
    pub fn parse(&self, state: &str) -> Pieces {
        let s = state.as_bytes();
        let face = |i: usize| FACES.iter().position(|&f| f == s[i]).unwrap();
        let home = |list: &[[usize; 2]; 24], at: [usize; 2]| {
            list.iter().position(|h| (0..2).all(|k| h[k] / 25 == face(at[k]))).unwrap() as u8
        };
        Pieces {
            x: self.x.map(|i| face(i) as u8),
            t: self.t.map(|i| face(i) as u8),
            w: self.w.map(|at| home(&self.w, at)),
            m: self.m.map(|at| home(&self.m, at)),
        }
    }

    pub fn turn(&self, p: &Pieces, turn: u8) -> Pieces {
        let to = &self.turns[turn as usize];
        let mut q = *p;
        for i in 0..24 {
            q.x[to.x[i] as usize] = p.x[i];
            q.t[to.t[i] as usize] = p.t[i];
            q.w[to.w[i] as usize] = p.w[i];
            q.m[to.m[i] as usize] = p.m[i];
        }
        q
    }

    /// The same cube seen through a symmetry, with colours renamed so that
    /// solved stays solved.
    pub fn view(&self, p: &Pieces, sym: usize) -> Pieces {
        let Sym { slots: to, faces, .. } = &self.syms[sym];
        let mut q = *p;
        for i in 0..24 {
            q.x[to.x[i] as usize] = faces[p.x[i] as usize];
            q.t[to.t[i] as usize] = faces[p.t[i] as usize];
            q.w[to.w[i] as usize] = to.w[p.w[i] as usize];
            q.m[to.m[i] as usize] = to.m[p.m[i] as usize];
        }
        q
    }

    /// The symmetry that equals first `a`, then `b`.
    pub fn compose(&self, a: usize, b: usize) -> usize {
        let m = |i: usize| self.syms[b].slots.m[self.syms[a].slots.m[i] as usize];
        (0..SYMS).find(|&c| (0..24).all(|i| self.syms[c].slots.m[i] == m(i))).unwrap()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn turns_and_views_agree_with_the_stickers() {
        let g = Geometry::new();
        let solved = g.parse(&g.big.solved());
        assert!((0..24).all(|i| solved.w[i] == i as u8 && solved.m[i] == i as u8));
        let names = super::super::name;
        let mut state = g.big.solved();
        let mut pieces = solved;
        for t in (0..200).map(|i| (i * i * 7 + i * 5 + i / 3) % TURNS) {
            state = g.big.apply(&state, &names(t as u8)).unwrap();
            pieces = g.turn(&pieces, t as u8);
            assert_eq!(pieces, g.parse(&state));
        }
        for s in 0..SYMS {
            assert_eq!(g.view(&solved, s), solved);
            assert_eq!(g.compose(s, g.syms[s].inverse as usize), 0);
            for t in 0..TURNS as u8 {
                let after = g.turn(&g.view(&pieces, s), g.syms[s].turns[t as usize]);
                assert_eq!(g.view(&g.turn(&pieces, t), s), after);
            }
        }
    }
}
