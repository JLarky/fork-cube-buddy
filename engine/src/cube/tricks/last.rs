//! Last layer. Each family reaches its own checkpoint in one or two
//! applications. Try the algorithms on the stickers, not just on a diagram:
//! this also finds the hold, setup and handedness for the actual case.
use super::{translate, Cube, Trick, CORNERS, EDGES, SOLVED};

const UP: [&str; 4] = ["DF", "DR", "DB", "DL"];
const FRONT: [&str; 4] = ["FD", "RD", "BD", "LD"];
const SETUPS: [&str; 4] = ["", "U", "U'", "U2"];

const BAR: [(&str, &str); 2] = [("bar", "F R U R' U' F'"), ("bar_inverse", "F U R U' R' F'")];
const FISH: [(&str, &str); 2] = [
    ("fish", "R U R' U R U2 R'"),
    ("fish_mirror", "L' U' L U' L' U2 L"),
];
const TWIST: &str = "R' D' R D R' D' R D";
const LRRL: (&str, &str) = ("lrrl", "R' U R' U' R' U' R' U R U R' R'");
const SWAP: (&str, &str) = ("edge_swap", "R U R' U R U2 R' U");
const TELEPHONE: (&str, &str) = ("telephone", "R U' R D2 R' U R D2 R2");
const CYCLES: [(&str, &str); 2] = [
    ("corner_cycle", "U R U' L' U R' U' L"),
    ("corner_cycle_inverse", "L' U R U' L U R' U'"),
];

// The guide can use a move the picker would hide (e.g. swapping edges
// after finishing the face). Match the algorithms before recommendation
// filtering. With D on top each of these regrips is its own inverse.
pub(super) fn guided(goal: &str, moves: &str) -> Option<Trick> {
    for hold in UP {
        let local = translate(hold, moves);
        let (setup, body) =
            if matches!(goal, "yellow_edges" | "yellow_twist") && local.starts_with('U') {
                local.split_once(' ').unwrap_or(("", local.as_str()))
            } else {
                ("", local.as_str())
            };
        let (stage, id) = match goal {
            "yellow_cross" => (3, BAR.iter().find(|(_, seq)| *seq == body).map(|a| a.0)),
            "yellow_edges" if body == SWAP.1 => (4, Some(SWAP.0)),
            "yellow_positions" => (5, CYCLES.iter().find(|(_, seq)| *seq == body).map(|a| a.0)),
            "yellow_edges" | "finish" if SETUPS[1..].contains(&body) => {
                (if goal == "finish" { 6 } else { 4 }, Some("align"))
            }
            "yellow_twist" if body == TWIST || body == format!("{TWIST} {TWIST}") => {
                (6, Some("twists"))
            }
            _ => continue,
        };
        if let Some(id) = id {
            return Some(Trick::new(id, stage, goal, hold, setup, body, vec![]));
        }
    }
    None
}

fn yellow(c: Cube, slot: &[usize]) -> bool {
    c.0[slot[0]] == b'D'
}

fn cross(c: Cube) -> bool {
    EDGES[4..8].iter().all(|p| yellow(c, p))
}

fn face(c: Cube) -> bool {
    CORNERS[4..].iter().all(|p| yellow(c, p))
}

fn edges(c: Cube) -> bool {
    EDGES[4..8].iter().all(|p| c.solved(p))
}

fn positions(c: Cube) -> bool {
    CORNERS[4..].iter().all(|p| c.contains(p, p))
}

