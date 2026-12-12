use super::*;

#[test]
fn turns_and_inverses() {
    assert!(valid(SOLVED));
    assert!(solve(SOLVED).is_empty());
    for &face in FACES {
        let turn = (face as char).to_string();
        let once = apply(SOLVED, &turn);
        assert_ne!(once, SOLVED);
        assert!(valid(&once));
        assert_eq!(apply(&once, &format!("{turn}'")), SOLVED);
        assert_eq!(apply(&once, &turn), apply(SOLVED, &format!("{turn}2")));
        assert_eq!(
            apply(SOLVED, &format!("{turn} {turn} {turn} {turn}")),
            SOLVED
        );
        assert_eq!(solve(&once).len(), 1);
    }
    assert_eq!(apply(SOLVED, &"R U R' U' ".repeat(6)), SOLVED);
    assert_eq!(
        apply(SOLVED, "R"),
        "UUFUUFUUFRRRRRRRRRFFDFFDFFDDDBDDBDDBLLLLLLLLLUBBUBBUBB"
    );
    assert_eq!(
        apply(SOLVED, "F"),
        "UUUUUULLLURRURRURRFFFFFFFFFRRRDDDDDDLLDLLDLLDBBBBBBBBB"
    );
}

#[test]
fn prefer_more_cross_edges_at_equal_depth() {
    let lessons = solve(&apply(SOLVED, "R U"));
    let moves: Vec<_> = lessons.iter().map(|l| l.moves.as_str()).collect();
    assert_eq!(moves, ["U'", "R'"]);
}

fn changed(mut f: impl FnMut(&mut [u8])) -> String {
    let mut bytes = HOME.to_vec();
    f(&mut bytes);
    String::from_utf8(bytes).unwrap()
}

#[test]
fn rejects_unreachable_states() {
    for bad in [
        "",
        "UUU",
        &"?".repeat(54),
        &"ü".repeat(27),
        &SOLVED.repeat(2),
    ] {
        assert!(!valid(bad));
    }
    assert!(!valid(&changed(|s| s.swap(4, 13)))); // centers
    assert!(!valid(&changed(|s| s[7] = b'?')));
    assert!(!valid(&changed(|s| s.swap(19, 52)))); // duplicate UB and DF
    assert!(!valid(&changed(|s| s.swap(19, 10)))); // odd edge swap
    assert!(!valid(&changed(|s| {
        s.swap(9, 45);
        s.swap(20, 11)
    }))); // odd corner swap
    assert!(!valid(&changed(|s| s.swap(9, 20)))); // mirrored corner
    for [a, b] in EDGES {
        assert!(!valid(&changed(|s| s.swap(a, b))));
    }
    for [a, b, c] in CORNERS {
        assert!(!valid(&changed(|s| {
            s.swap(a, b);
            s.swap(b, c)
        })));
    }
    assert!(valid(&changed(|s| {
        s.swap(7, 19);
        s.swap(5, 10)
    })));
}

fn check_lessons(state: &str) {
    assert!(valid(state), "{state}");
    let lessons = solve(state);
    let mut current = state.to_owned();
    let mut stage = 0;
    for lesson in &lessons {
        assert!((stage..=6).contains(&lesson.stage));
        stage = lesson.stage;
        assert!(!lesson.moves.is_empty());
        for mv in lesson.moves.split(' ') {
            assert!(FACES.contains(&mv.as_bytes()[0]));
            assert!(matches!(&mv[1..], "" | "'" | "2"));
        }
        let before = Cube::parse(&current).unwrap();
        current = apply(&current, &lesson.moves);
        assert!(valid(&current));
        let after = Cube::parse(&current).unwrap();

        // The highlight must identify the actual piece moved into place
        // (or down into the working layer), not the slot it started in.
        let target: Vec<_> = lesson
            .piece
            .bytes()
            .map(|c| HOME.iter().position(|&s| s == c).unwrap())
            .collect();
        let inserted = |slot: &[usize]| {
            after.contains(slot, &target) && after.solved(slot) && !before.solved(slot)
        };
        match (stage, lesson.goal.as_str(), target.len()) {
            (0, "white_edge", 2) => assert!(EDGES[..4].iter().any(|s| inserted(s))),
            (1, "white_corner", 3) => assert!(CORNERS[..4].iter().any(|s| inserted(s))),
            (2, "middle_edge", 2) => assert!(EDGES[8..].iter().any(|s| inserted(s))),
            (1, "free_corner", 3) => {
                assert!(CORNERS[4..].iter().any(|s| after.contains(s, &target)))
            }
            (2, "free_middle", 2) => {
                assert!(EDGES[4..8].iter().any(|s| after.contains(s, &target)))
            }
            (3, "yellow_cross", 0) | (4, "yellow_edges", 0) | (5, "yellow_positions", 0) => (),
            (6, "yellow_twist", 3) => {
                assert!(after.contains(&CORNERS[7], &target));
                assert_eq!(after.0[CORNERS[7][0]], b'D');
            }
            (6, "finish", 0) => assert_eq!(current, SOLVED),
            _ => panic!("Unexpected lesson: {lesson:?}"),
        }
        // Only the final twist sequence may temporarily disturb earlier work.
        if stage < 6 {
            for (layer, slots) in [(0, &EDGES[..4]), (2, &EDGES[8..])] {
                for slot in slots {
                    if stage > layer || (stage == layer && before.solved(slot)) {
                        assert!(after.solved(slot));
                    }
                }
            }
            for slot in &CORNERS[..4] {
                if stage > 1 || (stage == 1 && before.solved(slot)) {
                    assert!(after.solved(slot));
                }
            }
            if stage > 3 {
                assert!(EDGES[4..8].iter().all(|p| after.0[p[0]] == b'D'));
            }
            if stage > 4 {
                assert!(EDGES[4..8].iter().all(|p| after.solved(p)));
            }
        }
    }
    assert_eq!(current, SOLVED, "{state}: {lessons:?}");
}

