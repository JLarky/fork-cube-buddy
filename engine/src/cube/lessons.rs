//! Layer-by-layer teaching solve. Choose a short cross insertion, then use
//! the same small set of beginner algorithms everywhere around the cube.

use super::{Cube, CORNERS, EDGES, HOME, SOLVED};
use serde::Serialize;

#[derive(Debug, Serialize)]
pub struct Lesson {
    pub stage: u8,
    pub goal: String,
    pub moves: String,
    pub piece: String,
}

struct Guide {
    cube: Cube,
    lessons: Vec<Lesson>,
}

/// The caller checks `valid` first. Completed stages are skipped.
pub fn solve(state: &str) -> Vec<Lesson> {
    let mut guide = Guide {
        cube: Cube::parse(state).unwrap(),
        lessons: Vec::new(),
    };
    guide.white_cross();
    guide.white_corners();
    guide.middle_edges();
    guide.yellow_cross();
    guide.yellow_edges();
    guide.yellow_positions();
    guide.yellow_twists();
    debug_assert_eq!(guide.cube.0, SOLVED.as_bytes());
    guide.lessons
}

const DOWN: [&str; 4] = ["", "D", "D2", "D'"];
const SIDES: [char; 4] = ['F', 'R', 'B', 'L'];

// Move a bottom piece into place, then do an algorithm written for the
// front-right slot. Relabel the faces, never rotate the physical cube.
fn algorithm(setup: usize, slot: usize, moves: &str) -> String {
    let mut result = DOWN[setup].to_string();
    if setup != 0 && !moves.is_empty() {
        result.push(' ');
    }
    result.extend(
        moves
            .chars()
            .map(|c| match SIDES.iter().position(|&s| s == c) {
                Some(i) => SIDES[(i + slot) % 4],
                None => c,
            }),
    );
    result
}

impl Guide {
    fn teach(&mut self, stage: u8, goal: &str, moves: String, piece: &[usize]) {
        // At most 4 cross movesets, 8 corner and 8 middle steps, 2 each
        // to orient edges and position edges/corners, 4 twists + alignment.
        debug_assert!(self.lessons.len() < 31, "{:?}", self.lessons);
        self.cube = self.cube.after(&moves);
        self.lessons.push(Lesson {
            stage,
            goal: goal.into(),
            moves,
            piece: piece.iter().map(|&i| HOME[i] as char).collect(),
        });
    }

    fn white_cross(&mut self) {
        loop {
            let fixed = cross_mask(self.cube);
            if fixed == 15 {
                break;
            }
            // Iterative deepening: solve one more edge without losing any
            // already taught. Four turns suffice: free a top edge and use
            // U / side / undo U from the middle, or line up a bottom edge
            // with D and use a side half-turn or a three-turn insertion.
            let mut best = Insertion::default();
            for depth in 1..=4 {
                insert_edge(self.cube, fixed, depth, &mut Vec::new(), &mut best);
                if best.added != 0 {
                    break;
                }
            }
            assert_ne!(best.added, 0, "no white edge insertion");
            let edge = best.added.trailing_zeros() as usize;
            self.teach(0, "white_edge", best.moves, &EDGES[edge]);
        }
    }

    fn white_corners(&mut self) {
        let top = &CORNERS[..4];
        let bottom = &CORNERS[4..];
        while let Some(stuck) = top.iter().position(|p| !self.cube.solved(p)) {
            // Prefer a white corner already in the bottom layer. Once none
            // remain there, pop one out with the same three-turn trigger.
            if let Some(from) = bottom
                .iter()
                .position(|p| p.iter().any(|&i| self.cube.0[i] == b'U'))
            {
                let slot = bottom[from];
                let to = top
                    .iter()
                    .position(|p| self.cube.contains(&slot, p))
                    .unwrap();
                let insert = match slot.map(|i| self.cube.0[i]) {
                    [b'U', _, _] => "R' D2 R D R' D' R",
                    [_, b'U', _] => "F D F'",
                    _ => "R' D' R",
                };
                self.teach(
                    1,
                    "white_corner",
                    algorithm((to + 4 - from) % 4, to, insert),
                    &top[to],
                );
            } else {
                let piece = top
                    .iter()
                    .find(|p| self.cube.contains(&top[stuck], *p))
                    .unwrap();
                self.teach(1, "free_corner", algorithm(0, stuck, "R' D' R"), piece);
            }
        }
    }

    fn middle_edges(&mut self) {
        const RIGHT: &str = "R' D R D F D' F'";
        const LEFT: &str = "F D' F' D' R' D R";
        let middle = &EDGES[8..];
        let bottom = &EDGES[4..8];
        while let Some(stuck) = middle.iter().position(|p| !self.cube.solved(p)) {
            if let Some(from) = bottom
                .iter()
                .position(|p| p.iter().all(|&i| self.cube.0[i] != b'D'))
            {
                let slot = bottom[from];
                let to = middle
                    .iter()
                    .position(|p| self.cube.contains(&slot, p))
                    .unwrap();
                // Match the outward-facing color to its center, then choose
                // the insertion that brings the other color to its side.
                let side = SIDES
                    .iter()
                    .position(|&s| s as u8 == self.cube.0[slot[1]])
                    .unwrap();
                // Fold the initial D' (right) or D (left) into the setup.
                let (offset, insert) = if side == to { (3, RIGHT) } else { (1, LEFT) };
                self.teach(
                    2,
                    "middle_edge",
                    algorithm((side + 4 + offset - from) % 4, to, insert),
                    &middle[to],
                );
            } else {
                let piece = middle
                    .iter()
                    .find(|p| self.cube.contains(&middle[stuck], *p))
                    .unwrap();
                self.teach(2, "free_middle", algorithm(3, stuck, RIGHT), piece);
            }
        }
    }