pub(super) fn options(cube: Cube) -> Vec<Trick> {
    if cube.0 == SOLVED.as_bytes() {
        return vec![];
    }
    let mut choices = Vec::new();
    if !cross(cube) {
        choices = toward(cube, 3, "yellow_cross", &BAR, cross, true);
    } else {
        // Never undo a completed face. When the edges are already home,
        // only leave that checkpoint if Fish finishes the face immediately.
        let oriented = face(cube);
        let matched = edges(cube);
        let one_fish = CORNERS[4..].iter().filter(|p| yellow(cube, *p)).count() == 1;
        if !oriented {
            choices.extend(toward(cube, 6, "yellow_face", &FISH, face, !matched));
        }
        if !matched {
            if let Some(turn) = SETUPS[1..]
                .iter()
                .find(|u| edges(cube.after(&translate("DF", u))))
            {
                choices.push(Trick::new(
                    "align",
                    4,
                    "yellow_edges",
                    "DF",
                    "",
                    turn,
                    vec![],
                ));
            } else {
                choices.extend(toward(cube, 4, "yellow_edges", &[LRRL], edges, true));
                // An unfinished swap could undo a Fish setup. LRRL doesn't
                // twist corners, so remains safe even in the two-step case.
                if !oriented {
                    choices.extend(toward(cube, 4, "yellow_edges", &[SWAP], edges, !one_fish));
                }
            }
        } else if !positions(cube) {
            choices.extend(toward(
                cube,
                5,
                "yellow_positions",
                &[TELEPHONE],
                positions,
                true,
            ));
            if !oriented {
                choices.extend(toward(
                    cube,
                    5,
                    "yellow_positions",
                    &CYCLES,
                    positions,
                    true,
                ));
            }
        } else {
            choices.push(twists(cube));
        }
    }

    // Prefer a complete solve, then combinations that meet more than one
    // goal. Keep another hold only if it offers a different target.
    choices.sort_by_cached_key(|t| {
        let c = cube.after(&t.sequence());
        std::cmp::Reverse(face(c) as u8 + edges(c) as u8 + positions(c) as u8)
    });
    let mut result: Vec<Trick> = Vec::new();
    for mut trick in choices {
        let after = cube.after(&trick.sequence());
        trick.pieces = match trick.stage {
            3 => targets(cube, after, &EDGES[4..8], yellow),
            4 => targets(cube, after, &EDGES[4..8], |c, p| c.solved(p)),
            5 => targets(cube, after, &CORNERS[4..], |c, p| c.contains(p, p)),
            _ => targets(cube, after, &CORNERS[4..], yellow),
        };
        let same = || result.iter().filter(|t| t.id == trick.id);
        if same().next().is_none()
            || trick
                .pieces
                .iter()
                .any(|p| !same().any(|t| t.pieces.contains(p)))
        {
            result.push(trick);
        }
    }
    result
}

// Only offer the first step of a shortest route to this checkpoint. For
// example, a dot admits both Bar directions; an elbow admits only one.
fn toward(
    cube: Cube,
    stage: u8,
    goal: &str,
    algorithms: &[(&str, &str)],
    done: fn(Cube) -> bool,
    allow_two: bool,
) -> Vec<Trick> {
    let mut trials = Vec::new();
    for &(id, moves) in algorithms {
        let holds = if id == "telephone" { FRONT } else { UP };
        let setups = if stage == 4 {
            &SETUPS[..]
        } else {
            &SETUPS[..1]
        };
        for &setup in setups {
            for hold in holds {
                let trick = Trick::new(id, stage, goal, hold, setup, moves, vec![]);
                let sequence = trick.sequence();
                trials.push((trick, cube.after(&sequence), sequence));
            }
        }
    }
    let direct = trials.iter().any(|(_, c, _)| done(*c));
    trials
        .iter()
        .filter(|(_, c, _)| {
            if direct {
                done(*c)
            } else {
                allow_two && trials.iter().any(|(_, _, seq)| done(c.after(seq)))
            }
        })
        .map(|(t, _, _)| t.clone())
        .collect()
}

// Select pieces by identity, not by their destination slots. A two-step
// permutation can move pieces around without bringing any home yet.
fn targets<const N: usize>(
    before: Cube,
    after: Cube,
    slots: &[[usize; N]],
    done: fn(Cube, &[usize]) -> bool,
) -> Vec<String> {
    let achieved =
        |c: Cube, piece: &[usize]| slots.iter().any(|p| done(c, p) && c.contains(p, piece));
    slots
        .iter()
        .filter(|p| achieved(after, *p) && !achieved(before, *p))
        .map(|p| p.iter().map(|&i| SOLVED.as_bytes()[i] as char).collect())
        .collect()
}