#[test]
fn last_layer_cases() {
    // All 24 permutations: put the same permutation on edges and corners
    // to maintain parity, and try all eight legal edge flip patterns.
    for a in 0..4 {
        for b in 0..3 {
            for c in 0..2 {
                let mut perm = [0, 1, 2, 3];
                perm.swap(a, 3);
                perm.swap(b, 2);
                perm.swap(c, 1);
                for mask in (0u8..16).filter(|m| m.count_ones() % 2 == 0) {
                    let state = changed(|s| {
                        for (i, &from) in perm.iter().enumerate() {
                            let flip = (mask as usize >> i) & 1;
                            for k in 0..2 {
                                s[EDGES[4 + i][k]] = HOME[EDGES[4 + from][k ^ flip]];
                            }
                            for k in 0..3 {
                                s[CORNERS[4 + i][k]] = HOME[CORNERS[4 + from][k]];
                            }
                        }
                    });
                    check_lessons(&state);
                }
            }
        }
    }
    // All 27 possible final twists, including four twisted corners.
    for mut n in 0..27 {
        let state = changed(|s| {
            let mut sum = 0;
            for (i, slot) in CORNERS[4..].iter().enumerate() {
                let twist = if i < 3 { n % 3 } else { (9 - sum) % 3 };
                n /= 3;
                sum += twist;
                for k in 0..3 {
                    s[slot[k]] = HOME[slot[(k + twist) % 3]];
                }
            }
        });
        check_lessons(&state);
    }
}

#[test]
fn random_scrambles() {
    let mut seed = 0xa730fe54u32;
    let mut next = || {
        seed ^= seed << 13;
        seed ^= seed >> 17;
        seed ^= seed << 5;
        seed as usize
    };
    for _ in 0..if cfg!(debug_assertions) { 300 } else { 5000 } {
        let mut moves = String::new();
        for _ in 0..32 {
            moves.push(FACES[next() % 6] as char);
            moves.push_str([" ", "' ", "2 "][next() % 3]);
        }
        check_lessons(&apply(SOLVED, &moves));
    }
}

#[test]
fn short_routes() {
    assert!(fast("invalid", SOLVED, 22).is_none());
    assert!(fast(SOLVED, "invalid", 22).is_none());
    assert_eq!(fast(SOLVED, SOLVED, 22).as_deref(), Some(""));
    for goal in [SOLVED, &apply(SOLVED, "R U2 B L' F D2 R'")] {
        for &f in FACES {
            for suffix in ["", "'", "2"] {
                let start = apply(goal, &format!("{}{suffix}", f as char));
                let path = fast(&start, goal, 22).unwrap();
                assert_eq!(path.split_whitespace().count(), 1);
                assert_eq!(apply(&start, &path), goal);
            }
        }
        let mut start = goal.to_owned();
        for _ in 0..50 {
            start = apply(&start, "L2 U' R B' L U2 D F2 R U' L2 B D2");
            let path = fast(&start, goal, 20).unwrap();
            assert!(path.split_whitespace().count() <= 20);
            assert_eq!(apply(&start, &path), goal);
        }
    }
}

#[test]
fn optimal_agrees_with_breadth_first_search() {
    // Independent ground truth: full sticker states, all 18 turns, no pruning.
    let mut seen = std::collections::HashSet::from([SOLVED.to_owned()]);
    let mut frontier = vec![SOLVED.to_owned()];
    for (depth, expected) in [(1, 18), (2, 243), (3, 3240)] {
        let mut next = Vec::new();
        for state in frontier {
            for &f in FACES {
                for suffix in ["", "'", "2"] {
                    let child = apply(&state, &format!("{}{suffix}", f as char));
                    if seen.insert(child.clone()) {
                        let path = optimal(&child, SOLVED, depth).unwrap();
                        assert_eq!(path.split_whitespace().count(), depth as usize);
                        assert_eq!(apply(&child, &path), SOLVED);
                        next.push(child);
                    }
                }
            }
        }
        assert_eq!(next.len(), expected);
        frontier = next;
    }
}

#[test]
fn optimal_routes_to_any_goal() {
    assert!(optimal("invalid", SOLVED, 8).is_none());
    assert!(optimal(SOLVED, "invalid", 8).is_none());
    assert_eq!(optimal(SOLVED, SOLVED, 0).as_deref(), Some(""));
    for goal in [SOLVED, &apply(SOLVED, "R U2 B L' F D2 R'")] {
        for (scramble, depth) in [
            ("R L R'", 1),
            ("F' U F2 U2 D2", 5),
            ("D R' U B2 D' B2 U' D", 6),
            ("D' L F L' F' U B2 R", 8),
            ("R B' L U2 D F2 R U' L2 B D2", 11),
        ] {
            let start = apply(goal, scramble);
            assert!(optimal(&start, goal, depth - 1).is_none());
            let path = optimal(&start, goal, 20).unwrap();
            assert_eq!(path.split_whitespace().count(), depth as usize);
            assert_eq!(apply(&start, &path), goal);
        }
    }
}
