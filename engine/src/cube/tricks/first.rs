//! First two layers. Each insertion keeps the pieces already taught; an
//! ejection trades a stuck piece for one outside the current set of targets.
use super::{Cube, Trick, CORNERS, EDGES, SOLVED};

pub(super) fn options(cube: Cube) -> Vec<Trick> {
    let fixed = cross_count(cube);
    if fixed != 4 {
        cross(cube, fixed)
    } else if CORNERS[..4].iter().any(|p| !cube.solved(p)) {
        corners(cube)
    } else {
        middle(cube)
    }
}

fn piece(slot: &[usize]) -> String {
    slot.iter().map(|&i| SOLVED.as_bytes()[i] as char).collect()
}

fn cross_count(cube: Cube) -> usize {
    EDGES[..4].iter().filter(|p| cube.solved(*p)).count()
}

const WHITE_UP: [&str; 4] = ["UF", "UR", "UB", "UL"];
const UP: [&str; 4] = ["", "U", "U2", "U'"];
const DOWN: [&str; 4] = ["", "D", "D2", "D'"];

fn cross(cube: Cube, fixed: usize) -> Vec<Trick> {
    let mut choices = Vec::new();
    for (to, target) in EDGES[..4].iter().enumerate() {
        if cube.solved(target) {
            continue;
        }
        let slot = EDGES.iter().position(|p| cube.contains(p, target)).unwrap();
        let from = slot % 4;
        let first_white = cube.0[EDGES[slot][0]] == b'U';
        let turn = (to + 4 - from) % 4;
        let mut offer = |id, front: usize, setup, moves: &str| {
            let goal = if id == "free_edge" {
                "free_edge"
            } else {
                "white_edge"
            };
            choices.push(Trick::new(
                id,
                0,
                goal,
                WHITE_UP[front],
                setup,
                moves,
                vec![piece(target)],
            ));
        };
        match slot {
            // A top turn is safe only while no other arm is aligned.
            0..=3 if first_white && fixed == 0 => {
                offer("line_up", to, "", UP[(4 - turn) % 4]);
            }
            0..=3 => {
                // Drop the stuck arm without pulling another white edge up.
                let offset = (0..4)
                    .find(|i| {
                        EDGES[4 + (from + 4 - i) % 4]
                            .iter()
                            .all(|&p| cube.0[p] != b'U')
                    })
                    .unwrap();
                offer("free_edge", from, DOWN[offset], "F2");
            }
            4..=7 if first_white => offer("lift", to, DOWN[turn], "F2"),
            // White faces out: bring it to the right, swing it into the
            // front, lift it, then return the right side.
            4..=7 => offer("crane", to, DOWN[(turn + 1) % 4], "R F' R'"),
            _ => {
                // Face the non-white sticker. The turn towards the cross
                // depends on which side the white sticker is on.
                let other = EDGES[slot][usize::from(first_white)];
                let (front, lift) = if SOLVED.as_bytes()[other] == WHITE_UP[from].as_bytes()[1] {
                    (from, "F'")
                } else {
                    ((from + 1) % 4, "F")
                };
                if front == to {
                    offer("lift", front, "", lift);
                } else {
                    let setup = UP[(to + 4 - front) % 4];
                    let undo = UP[(front + 4 - to) % 4];
                    offer("make_room", front, setup, &format!("{lift} {undo}"));
                }
            }
        }
    }
    choices.sort_by_key(|t| {
        let seq = t.sequence();
        (
            std::cmp::Reverse(cross_count(cube.after(&seq))),
            seq.split_ascii_whitespace().count(),
        )
    });
    choices
}

// Yellow up reverses the side order. The physical FR slot is on the left
// when facing green, or on the right when facing red. A local U advances
// the working layer by one in the original F, R, B, L order.
const HOLD: [&str; 4] = ["DF", "DR", "DB", "DL"];
fn align(from: usize, to: usize) -> &'static str {
    UP[(to + 4 - from) % 4]
}

