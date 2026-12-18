//! Any N×N×N cube as stickers. Facelets follow the 3x3 convention: URFDLB,
//! each face read row by row from outside the cube (U with B on top, D with
//! F on top, the four sides with U on top). Inner centers turn with their
//! slices, so only odd sizes have a center that fixes the colour scheme.
//!
//! Used to check scans of big cubes: which stickers can trade places
//! (orbits), which stickers belong to one piece, and WCA move notation.

/// x: L to R, y: D to U, z: B to F. Coordinates are doubled and centred,
/// so -(n-1)..=(n-1) in steps of 2, which keeps even sizes in integers.
type P = [i32; 3];

#[derive(Clone, Debug)]
pub struct Big {
    pub n: usize,
    /// Doubled cubie centre and outward normal for each facelet.
    spots: Vec<(P, P)>,
    // Clockwise quarter turn of the face, `depth` layers in from it.
    turns: Vec<Vec<usize>>,
}

const NORMALS: [P; 6] = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];
pub const FACES: &[u8; 6] = b"URFDLB";

impl Big {
    pub fn new(n: usize) -> Self {
        assert!((2..=9).contains(&n));
        let m = n as i32 - 1;
        let mut spots = Vec::with_capacity(6 * n * n);
        for f in 0..6 {
            for r in 0..n as i32 {
                for c in 0..n as i32 {
                    let p = match f {
                        0 => [c, m, r],
                        1 => [m, m - r, m - c],
                        2 => [c, m - r, m],
                        3 => [c, 0, m - r],
                        4 => [0, m - r, c],
                        _ => [m - c, m - r, 0],
                    };
                    spots.push((p.map(|x| 2 * x - m), NORMALS[f]));
                }
            }
        }
        let mut big = Big {
            n,
            spots,
            turns: vec![],
        };
        big.turns = (0..6)
            .flat_map(|f| (0..n).map(move |d| (f, d)))
            .map(|(f, d)| big.permutation(f, d))
            .collect();
        big
    }

    pub fn len(&self) -> usize {
        6 * self.n * self.n
    }

    pub fn solved(&self) -> String {
        FACES
            .iter()
            .flat_map(|&f| std::iter::repeat_n(f as char, self.n * self.n))
            .collect()
    }

    fn index(&self, spot: (P, P)) -> usize {
        self.spots.iter().position(|&s| s == spot).unwrap()
    }

    // Where each facelet goes in a clockwise quarter turn of one layer.
    fn permutation(&self, face: usize, depth: usize) -> Vec<usize> {
        let axis = NORMALS[face];
        let k = axis.iter().position(|&a| a != 0).unwrap();
        let sign = axis[k];
        let layer = sign * (self.n as i32 - 1 - 2 * depth as i32);
        // Clockwise seen from outside the face is -90° about its normal.
        let rotate = |v: P| {
            let (i, j) = ((k + 1) % 3, (k + 2) % 3);
            let mut w = v;
            w[i] = sign * v[j];
            w[j] = -sign * v[i];
            w
        };
        self.spots
            .iter()
            .map(|&(p, normal)| {
                if p[k] == layer {
                    self.index((rotate(p), rotate(normal)))
                } else {
                    self.index((p, normal))
                }
            })
            .collect()
    }

    /// Turn `layers` layers counted from `face` (0..6 in URFDLB order), each
    /// a clockwise quarter turn `count` times. `layers` lists depths from 0.
    pub fn turn(&self, state: &mut [u8], face: usize, layers: impl Iterator<Item = usize> + Clone, count: usize) {
        for _ in 0..count % 4 {
            for d in layers.clone() {
                let perm = &self.turns[face * self.n + d];
                let before = state.to_vec();
                for (from, &to) in perm.iter().enumerate() {
                    state[to] = before[from];
                }
            }
        }
    }

