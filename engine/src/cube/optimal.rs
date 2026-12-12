//! Exact face-turn distance via IDA*. Only the dedicated search worker
//! initializes these tables. It can be terminated between any two moves.
use super::{apply, fast::relative, Cube, CORNERS, EDGES, HOME, SOLVED};
use std::sync::LazyLock;

const MOVES: [&str; 18] = [
    "U", "U'", "U2", "R", "R'", "R2", "F", "F'", "F2", "D", "D'", "D2", "L", "L'", "L2", "B", "B'",
    "B2",
];

// Track one particular sticker of each piece. Its position determines the
// entire piece, including orientation. Both corners and edges have 24 such
// positions. Pack four base-24 digits into each pattern database index.
type Position = [usize; 5];
const PAIR: usize = 24 * 24;

fn position(cube: Cube) -> Position {
    fn group<const N: usize>(cube: Cube, slots: &[[usize; N]], start: usize) -> usize {
        let mut id = 0;
        for piece in &slots[start..start + 4] {
            let index = slots.iter().position(|s| cube.contains(s, piece)).unwrap();
            let sticker = slots[index]
                .iter()
                .position(|&i| cube.0[i] == HOME[piece[0]])
                .unwrap();
            id = id * 24 + index * N + sticker;
        }
        id
    }
    [
        group(cube, &CORNERS, 0),
        group(cube, &CORNERS, 4),
        group(cube, &EDGES, 0),
        group(cube, &EDGES, 4),
        group(cube, &EDGES, 8),
    ]
}

// Generate pair transitions from the same facelet permutations used for
// replay. Two lookups move a whole group without touching a 54-byte cube.
struct Turn([u16; PAIR]);

impl Turn {
    fn new<const N: usize>(slots: &[[usize; N]], mv: &str) -> Self {
        let mut labels = Cube(std::array::from_fn(|i| i as u8));
        labels.turn(mv);
        let mut dest = [0; 24];
        for (to, &i) in slots.iter().flatten().enumerate() {
            let from = slots
                .iter()
                .flatten()
                .position(|&j| j == labels.0[i] as usize)
                .unwrap();
            dest[from] = to;
        }
        Self(std::array::from_fn(|i| {
            (24 * dest[i / 24] + dest[i % 24]) as u16
        }))
    }

    fn apply(&self, id: usize) -> usize {
        PAIR * self.0[id / PAIR] as usize + self.0[id % PAIR] as usize
    }
}

struct Tables {
    corners: Vec<Turn>,
    edges: Vec<Turn>,
    distance: [Vec<u8>; 5],
}

static TABLES: LazyLock<Tables> = LazyLock::new(|| {
    let corners: Vec<_> = MOVES.iter().map(|m| Turn::new(&CORNERS, m)).collect();
    let edges: Vec<_> = MOVES.iter().map(|m| Turn::new(&EDGES, m)).collect();
    let home = position(Cube::parse(SOLVED).unwrap());
    let mut queue = Vec::with_capacity(190_080);
    // Reverse BFS: ignoring the other pieces can only make a solve easier.
    let distance = std::array::from_fn(|i| {
        let turns = if i < 2 { &corners } else { &edges };
        let mut dist = vec![u8::MAX; PAIR * PAIR];
        dist[home[i]] = 0;
        queue.clear();
        queue.push(home[i] as u32);
        let mut head = 0;
        while head < queue.len() {
            let id = queue[head] as usize;
            head += 1;
            for turn in turns {
                let child = turn.apply(id);
                if dist[child] == u8::MAX {
                    dist[child] = dist[id] + 1;
                    queue.push(child as u32);
                }
            }
        }
        dist
    });
    Tables {
        corners,
        edges,
        distance,
    }
});

impl Tables {
    fn search(
        &self,
        state: Position,
        left: u8,
        previous: Option<usize>,
        path: &mut Vec<&'static str>,
        expansions: &mut usize,
    ) -> Option<bool> {
        // Use the maximum, not the sum: one turn can help multiple groups.
        for (dist, id) in self.distance.iter().zip(state) {
            if dist[id] > left {
                return Some(false);
            }
        }
        if left == 0 {
            return Some(true); // All five distances are zero, covering all 20 pieces.
        }
        // Exhaustion aborts the entire proof, not just this depth.
        *expansions = expansions.checked_sub(1)?;
        let [a, b, c, d, e] = state;
        for (i, &mv) in MOVES.iter().enumerate() {
            let face = i / 3;
            // Same-face turns combine. Opposite faces commute, so keep
            // only U before D, R before L, and F before B.
            if previous == Some(face) || previous == Some(face + 3) {
                continue;
            }
            let x = &self.corners[i];
            let y = &self.edges[i];
            let child = [x.apply(a), x.apply(b), y.apply(c), y.apply(d), y.apply(e)];
            if self.search(child, left - 1, Some(face), path, expansions)? {
                path.push(mv);
                return Some(true);
            }
        }
        Some(false)
    }
}

/// The first successful depth proves optimality. Hard positions can take
/// much longer than the UI budget; never call this on the browser UI thread.
pub fn optimal(start: &str, goal: &str, limit: u8) -> Option<String> {
    let cube = relative(start, goal)?;
    if start == goal {
        return Some(String::new());
    }
    let root = position(cube);
    let tables = &*TABLES;
    let mut path = Vec::new();
    // A second limit in case the browser throttles the UI's deadline timer.
    let mut expansions = 4_000_000;
    for depth in 1..=limit.min(20) {
        if tables.search(root, depth, None, &mut path, &mut expansions)? {
            path.reverse();
            let moves = path.join(" ");
            return (apply(start, &moves) == goal).then_some(moves);
        }
    }
    None
}