const BURGER_RIGHT: &str = "R U R'";
const BURGER_LEFT: &str = "L' U' L";
const BURGER_TRIPLE: &str = "R U R' U' R U R' U' R U R'";
const TIP: &str = "L' U2 L U L' U' L";
const CAR_RIGHT: &str = "U R U' R' U' F' U F";
const CAR_LEFT: &str = "U' L' U L U F U' F'";

fn corners(cube: Cube) -> Vec<Trick> {
    let bottom = &CORNERS[4..];
    let mut choices = Vec::new();
    for (to, target) in CORNERS[..4].iter().enumerate() {
        if cube.solved(target) {
            continue;
        }
        let right = (to + 1) % 4;
        if let Some(from) = bottom.iter().position(|p| cube.contains(p, target)) {
            let mut insert = |id, front: usize, moves| {
                choices.push(Trick::new(
                    id,
                    1,
                    "white_corner",
                    HOLD[front],
                    align(from, to),
                    moves,
                    vec![piece(target)],
                ));
            };
            match bottom[from].map(|i| cube.0[i]) {
                [b'U', _, _] => {
                    insert("burger_triple", right, BURGER_TRIPLE);
                    insert("tip_corner", to, TIP);
                }
                [_, b'U', _] => insert("burger_right", right, BURGER_RIGHT),
                _ => insert("burger_left", to, BURGER_LEFT),
            }
        } else {
            let stuck = CORNERS[..4]
                .iter()
                .position(|p| cube.contains(p, target))
                .unwrap();
            let from = yellow(cube, bottom, stuck);
            choices.push(Trick::new(
                "free_corner",
                1,
                "free_corner",
                HOLD[stuck],
                align(from, stuck),
                BURGER_LEFT,
                vec![piece(target)],
            ));
        }
    }
    choices.sort_by_key(|t| {
        (
            t.goal == "free_corner",
            t.moves != BURGER_LEFT && t.moves != BURGER_RIGHT,
            !t.setup.is_empty(),
        )
    });
    choices
}

fn middle(cube: Cube) -> Vec<Trick> {
    let bottom = &EDGES[4..8];
    let mut choices = Vec::new();
    for (to, target) in EDGES[8..].iter().enumerate() {
        if cube.solved(target) {
            continue;
        }
        if let Some(from) = bottom.iter().position(|p| cube.contains(p, target)) {
            // Match the outward sticker to its center first. Keep the Car's
            // initial U separate, even when it cancels the setup turn.
            let (id, front, moves) = if cube.0[bottom[from][1]] == HOLD[to].as_bytes()[1] {
                ("car_left", to, CAR_LEFT)
            } else {
                ("car_right", (to + 1) % 4, CAR_RIGHT)
            };
            choices.push(Trick::new(
                id,
                2,
                "middle_edge",
                HOLD[front],
                align(from, front),
                moves,
                vec![piece(target)],
            ));
        } else {
            let stuck = EDGES[8..]
                .iter()
                .position(|p| cube.contains(p, target))
                .unwrap();
            let from = yellow(cube, bottom, stuck);
            choices.push(Trick::new(
                "free_middle",
                2,
                "free_middle",
                HOLD[stuck],
                align(from, stuck),
                CAR_LEFT,
                vec![piece(target)],
            ));
        }
    }
    choices.sort_by_key(|t| (t.goal == "free_middle", !t.setup.is_empty()));
    choices
}

