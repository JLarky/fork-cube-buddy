//! The 2x2 cube: 24 facelets in URFDLB order, four per face, each read
//! left-to-right, top-to-bottom from outside like the 3x3. Letters name
//! colors (U white, R red, F green, D yellow, L orange, B blue by default),
//! not positions: without centers, any of the 24 whole-cube rotations of a
//! solved cube is solved, and the person may hold the cube however they like.
//!
//! Solutions only turn U, R and F. That keeps whatever corner sits at DBL in
//! place, which picks the one rotation of the goal we can reach. With 3.67
//! million states, a complete distance table makes every answer optimal.

use super::{CORNERS, FACES, STRIPS};
use std::sync::OnceLock;

pub const SOLVED: &str = "UUUURRRRFFFFDDDDLLLLBBBB";
const HOME: &[u8] = SOLVED.as_bytes();
const DBL: usize = 6;

// The 3x3 corner stickers 0, 2, 6 and 8 of a face become 0, 1, 2 and 3.
const fn small(i: usize) -> usize {
    i / 9 * 4 + (i % 9 / 6) * 2 + (i % 3 / 2)
}

const fn corners() -> [[usize; 3]; 8] {
    let mut out = [[0; 3]; 8];
    let mut i = 0;
    while i < 24 {
        out[i / 3][i % 3] = small(CORNERS[i / 3][i % 3]);
        i += 1;
    }
    out
}
pub(crate) const SLOTS: [[usize; 3]; 8] = corners();

type Facelets = [u8; 24];

fn turn(cube: &mut Facelets, face: usize, steps: usize) {
    let start = face * 4;
    let old = *cube;
    for i in 0..4 {
        let dest = (i + steps) % 4;
        let ring = [0, 1, 3, 2];
        cube[start + ring[dest]] = old[start + ring[i]];
        for k in [0, 2] {
            cube[small(STRIPS[face][dest][k])] = old[small(STRIPS[face][i][k])];
        }
    }
}

// Without a middle layer, a whole-cube rotation is two opposite turns.
fn token(cube: &mut Facelets, mv: &str) {
    let (name, steps) = match mv.as_bytes() {
        [n] => (*n, 1),
        [n, b'2'] => (*n, 2),
        [n, b'\''] => (*n, 3),
        _ => return,
    };
    let pair = |a: u8, b: u8, cube: &mut Facelets| {
        let pos = |c| FACES.iter().position(|&f| f == c).unwrap();
        turn(cube, pos(a), steps);
        turn(cube, pos(b), 4 - steps);
    };
    match name {
        b'x' => pair(b'R', b'L', cube),
        b'y' => pair(b'U', b'D', cube),
        b'z' => pair(b'F', b'B', cube),
        _ => {
            if let Some(f) = FACES.iter().position(|&f| f == name) {
                turn(cube, f, steps)
            }
        }
    }
}

fn parse(state: &str) -> Option<Facelets> {
    state.is_ascii().then_some(())?;
    state.as_bytes().try_into().ok()
}

/// Apply face turns and whole-cube rotations (x, y, z). Ignore unknown moves.
pub fn apply(state: &str, moves: &str) -> String {
    let Some(mut cube) = parse(state) else {
        return state.to_owned();
    };
    for mv in moves.split_ascii_whitespace() {
        token(&mut cube, mv);
    }
    String::from_utf8(cube.to_vec()).unwrap()
}

/// The 24 ways to hold a cube, as whole-cube rotations of the given state.
pub fn rotations(state: &str) -> Vec<String> {
    let mut out = vec![state.to_owned()];
    let mut i = 0;
    while i < out.len() {
        for r in ["x", "y"] {
            let next = apply(&out[i], r);
            if !out.contains(&next) {
                out.push(next);
            }
        }
        i += 1;
    }
    out
}

// Each slot's piece and twist (where its U/D sticker went), labeled by the
// solved positions of a standard-letter cube.
#[derive(Clone, Copy, PartialEq, Debug)]
struct Cubies {
    perm: [u8; 8],
    twist: [u8; 8],
}

impl Cubies {
    fn read(cube: &Facelets) -> Option<Self> {
        let mut perm = [0; 8];
        let mut twist = [0; 8];
        let mut seen = 0u8;
        for (slot, stickers) in SLOTS.iter().enumerate() {
            let c = stickers.map(|i| cube[i]);
            let t = (0..3).find(|&t| matches!(c[t], b'U' | b'D'))?;
            let piece = SLOTS.iter().position(|home| {
                (0..3).all(|k| c[(t + k) % 3] == HOME[home[k]])
            })?;
            if seen & (1 << piece) != 0 {
                return None;
            }
            seen |= 1 << piece;
            perm[slot] = piece as u8;
            twist[slot] = t as u8;
        }
        (twist.iter().map(|&t| t as u32).sum::<u32>() % 3 == 0).then_some(Self { perm, twist })
    }