    /// WCA notation: R, R', R2, Rw (two layers), 3Rw (three layers), 3R (the
    /// third layer alone), and x/y/z rotations. Returns None on a bad move.
    pub fn apply(&self, state: &str, moves: &str) -> Option<String> {
        let mut s = state.as_bytes().to_vec();
        if s.len() != self.len() {
            return None;
        }
        for token in moves.split_whitespace() {
            let digits = token.bytes().take_while(u8::is_ascii_digit).count();
            let rest = &token[digits..];
            let count: Option<usize> = if digits > 0 { token[..digits].parse().ok() } else { None };
            let mut chars = rest.chars();
            let letter = chars.next()?;
            let tail = chars.as_str();
            let (wide, tail) = match tail.strip_prefix('w') {
                Some(t) => (true, t),
                None => (false, tail),
            };
            let times = match tail {
                "" => 1,
                "'" => 3,
                "2" | "2'" => 2,
                _ => return None,
            };
            let (face, layers): (usize, Vec<usize>) = match letter {
                'x' | 'y' | 'z' => {
                    let face = [1, 0, 2][(letter as u8 - b'x') as usize];
                    (face, (0..self.n).collect())
                }
                _ => {
                    let face = FACES.iter().position(|&f| f as char == letter)?;
                    let layers = match (wide, count) {
                        (true, Some(k)) => (0..k).collect(),
                        (true, None) => vec![0, 1],
                        (false, Some(k)) => vec![k.checked_sub(1)?],
                        (false, None) => vec![0],
                    };
                    (face, layers)
                }
            };
            if layers.iter().any(|&d| d >= self.n) {
                return None;
            }
            self.turn(&mut s, face, layers.into_iter(), times);
        }
        String::from_utf8(s).ok()
    }

    /// Facelets that can trade places by turning any layer except the
    /// middle one of an odd cube (so centres stay put). Each orbit lists
    /// its facelets in order; every facelet is in exactly one orbit.
    pub fn orbits(&self) -> Vec<Vec<usize>> {
        let mut parent: Vec<usize> = (0..self.len()).collect();
        fn root(parent: &mut [usize], mut i: usize) -> usize {
            while parent[i] != i {
                parent[i] = parent[parent[i]];
                i = parent[i];
            }
            i
        }
        for face in 0..6 {
            for d in 0..self.n / 2 {
                for (from, &to) in self.turns[face * self.n + d].iter().enumerate() {
                    let (a, b) = (root(&mut parent, from), root(&mut parent, to));
                    parent[a] = b;
                }
            }
        }
        let mut groups: Vec<Vec<usize>> = vec![];
        let mut seen = vec![usize::MAX; self.len()];
        for i in 0..self.len() {
            let r = root(&mut parent, i);
            if seen[r] == usize::MAX {
                seen[r] = groups.len();
                groups.push(vec![]);
            }
            groups[seen[r]].push(i);
        }
        groups
    }

    /// Facelets of the same piece: one for a centre, two for an edge, three
    /// for a corner. Pieces are listed once, by their lowest facelet.
    pub fn pieces(&self) -> Vec<Vec<usize>> {
        let mut result: Vec<Vec<usize>> = vec![];
        let mut done = vec![false; self.len()];
        for i in 0..self.len() {
            if done[i] {
                continue;
            }
            let piece: Vec<usize> = (0..self.len()).filter(|&j| self.spots[j].0 == self.spots[i].0).collect();
            for &j in &piece {
                done[j] = true;
            }
            result.push(piece);
        }
        result
    }

    /// The facelet one quarter turn of `face` sends `i` to (for tests and
    /// for following a piece's stickers together).
    pub fn image(&self, face: usize, depth: usize, i: usize) -> usize {
        self.turns[face * self.n + depth][i]
    }

    /// Row-major position of facelet `i` on its face.
    pub fn place(&self, i: usize) -> (usize, usize, usize) {
        let nn = self.n * self.n;
        (i / nn, i % nn / self.n, i % self.n)
    }