// A piece stuck outside the working layer guarantees that at least one
// yellow piece remains there. Prefer one already in the right place.
fn yellow<const N: usize>(cube: Cube, bottom: &[[usize; N]], to: usize) -> usize {
    (0..4)
        .map(|i| (i + to) % 4)
        .find(|&i| bottom[i].iter().any(|&p| cube.0[p] == b'D'))
        .unwrap()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn familiar_algorithms_work_from_every_side() {
        let solved = Cube::parse(SOLVED).unwrap();
        for hold in HOLD {
            for (id, moves) in [
                ("burger_right", BURGER_RIGHT),
                ("burger_left", BURGER_LEFT),
                ("burger_triple", BURGER_TRIPLE),
                ("tip_corner", TIP),
                ("car_right", CAR_RIGHT),
                ("car_left", CAR_LEFT),
            ] {
                for setup in ["", "U", "U2", "U'"] {
                    let seq = super::super::translate(hold, &format!("{setup} {moves}"));
                    let mut before = solved;
                    for mv in seq.split_ascii_whitespace().rev() {
                        for _ in 0..3 {
                            before.turn(mv);
                        }
                    }
                    let choices = options(before);
                    assert!(
                        choices.iter().any(|t| t.id == id
                            && t.hold == hold
                            && t.setup == setup
                            && t.moves == moves),
                        "{hold} {setup} {id}: {choices:?}"
                    );
                    assert_eq!(before.after(&seq).0, solved.0);
                }
            }
        }
    }

    fn check_targets<const N: usize>(
        cube: Cube,
        choices: &[Trick],
        slots: &[[usize; N]],
        bottom: &[[usize; N]],
    ) {
        for slot in slots {
            assert_eq!(
                choices.iter().any(|t| t.pieces.contains(&piece(slot))),
                !cube.solved(slot)
            );
        }
        let available = |c: Cube| {
            bottom
                .iter()
                .filter(|s| slots.iter().any(|p| c.contains(*s, p)))
                .count()
        };
        for t in choices {
            let after = cube.after(&t.sequence());
            assert!(slots.iter().all(|s| !cube.solved(s) || after.solved(s)));
            assert_eq!(t.pieces.len(), 1);
            let slot = slots.iter().find(|s| piece(*s) == t.pieces[0]).unwrap();
            if t.goal.starts_with("free_") {
                assert!(bottom.iter().any(|s| after.contains(s, slot)));
                assert!(available(after) > available(cube));
            } else {
                assert!(after.solved(slot), "{t:?}");
            }
        }
        if choices[0].goal.starts_with("free_") {
            assert!(choices.iter().all(|t| t.goal.starts_with("free_")));
        }
    }

    #[test]
    fn cross_handles_each_position_and_flip() {
        let solved = Cube::parse(SOLVED).unwrap();
        for target in &EDGES[..4] {
            for slot in &EDGES {
                for flip in [false, true] {
                    let mut cube = solved;
                    if target != slot {
                        for k in 0..2 {
                            cube.0.swap(target[k], slot[k]);
                        }
                        // Match edge parity with an unrelated corner swap.
                        for k in 0..3 {
                            cube.0.swap(CORNERS[4][k], CORNERS[5][k]);
                        }
                    }
                    if flip {
                        cube.0.swap(slot[0], slot[1]);
                        let other = if *slot == EDGES[4] {
                            EDGES[5]
                        } else {
                            EDGES[4]
                        };
                        cube.0.swap(other[0], other[1]);
                    }
                    if !cube.solved(target) {
                        check_targets(cube, &options(cube), &EDGES[..4], &EDGES[4..8]);
                    }
                }
            }
        }
    }

    #[test]
    fn every_target_is_offered_and_every_choice_progresses() {
        let solved = Cube::parse(SOLVED).unwrap();
        let multi = options(solved.after("R U"));
        assert_eq!(multi[0].moves, "U'");
        assert_eq!(multi[0].pieces.len(), 1);
        for scramble in [
            "R U",
            "F2 R2 B2 L2",
            "F' D R2 U B' D2 F R L' B L U' F2",
            "F' U F R' U R F2 U' B F R' D U2",
        ] {
            let mut cube = solved.after(scramble);
            // At most an ejection and an insertion per target.
            for _ in 0..24 {
                let choices = options(cube);
                if choices.is_empty() {
                    break;
                }
                match choices[0].stage {
                    0 => check_targets(cube, &choices, &EDGES[..4], &EDGES[4..8]),
                    1 => check_targets(cube, &choices, &CORNERS[..4], &CORNERS[4..]),
                    2 => check_targets(cube, &choices, &EDGES[8..], &EDGES[4..8]),
                    _ => unreachable!(),
                }
                cube = cube.after(&choices[0].sequence());
            }
            assert_eq!(cross_count(cube), 4);
            assert!(CORNERS[..4].iter().all(|p| cube.solved(p)));
            assert!(EDGES[8..].iter().all(|p| cube.solved(p)));
        }
    }
}