    fn then(&self, m: &Self) -> Self {
        let mut out = *self;
        for i in 0..8 {
            let from = m.perm[i] as usize;
            out.perm[i] = self.perm[from];
            out.twist[i] = (self.twist[from] + m.twist[i]) % 3;
        }
        out
    }
}

// Slots that U, R and F reach; DBL never moves.
const FREE: [usize; 7] = [0, 1, 2, 3, 4, 5, 7];
const PERMS: usize = 5040;
const TWISTS: usize = 729;
const MOVES: [&str; 9] = ["U", "U2", "U'", "R", "R2", "R'", "F", "F2", "F'"];

fn encode(c: &Cubies) -> usize {
    let mut perm = 0;
    let ids = FREE.map(|s| FREE.iter().position(|&p| p == c.perm[s] as usize).unwrap());
    for i in 0..7 {
        let smaller = ids[i + 1..].iter().filter(|&&x| x < ids[i]).count();
        perm = perm * (7 - i) + smaller;
    }
    let twist = FREE[..6].iter().fold(0, |acc, &s| acc * 3 + c.twist[s] as usize);
    perm * TWISTS + twist
}

fn decode(index: usize) -> Cubies {
    let (mut perm, mut twist) = (index / TWISTS, index % TWISTS);
    let mut digits = [0; 7];
    for i in (0..7).rev() {
        digits[i] = perm % (7 - i);
        perm /= 7 - i;
    }
    let mut left: Vec<usize> = (0..7).collect();
    let mut c = Cubies { perm: [DBL as u8; 8], twist: [0; 8] };
    for (i, d) in digits.into_iter().enumerate() {
        c.perm[FREE[i]] = FREE[left.remove(d)] as u8;
    }
    let mut sum = 0;
    for &s in FREE[..6].iter().rev() {
        c.twist[s] = (twist % 3) as u8;
        sum += twist % 3;
        twist /= 3;
    }
    c.twist[7] = ((3 - sum % 3) % 3) as u8;
    c
}

struct Table {
    moves: Vec<Cubies>,
    dist: Vec<u8>,
}

fn table() -> &'static Table {
    static TABLE: OnceLock<Table> = OnceLock::new();
    TABLE.get_or_init(|| {
        let moves: Vec<Cubies> = MOVES
            .iter()
            .map(|m| Cubies::read(&parse(&apply(SOLVED, m)).unwrap()).unwrap())
            .collect();
        // Permutation and twist turn independently: tabulate each part.
        let perm_moves: Vec<[u16; 9]> = (0..PERMS)
            .map(|p| {
                let c = decode(p * TWISTS);
                std::array::from_fn(|m| (encode(&c.then(&moves[m])) / TWISTS) as u16)
            })
            .collect();
        let twist_moves: Vec<[u16; 9]> = (0..TWISTS)
            .map(|t| {
                let c = decode(t);
                std::array::from_fn(|m| (encode(&c.then(&moves[m])) % TWISTS) as u16)
            })
            .collect();
        let mut dist = vec![u8::MAX; PERMS * TWISTS];
        dist[0] = 0;
        let mut depth = 0;
        let mut found = true;
        while found {
            found = false;
            for i in 0..dist.len() {
                if dist[i] != depth {
                    continue;
                }
                let (p, t) = (i / TWISTS, i % TWISTS);
                for m in 0..9 {
                    let next = perm_moves[p][m] as usize * TWISTS + twist_moves[t][m] as usize;
                    if dist[next] == u8::MAX {
                        dist[next] = depth + 1;
                        found = true;
                    }
                }
            }
            depth += 1;
        }
        Table { moves, dist }
    })
}

// Relabel each sticker by where the goal has it. A corner's three face
// letters name its slot, so this is solved exactly when start equals goal.
fn relabel(start: &Facelets, goal: &Facelets) -> Option<Facelets> {
    let id = |cube: &Facelets, i: usize| {
        let slot = SLOTS.iter().find(|s| s.contains(&i)).unwrap();
        let mut set = slot.map(|j| cube[j]);
        set.sort();
        (set, cube[i])
    };
    let mut out = [0; 24];
    for (i, o) in out.iter_mut().enumerate() {
        let want = id(start, i);
        let mut found = (0..24).filter(|&j| id(goal, j) == want);
        *o = HOME[found.next()?];
        found.next().is_none().then_some(())?;
    }
    Some(out)
}

