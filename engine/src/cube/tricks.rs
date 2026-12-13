//! A trick is written the way the child holds the cube, but applied in the
//! scanner's fixed reference frame. Regripping never permutes the stickers.
use super::{Cube, CORNERS, EDGES, FACES, SOLVED};
use serde::Serialize;

mod first;
mod last;

#[derive(Clone, Debug, Serialize)]
pub struct Trick {
    id: String,
    stage: u8,
    goal: String,
    hold: String,
    setup: String,
    moves: String,
    pieces: Vec<String>,
    frame: String,
    finishes: bool,
    loses: Vec<usize>,
}

impl Trick {
    fn new(
        id: &str,
        stage: u8,
        goal: &str,
        hold: &str,
        setup: &str,
        moves: &str,
        pieces: Vec<String>,
    ) -> Self {
        Self {
            id: id.into(),
            stage,
            goal: goal.into(),
            hold: hold.into(),
            setup: setup.into(),
            moves: moves.into(),
            pieces,
            frame: translate(hold, "URFDLB"),
            finishes: false,
            loses: vec![],
        }
    }

    fn sequence(&self) -> String {
        translate(&self.hold, &format!("{} {}", self.setup, self.moves))
            .trim()
            .into()
    }
}

fn translate(hold: &str, moves: &str) -> String {
    let up = FACES.iter().position(|&f| f == hold.as_bytes()[0]).unwrap();
    // Clockwise order of side faces for each possible up face.
    let ring = [b"FRBL", b"UFDB", b"ULDR", b"FLBR", b"UBDF", b"URDL"][up];
    let front = ring.iter().position(|&f| f == hold.as_bytes()[1]).unwrap();
    let frame = [
        FACES[up],
        ring[(front + 1) % 4],
        ring[front],
        FACES[(up + 3) % 6],
        ring[(front + 3) % 4],
        ring[(front + 2) % 4],
    ];
    moves
        .bytes()
        .map(|b| FACES.iter().position(|&f| f == b).map_or(b, |i| frame[i]) as char)
        .collect()
}

// The last three achievements are independent. In particular Fish can finish
// orientation before permutation, and the traditional solution does the reverse.
fn achievements(c: Cube) -> [bool; 7] {
    let cross = EDGES[..4].iter().all(|p| c.solved(p));
    let corners = cross && CORNERS[..4].iter().all(|p| c.solved(p));
    let middle = corners && EDGES[8..].iter().all(|p| c.solved(p));
    let bottom = middle && EDGES[4..8].iter().all(|p| c.0[p[0]] == b'D');
    [
        cross,
        corners,
        middle,
        bottom,
        bottom && EDGES[4..8].iter().all(|p| c.solved(p)),
        bottom && CORNERS[4..].iter().all(|p| c.contains(p, p)),
        bottom && CORNERS[4..].iter().all(|p| c.0[p[0]] == b'D'),
    ]
}

#[derive(Serialize)]
pub struct Choices {
    done: [bool; 7],
    options: Vec<Trick>,
}

fn choices(c: Cube) -> Choices {
    let done = achievements(c);
    let mut options = if c.0 == SOLVED.as_bytes() {
        vec![]
    } else if done[2] {
        last::options(c)
    } else {
        first::options(c)
    };
    for t in &mut options {
        let after = achievements(c.after(&t.sequence()));
        // The same trick can prepare a pattern or finish the entire goal.
        t.finishes = after[t.stage as usize];
        t.loses = (0..7).filter(|&i| done[i] && !after[i]).collect();
    }
    // Keep alternative methods visible, but recommend a path that doesn't
    // reopen a finished checkpoint whenever one is available.
    options.sort_by_key(|t| t.loses.len());
    Choices { done, options }
}

pub fn tricks(state: &str) -> Choices {
    choices(Cube::parse(state).unwrap())
}

// Identify a complete guided lesson, not a subsequence of an unrelated solve.
// This also works for lessons saved before the trick library was available.
pub fn guided(state: &str, goal: &str, piece: &str, moves: &str) -> Option<Trick> {
    let cube = Cube::parse(state)?;
    let after = cube.after(moves);
    let mut trick = match goal {
        "white_edge" | "white_corner" | "free_corner" | "middle_edge" | "free_middle" => {
            first::options(cube).into_iter().find(|t| {
                if t.goal != goal || t.pieces[0] != piece {
                    return false;
                }
                // The guide folds the Car's first slide into its setup. A
                // searched cross shortcut, however, must match turn for turn.
                let seq = t.sequence();
                seq == moves
                    || (goal == "middle_edge"
                        && seq
                            .split_ascii_whitespace()
                            .rev()
                            .take(7)
                            .eq(moves.split_ascii_whitespace().rev().take(7))
                        && cube.after(&seq).0 == after.0)
            })?
        }
        _ => last::guided(goal, moves)?,
    };
    if !piece.is_empty() && trick.pieces.is_empty() {
        trick.pieces.push(piece.into());
    }
    trick.finishes = achievements(after)[trick.stage as usize];
    Some(trick)
}

// Replay the recommendations before offering them as a complete route. A
// missing rule or a cycle is a reason to rethink, not an impossible cube.
fn continuation(mut c: Cube) -> Option<Vec<Trick>> {
    let mut path = vec![];
    let mut seen = vec![];
    while c.0 != SOLVED.as_bytes() {
        if seen.len() >= 48 || seen.contains(&c.0) {
            return None;
        }
        seen.push(c.0);
        let next = choices(c).options.into_iter().next()?;
        c = c.after(&next.sequence());
        path.push(next);
    }
    Some(path)
}

pub fn suggest(state: &str) -> Option<Vec<Trick>> {
    continuation(Cube::parse(state)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn branch_from_random_choices() {
        let mut seed = 0x4abc7b1du32;
        let mut next = || {
            seed ^= seed << 13;
            seed ^= seed >> 17;
            seed ^= seed << 5;
            seed as usize
        };
        for _ in 0..if cfg!(debug_assertions) { 8 } else { 1000 } {
            let mut cube = Cube::parse(SOLVED).unwrap();
            for _ in 0..32 {
                cube.turn(&format!(
                    "{}{}",
                    FACES[next() % 6] as char,
                    ["", "'", "2"][next() % 3]
                ));
            }
            // Deliberately depart from the recommendation at several boundaries.
            let count = next() % 24;
            for _ in 0..count {
                if cube.0 == SOLVED.as_bytes() {
                    break;
                }
                let options = choices(cube).options;
                assert!(!options.is_empty());
                let t = &options[next() % options.len()];
                let after = cube.after(&t.sequence());
                assert_ne!(after.0, cube.0, "{t:?}");
                cube = after;
            }
            let state = std::str::from_utf8(&cube.0).unwrap();
            let path = suggest(state).unwrap_or_else(|| panic!("No continuation for {state}"));
            for t in path {
                cube = cube.after(&t.sequence());
            }
            assert_eq!(cube.0, SOLVED.as_bytes());
        }
    }
}