    /// Facelet at face, row, column.
    pub fn at(&self, face: usize, row: usize, col: usize) -> usize {
        face * self.n * self.n + row * self.n + col
    }

    /// Facelets where every piece of an odd cube also exists on a 3x3:
    /// corners, the middle edge pieces and the centre. Row-major per face,
    /// in the 3x3's facelet order.
    pub fn skeleton(&self) -> [usize; 54] {
        let ends = [0, self.n / 2, self.n - 1];
        std::array::from_fn(|i| self.at(i / 9, ends[i % 9 / 3], ends[i % 3]))
    }
}

/// Problems with a big cube's facelets, as short codes, or none if it can be
/// reached by turning an odd cube: its 3x3 outline is legal, each inner
/// centre orbit holds four of every colour, and each wing orbit holds every
/// one of its wings once (wings never flip in place).
pub fn problems(state: &str) -> Vec<String> {
    let s = state.as_bytes();
    let n = (1..=9).find(|n| 6 * n * n == s.len());
    let Some(n) = n.filter(|n| n % 2 == 1 && *n >= 3) else {
        return vec!["size".into()];
    };
    let big = Big::new(n);
    let mut result = vec![];
    for f in 0..6 {
        if s[big.at(f, n / 2, n / 2)] != FACES[f] {
            result.push("centers".to_string());
            return result;
        }
    }
    let outline: String = big.skeleton().iter().map(|&i| s[i] as char).collect();
    if !crate::cube::valid(&outline) {
        result.push("outline".into());
    }
    let solved = big.solved().into_bytes();
    let pieces = big.pieces();
    let orbits = big.orbits();
    let skeleton = big.skeleton();
    let mut orbit_of = vec![0; big.len()];
    for (k, orbit) in orbits.iter().enumerate() {
        for &i in orbit {
            orbit_of[i] = k;
        }
    }
    for orbit in &orbits {
        let single = pieces.iter().any(|p| p.len() == 1 && p[0] == orbit[0]);
        if orbit.len() == 24 && single {
            let mut have: Vec<u8> = orbit.iter().map(|&i| s[i]).collect();
            let mut want: Vec<u8> = orbit.iter().map(|&i| solved[i]).collect();
            have.sort();
            want.sort();
            if have != want && !result.contains(&"centers".to_string()) {
                result.push("centers".into());
            }
        }
    }
    let mut wings: Vec<(usize, [u8; 2], [u8; 2])> = vec![];
    for p in pieces.iter().filter(|p| p.len() == 2 && !skeleton.contains(&p[0])) {
        let (a, b) = if orbit_of[p[0]] < orbit_of[p[1]] { (p[0], p[1]) } else { (p[1], p[0]) };
        wings.push((orbit_of[a], [s[a], s[b]], [solved[a], solved[b]]));
    }
    let mut groups: Vec<usize> = wings.iter().map(|w| w.0).collect();
    groups.sort();
    groups.dedup();
    for g in groups {
        let mut have: Vec<[u8; 2]> = wings.iter().filter(|w| w.0 == g).map(|w| w.1).collect();
        let mut want: Vec<[u8; 2]> = wings.iter().filter(|w| w.0 == g).map(|w| w.2).collect();
        have.sort();
        want.sort();
        if have != want {
            result.push("wings".into());
            break;
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cube::{apply, SOLVED};

    #[test]
    fn three_matches_the_solver() {
        let big = Big::new(3);
        assert_eq!(big.solved(), SOLVED);
        for moves in ["R", "U", "F", "D", "L", "B", "R U2 F' L D' B2 R' U"] {
            assert_eq!(big.apply(SOLVED, moves).unwrap(), apply(SOLVED, moves), "{moves}");
        }
        // A whole-cube turn is all three layers; 2L turns like M.
        assert_eq!(big.apply(SOLVED, "x").unwrap(), big.apply(SOLVED, "R 2L' L'").unwrap());
        assert_eq!(big.apply(SOLVED, "Rw").unwrap(), big.apply(SOLVED, "R 2L'").unwrap());
    }

    #[test]
    fn moves_undo_and_cycle() {
        for n in [2, 4, 5, 7] {
            let big = Big::new(n);
            let solved = big.solved();
            let scramble = "Rw U 3Fw' L2 Dw B' 2R x y'";
            let undo = "y x' 2R' B Dw' L2 3Fw U' Rw'";
            let moves = if n < 4 { "R U F' L2 D B' x y'" } else { scramble };
            let back = if n < 4 { "y x' B D' L2 F U' R'" } else { undo };
            let mixed = big.apply(&solved, moves).unwrap();
            assert_ne!(mixed, solved);
            assert_eq!(big.apply(&mixed, back).unwrap(), solved, "{n}");
            assert_eq!(big.apply(&solved, "R R R R Uw2 Uw2").unwrap(), solved);
            // A wide move is the outer layer and the slice next to it.
            assert_eq!(big.apply(&solved, "Rw").unwrap(), big.apply(&solved, "R 2R").unwrap());
        }
        assert!(Big::new(5).apply(&Big::new(5).solved(), "6Rw").is_none());
        assert!(Big::new(5).apply(&Big::new(5).solved(), "Q").is_none());
    }

    #[test]
    fn orbits_and_pieces_of_a_seven() {
        let big = Big::new(7);
        let mut sizes: Vec<usize> = big.orbits().iter().map(Vec::len).collect();
        sizes.sort();
        // 6 fixed centres; 24 each: corners, midges, 2 x-centre, 2 t-centre,
        // 2 oblique orbits, and 4 for the wings: a wing never flips in place,
        // so its two stickers stay in separate orbits.
        assert_eq!(sizes, [vec![1; 6], vec![24; 12]].concat());
        let pieces = big.pieces();
        assert_eq!(pieces.iter().filter(|p| p.len() == 3).count(), 8);
        assert_eq!(pieces.iter().filter(|p| p.len() == 2).count(), 12 * 5);
        assert_eq!(pieces.iter().filter(|p| p.len() == 1).count(), 6 * 25);
        let five = Big::new(5);
        assert_eq!(five.orbits().len(), 6 + 6);
    }

    #[test]
    fn problems_of_scrambles_and_mistakes() {
        for n in [5, 7] {
            let big = Big::new(n);
            let state = big.apply(&big.solved(), "Rw U2 Fw' L Dw B' 2R U").unwrap();
            assert!(problems(&state).is_empty(), "{n} {:?}", problems(&state));
            // Swap two inner stickers of different colours on one wing orbit.
            let mut s = state.clone().into_bytes();
            let (i, j) = (big.at(0, 0, 1), big.at(2, 0, 1));
            if s[i] != s[j] {
                s.swap(i, j);
                assert!(!problems(std::str::from_utf8(&s).unwrap()).is_empty());
            }
            let mut s = state.clone().into_bytes();
            let x = big.at(2, 1, 1);
            s[x] = if s[x] == b'U' { b'D' } else { b'U' };
            assert_eq!(problems(std::str::from_utf8(&s).unwrap()), ["centers"]);
        }
        assert_eq!(problems("UUU"), ["size"]);
    }

    #[test]
    fn skeleton_follows_outer_turns() {
        let big = Big::new(5);
        let moves = "R U2 F' L D' B2 R' U";
        let state = big.apply(&big.solved(), moves).unwrap();
        let skeleton: String = big.skeleton().iter().map(|&i| state.as_bytes()[i] as char).collect();
        assert_eq!(skeleton, apply(SOLVED, moves));
        // Inner slices leave corners, midges and centres alone.
        let inner = big.apply(&state, "2R 2U' 2F2").unwrap();
        let unchanged: String = big.skeleton().iter().map(|&i| inner.as_bytes()[i] as char).collect();
        assert_eq!(unchanged, skeleton);
    }
}