// Keep this entire sequence together: only the last twist restores the
// first two layers. Work at DLF (upper front right in this hold).
fn twists(mut cube: Cube) -> Trick {
    let twist = translate("DF", TWIST);
    let mut moves = Vec::new();
    for _ in 0..4 {
        let Some(&turn) = SETUPS
            .iter()
            .find(|u| !yellow(cube.after(&translate("DF", u)), &CORNERS[7]))
        else {
            break;
        };
        if !turn.is_empty() {
            moves.push(turn);
            cube = cube.after(&translate("DF", turn));
        }
        moves.push(TWIST);
        cube = cube.after(&twist);
        if !yellow(cube, &CORNERS[7]) {
            moves.push(TWIST);
            cube = cube.after(&twist);
        }
    }
    let align = SETUPS
        .iter()
        .find(|u| cube.after(&translate("DF", u)).0 == SOLVED.as_bytes())
        .unwrap();
    if !align.is_empty() {
        moves.push(align);
    }
    Trick::new(
        "twists",
        6,
        "yellow_twist",
        "DF",
        "",
        &moves.join(" "),
        vec![],
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn recognizes_single_tricks_in_every_hold() {
        let solved = Cube::parse(SOLVED).unwrap();
        for (id, moves) in BAR
            .into_iter()
            .chain(FISH)
            .chain(CYCLES)
            .chain([LRRL, SWAP, TELEPHONE])
        {
            for hold in if id == "telephone" { FRONT } else { UP } {
                let mut cube = solved;
                for mv in translate(hold, moves).split_whitespace().rev() {
                    for _ in 0..3 {
                        cube.turn(mv);
                    }
                }
                let choices = options(cube);
                assert_eq!(choices[0].id, id, "{choices:?}");
                assert_eq!(choices[0].hold, hold);
                assert_eq!(cube.after(&choices[0].sequence()).0, solved.0);
                assert!(!choices[0].pieces.is_empty());
            }
        }
        assert_eq!(options(solved.after("D"))[0].id, "align");
    }

    #[test]
    fn from_dot_both_directions_reach_cross() {
        let mut cube = Cube::parse(SOLVED).unwrap();
        for &[a, b] in &EDGES[4..8] {
            cube.0.swap(a, b);
        }
        let choices = options(cube);
        for (id, _) in BAR {
            let targets: HashSet<_> = choices
                .iter()
                .filter(|t| t.id == id)
                .flat_map(|t| &t.pieces)
                .collect();
            assert_eq!(targets.len(), 4);
        }
        for trick in choices {
            let next = cube.after(&trick.sequence());
            assert_eq!(trick.pieces.len(), 2);
            let finish = options(next);
            assert_eq!(finish.len(), 1);
            assert!(cross(next.after(&finish[0].sequence())));
        }
    }

    // Traverse the whole choice tree, not just the recommendations. Only
    // mark a state as safe after *every* successor has a verified finish.
    fn check(cube: Cube, depth: usize, safe: &mut HashSet<[u8; 54]>) {
        if cube.0 == SOLVED.as_bytes() || safe.contains(&cube.0) {
            return;
        }
        assert!(depth < 12, "loop: {:?}", cube.0);
        let choices = options(cube);
        assert!(!choices.is_empty());
        for t in choices {
            let after = cube.after(&t.sequence());
            if cross(cube) {
                assert!(cross(after));
                assert!(!face(cube) || face(after));
            } else {
                let arms = |c| EDGES[4..8].iter().filter(|p| yellow(c, *p)).count();
                assert!(arms(after) > arms(cube));
            }
            assert!(EDGES[..4]
                .iter()
                .chain(&EDGES[8..])
                .all(|p| after.solved(p)));
            assert!(CORNERS[..4].iter().all(|p| after.solved(p)));
            check(after, depth + 1, safe);
        }
        safe.insert(cube.0);
    }

    #[test]
    fn every_branch_terminates() {
        // Generate every last layer: 24 edge orders x 8 flip patterns
        // x 12 even relative corner orders x 27 twists.
        let mut seen = HashSet::new();
        let mut safe = HashSet::new();
        let mut stack = vec![Cube::parse(SOLVED).unwrap()];
        let generators =
            ["U", LRRL.1, FISH[0].1, CYCLES[0].1, BAR[0].1].map(|s| translate("DF", s));
        while let Some(cube) = stack.pop() {
            if !seen.insert(cube.0) {
                continue;
            }
            check(cube, 0, &mut safe);
            if cfg!(debug_assertions) && seen.len() == 100 {
                return;
            }
            stack.extend(generators.iter().map(|seq| cube.after(seq)));
        }
        assert_eq!(seen.len(), 24 * 8 * 12 * 27);
    }
}
