//! Short paths between arbitrary reachable states, in the same fixed frame
//! as the teaching solver. Only the background worker needs the search tables.
use super::{apply, valid, Cube, CORNERS, EDGES, HOME, SOLVED};

// Give each physical sticker the color of its destination in the goal.
// A solution of this relabeled cube carries the original cube to the goal.
fn relabel<const N: usize>(colors: &mut Cube, goal: Cube, slots: &[[usize; N]]) {
    for from in slots {
        let dest = slots
            .iter()
            .find(|to| {
                from.iter()
                    .all(|&i| to.iter().any(|&j| colors.0[i] == goal.0[j]))
            })
            .unwrap();
        for &i in from {
            let j = dest.iter().find(|&&j| goal.0[j] == colors.0[i]).unwrap();
            colors.0[i] = HOME[*j];
        }
    }
}

// Both searches use this change of labels. It commutes with every turn,
// so it preserves distances as well as solutions for non-solved goals.
pub(super) fn relative(start: &str, goal: &str) -> Option<Cube> {
    if !valid(start) || !valid(goal) {
        return None;
    }
    let mut cube = Cube::parse(start)?;
    if goal != SOLVED {
        let target = Cube::parse(goal)?;
        relabel(&mut cube, target, &CORNERS);
        relabel(&mut cube, target, &EDGES);
    }
    Some(cube)
}

/// The two-phase search returns the first route within the requested budget,
/// not a proof of optimality. Check against our own face turns before use.
pub fn fast(start: &str, goal: &str, limit: u8) -> Option<String> {
    let cube = relative(start, goal)?;
    if start == goal {
        return Some(String::new());
    }
    let state = String::from_utf8(cube.0.to_vec()).unwrap();
    let answer = min2phase::solve(&state, limit);
    let moves = answer
        .split_ascii_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    (apply(start, &moves) == goal).then_some(moves)
}