    fn yellow_cross(&mut self) {
        // Dot -> elbows or bar -> cross. The two algorithms are inverses.
        fn count(c: Cube) -> usize {
            EDGES[4..8].iter().filter(|p| c.0[p[0]] == b'D').count()
        }
        while count(self.cube) < 4 {
            let moves = (0..4)
                .flat_map(|i| {
                    [
                        algorithm(0, i, "F L D L' D' F'"),
                        algorithm(0, i, "F D L D' L' F'"),
                    ]
                })
                .find(|m| count(self.cube.after(m)) > count(self.cube))
                .unwrap();
            self.teach(3, "yellow_cross", moves, &[]);
        }
    }

    fn yellow_edges(&mut self) {
        // A D turn and at most two adjacent swaps cover all 24 cases.
        let mut moves: Vec<_> = DOWN[1..].iter().map(|s| s.to_string()).collect();
        for setup in 0..4 {
            for i in 0..4 {
                moves.push(algorithm(setup, i, "L D L' D L D2 L' D"));
            }
        }
        self.position(4, "yellow_edges", &moves, |c| {
            EDGES[4..8].iter().all(|p| c.solved(p))
        });
    }

    fn yellow_positions(&mut self) {
        // Only even corner permutations remain. One or two three-cycles
        // put every corner in its home, ignoring twist for now.
        let moves: Vec<_> = (0..4)
            .flat_map(|i| {
                [
                    algorithm(0, i, "D L D' R' D L' D' R"),
                    algorithm(0, i, "R' D L D' R D L' D'"),
                ]
            })
            .collect();
        self.position(5, "yellow_positions", &moves, |c| {
            CORNERS[4..].iter().all(|p| c.contains(p, p))
        });
    }

    fn position(&mut self, stage: u8, goal: &str, moves: &[String], done: fn(Cube) -> bool) {
        if done(self.cube) {
            return;
        }
        let finish = |c: Cube| moves.iter().find(|m| done(c.after(m)));
        if finish(self.cube).is_none() {
            let first = moves
                .iter()
                .find(|m| finish(self.cube.after(m)).is_some())
                .unwrap();
            self.teach(stage, goal, first.clone(), &[]);
        }
        self.teach(stage, goal, finish(self.cube).unwrap().clone(), &[]);
    }

    fn yellow_twists(&mut self) {
        // Work only at DLF. These moves temporarily disturb the top two
        // layers; turning ONLY D between corners makes them come back.
        const TWIST: &str = "L' U' L U L' U' L U";
        let work = CORNERS[7];
        while let Some(setup) = DOWN
            .iter()
            .position(|d| self.cube.after(d).0[work[0]] != b'D')
        {
            let ready = self.cube.after(DOWN[setup]);
            let piece = CORNERS[4..]
                .iter()
                .find(|p| ready.contains(&work, *p))
                .unwrap();
            let mut moves = algorithm(setup, 0, TWIST);
            if ready.after(TWIST).0[work[0]] != b'D' {
                moves.push(' ');
                moves.push_str(TWIST);
            }
            self.teach(6, "yellow_twist", moves, piece);
        }
        let align = DOWN
            .iter()
            .find(|d| self.cube.after(d).solved(&EDGES[4]))
            .unwrap();
        if !align.is_empty() {
            self.teach(6, "finish", align.to_string(), &[]);
        }
    }
}

fn cross_mask(cube: Cube) -> u8 {
    let mut mask = 0;
    for (i, edge) in EDGES[..4].iter().enumerate() {
        if cube.solved(edge) {
            mask |= 1 << i;
        }
    }
    mask
}

#[derive(Default)]
struct Insertion {
    added: u8,
    moves: String,
}

fn insert_edge(
    cube: Cube,
    fixed: u8,
    depth: u8,
    path: &mut Vec<&'static str>,
    best: &mut Insertion,
) {
    if depth == 0 {
        let solved = cross_mask(cube);
        let added = solved & !fixed;
        if solved & fixed == fixed && added.count_ones() > best.added.count_ones() {
            best.added = added;
            best.moves = path.join(" ");
        }
        return;
    }
    for mv in [
        "F", "F'", "F2", "R", "R'", "R2", "L", "L'", "L2", "B", "B'", "B2", "D", "D'", "D2", "U",
        "U'", "U2",
    ] {
        if path
            .last()
            .is_some_and(|p| p.as_bytes()[0] == mv.as_bytes()[0])
        {
            continue;
        }
        let mut next = cube;
        next.turn(mv);
        path.push(mv);
        insert_edge(next, fixed, depth - 1, path, best);
        path.pop();
        if best.added | fixed == 15 {
            break;
        }
    }
}