// The goal as it must be held so the corner at DBL matches the start's.
fn aligned(start: &Facelets, goal: &str) -> Option<Facelets> {
    rotations(goal)
        .into_iter()
        .map(|g| parse(&g).unwrap())
        .find(|g| SLOTS[DBL].iter().all(|&i| g[i] == start[i]))
}

fn cubies(start: &str, goal: &str) -> Option<Cubies> {
    let s = parse(start)?;
    parse(goal)?;
    Cubies::read(&relabel(&s, &aligned(&s, goal)?)?)
}

/// True for every state reachable from the goal (default solved), in any
/// orientation. Requires the default scheme's chirality.
pub fn valid(state: &str, goal: &str) -> bool {
    cubies(state, goal).is_some()
}

/// An optimal sequence of U, R and F turns from start to the goal, held so
/// that the start's DBL corner stays put. None for unreachable states.
pub fn solve(start: &str, goal: &str) -> Option<String> {
    let Table { moves, dist } = table();
    let mut c = cubies(start, goal)?;
    let mut out = vec![];
    loop {
        let d = dist[encode(&c)];
        if d == 0 {
            return Some(out.join(" "));
        }
        let (name, next) = (0..9)
            .map(|m| (MOVES[m], c.then(&moves[m])))
            .find(|(_, n)| dist[encode(n)] < d)?;
        out.push(name);
        c = next;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn turns_match_the_3x3_corners() {
        for mv in ["U", "R", "F", "D", "L", "B", "R U R' U'", "F2 D' L B2"] {
            let big = super::super::apply(super::super::SOLVED, mv);
            let corners: String = (0..54)
                .filter(|i| matches!(i % 9, 0 | 2 | 6 | 8))
                .map(|i| big.as_bytes()[i] as char)
                .collect();
            assert_eq!(apply(SOLVED, mv), corners, "{mv}");
        }
        assert_eq!(apply(SOLVED, "x"), apply(SOLVED, "R L'"));
        assert_eq!(rotations(SOLVED).len(), 24);
    }

    #[test]
    fn every_rotation_is_solved() {
        for r in rotations(SOLVED) {
            assert!(valid(&r, SOLVED));
            assert_eq!(solve(&r, SOLVED).as_deref(), Some(""));
        }
        let scrambled = apply(SOLVED, "R U F' R2");
        for r in rotations(&scrambled) {
            assert_eq!(solve(&r, SOLVED).unwrap().split(' ').count(), 4);
            assert_eq!(solve(&r, &scrambled).as_deref(), Some(""));
        }
    }

    #[test]
    fn encode_roundtrip_and_depth() {
        for i in [0, 1, 728, 729, 12345, PERMS * TWISTS - 1] {
            assert_eq!(encode(&decode(i)), i);
        }
        let dist = &table().dist;
        assert!(dist.iter().all(|&d| d <= 11));
        assert_eq!(dist.iter().filter(|&&d| d == 11).count(), 2644);
    }

    #[test]
    fn solves_and_routes() {
        let mut seed = 7u64;
        let names = ["U", "R", "F", "D", "L", "B", "U'", "R2", "F'", "D2", "L'", "B2"];
        for _ in 0..200 {
            let scramble: Vec<_> = (0..25)
                .map(|_| {
                    seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
                    names[(seed >> 33) as usize % names.len()]
                })
                .collect();
            let start = apply(SOLVED, &scramble.join(" "));
            let moves = solve(&start, SOLVED).unwrap();
            let end = apply(&start, &moves);
            assert!(rotations(SOLVED).contains(&end));
            assert!(moves.split(' ').count() <= 11);
            let pattern = apply(SOLVED, "U R2 F");
            let route = solve(&start, &pattern).unwrap();
            assert!(rotations(&pattern).contains(&apply(&start, &route)));
        }
    }

    #[test]
    fn rejects_impossible_cubes() {
        let twisted = {
            let mut b = HOME.to_vec();
            // Twist URF in place.
            let [a, c, d] = SLOTS[0];
            (b[a], b[c], b[d]) = (b[d], b[a], b[c]);
            String::from_utf8(b).unwrap()
        };
        assert!(!valid(&twisted, SOLVED));
        // A mirror image: swap the left and right colors.
        let mirror: String = SOLVED.replace('R', "x").replace('L', "R").replace('x', "L");
        assert!(!valid(&mirror, SOLVED));
        assert!(!valid("UUUURRRRFFFFDDDDLLLLBBB", SOLVED));
        assert!(!valid(&"U".repeat(24), SOLVED));
    }
}
