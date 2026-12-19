//! Facelets in URFDLB order, each read left-to-right from outside the cube.
//! Keep the same frame throughout a solve: white up, green front, red right.

mod fast;
mod lessons;
mod optimal;
#[cfg(test)]
mod tests;
pub mod tricks;
pub mod two;
pub mod big;
pub mod big_solve;

pub use fast::fast;
pub use lessons::{solve, Lesson};
pub use optimal::optimal;

pub const SOLVED: &str = "UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB";
const HOME: &[u8] = SOLVED.as_bytes();
const FACES: &[u8; 6] = b"URFDLB";

// Each row of four slots goes around the cube from front to right to back
// to left. Use the same handedness at every corner, and put the U/D sticker
// first (F/B for equator edges), so cyclic shifts encode twist and flip.
pub(crate) const EDGES: [[usize; 2]; 12] = [
    [7, 19],  // UF
    [5, 10],  // UR
    [1, 46],  // UB
    [3, 37],  // UL
    [28, 25], // DF
    [32, 16], // DR
    [34, 52], // DB
    [30, 43], // DL
    [23, 12], // FR
    [48, 14], // BR
    [50, 39], // BL
    [21, 41], // FL
];
pub(crate) const CORNERS: [[usize; 3]; 8] = [
    [8, 9, 20],   // URF
    [2, 45, 11],  // UBR
    [0, 36, 47],  // ULB
    [6, 18, 38],  // UFL
    [29, 26, 15], // DFR
    [35, 17, 51], // DRB
    [33, 53, 42], // DBL
    [27, 44, 24], // DLF
];

// A clockwise turn sends each strip to the next, in the order shown.
const STRIPS: [[[usize; 3]; 4]; 6] = [
    [[18, 19, 20], [36, 37, 38], [45, 46, 47], [9, 10, 11]], // U
    [[2, 5, 8], [51, 48, 45], [29, 32, 35], [20, 23, 26]],   // R
    [[6, 7, 8], [9, 12, 15], [29, 28, 27], [44, 41, 38]],    // F
    [[24, 25, 26], [15, 16, 17], [51, 52, 53], [42, 43, 44]], // D
    [[0, 3, 6], [18, 21, 24], [27, 30, 33], [53, 50, 47]],   // L
    [[0, 1, 2], [42, 39, 36], [35, 34, 33], [11, 14, 17]],   // B
];

#[derive(Clone, Copy)]
struct Cube([u8; 54]);

impl Cube {
    fn parse(state: &str) -> Option<Self> {
        state.is_ascii().then_some(())?;
        Some(Self(state.as_bytes().try_into().ok()?))
    }

    fn turn(&mut self, mv: &str) {
        let (face, steps) = match mv.as_bytes() {
            [face] => (face, 1),
            [face, b'2'] => (face, 2),
            [face, b'\''] => (face, 3),
            _ => return,
        };
        let Some(f) = FACES.iter().position(|c| c == face) else {
            return;
        };
        let start = f * 9;
        let old = self.0;
        for i in 0..4 {
            let dest = (i + steps) % 4;
            for ring in [[0, 2, 8, 6], [1, 5, 7, 3]] {
                self.0[start + ring[dest]] = old[start + ring[i]];
            }
            for k in 0..3 {
                self.0[STRIPS[f][dest][k]] = old[STRIPS[f][i][k]];
            }
        }
    }

    fn after(mut self, moves: &str) -> Self {
        for mv in moves.split_ascii_whitespace() {
            self.turn(mv);
        }
        self
    }

    fn solved(&self, slot: &[usize]) -> bool {
        slot.iter().all(|&i| self.0[i] == HOME[i])
    }

    fn contains(&self, slot: &[usize], piece: &[usize]) -> bool {
        piece
            .iter()
            .all(|&p| slot.iter().any(|&i| self.0[i] == HOME[p]))
    }

    // Match every piece exactly once (which also checks the color counts).
    // Only cyclic shifts are legal: a reflected corner is not a twist.
    fn parity<const N: usize>(&self, slots: &[[usize; N]]) -> Option<bool> {
        let mut seen: u16 = 0;
        let mut odd = false;
        let mut twist = 0;
        for slot in slots {
            let id = slots.iter().position(|piece| self.contains(slot, piece))?;
            if seen & (1 << id) != 0 {
                return None;
            }
            // Every previously seen piece of greater index is an inversion.
            odd ^= (seen >> (id + 1)).count_ones() & 1 != 0;
            seen |= 1 << id;
            twist += (0..N).find(|shift| {
                (0..N).all(|i| self.0[slot[(i + shift) % N]] == HOME[slots[id][i]])
            })?;
        }
        (twist % N == 0).then_some(odd)
    }
}

/// Apply whitespace-separated face turns (e.g. "R U2 R'"). Ignore unknown moves.
pub fn apply(state: &str, moves: &str) -> String {
    if state.len() == 24 {
        return two::apply(state, moves);
    }
    let Some(cube) = Cube::parse(state) else {
        return state.to_owned();
    };
    String::from_utf8(cube.after(moves).0.to_vec()).unwrap()
}

/// True exactly for reachable states with the specified center colors.
pub fn valid(state: &str) -> bool {
    if state.len() == 24 {
        return two::valid(state, two::SOLVED);
    }
    let Some(cube) = Cube::parse(state) else {
        return false;
    };
    (4..54).step_by(9).all(|i| cube.0[i] == HOME[i])
        && matches!((cube.parity(&EDGES), cube.parity(&CORNERS)), (Some(e), Some(c)) if e == c)
}
