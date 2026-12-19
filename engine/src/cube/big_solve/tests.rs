use super::*;
use crate::cube::big::Big;

/// A repeatable mix of face turns and two-layer turns.
fn mixed(seed: u64, count: usize) -> String {
    let mut s = seed.wrapping_mul(0x9e37_79b9_7f4a_7c15);
    let moves = (0..count).map(|_| {
        s ^= s << 13;
        s ^= s >> 7;
        s ^= s << 17;
        name((s >> 20) as u8 % 36)
    });
    let big = Big::new(5);
    big.apply(&big.solved(), &moves.collect::<Vec<_>>().join(" ")).unwrap()
}

/// Enough to find something.
fn quick() -> [Effort; 1] {
    [Effort { keep: [50, 1000, 1000, 500, 5], nodes: [1, 5, 5, 5, 5], deep: [8, 7, 8, 9] }]
}

/// Solve it and check the route with the general cube.
fn solve(state: &str) -> Vec<Stage> {
    let mut s = Solver::new(state, &quick()).unwrap();
    let mut progress = 0.0;
    while s.advance() {
        assert!(s.progress() >= progress);
        progress = s.progress();
    }
    let route = s.route().unwrap();
    let big = Big::new(5);
    let mut now = state.to_string();
    for (i, stage) in route.iter().enumerate() {
        assert_eq!(stage.kind, if i + 1 == route.len() { "finish" } else { "reduce" });
        // The last stage has nothing but a 3x3 left to solve.
        assert!(stage.kind == "reduce" || stage.moves.iter().all(|m| !m.contains('w')));
        assert!(stage.moves.iter().all(|m| number(m).is_some()));
        now = big.apply(&now, &stage.moves.join(" ")).unwrap();
    }
    assert_eq!(now, big.solved());
    route
}
fn length(route: &[Stage]) -> usize {
    route.iter().map(|s| s.moves.len()).sum()
}

#[test]
fn turn_sets() {
    let g = Geometry::new();
    let count = |f: fn(u8) -> bool| (0..36).filter(|&t| f(t)).count();
    assert_eq!([count(half), count(fourth), count(fifth)], [24, 16, 14]);
    // Phase 5 can use every turn that phase 4 ends with.
    assert!((0..36).all(|t| !fifth(t) || half(t)));
    assert_eq!(number("Rw'"), Some(23));
    assert_eq!(g.turns.len(), 36);
}

#[test]
fn center_patterns() {
    let g = Geometry::new();
    let later: Vec<u8> = (0..36).filter(|&t| fifth(t)).collect();
    // Two sides next to each other can hold a solid half of either colour,
    // any two of four halves, on both remaining pairs of sides.
    assert_eq!(pairs::patterns(&g, &later).len(), 36);
}

/// Each phase's promise, checked on the pieces themselves.
fn reached(g: &Geometry, c: &Candidate, phase: usize) {
    let p = &c.pieces;
    let side = |i: usize| i as u8 / 4;
    for i in 0..24 {
        for colour in [p.x[i], p.t[i]] {
            assert!(phase > 1 || (colour % 3 == 1) == (side(i) % 3 == 1));
            assert!(phase < 2 || colour % 3 == side(i) % 3);
        }
    }
    if phase >= 2 {
        let swaps: usize = (0..24).map(|i| (i..24).filter(|&j| p.w[j] < p.w[i]).count()).sum();
        assert_eq!(swaps % 2, 0);
    }
    if phase >= 3 {
        // Stickers on top and bottom, and right and left ones elsewhere.
        let kind = |i: u8| {
            let (a, b) = (side(i as usize) % 3, side(g.partner[i as usize] as usize) % 3);
            a == 0 || a == 1 && b == 2
        };
        for e in 0..24 {
            let turned = |list: &[u8; 24]| {
                let at = list.iter().position(|&h| h == e).unwrap() as u8;
                kind(at) != kind(e)
            };
            assert_eq!(turned(&p.w), turned(&p.m), "edge {e} in phase {phase}");
        }
    }
    let joined = (0..24).filter(|&i| p.w[i] == p.m[i] && p.w[g.partner[i] as usize] == p.m[g.partner[i] as usize]);
    match phase {
        4 => assert!(joined.filter(|&i| side(i) % 3 == 0 && side(g.partner[i] as usize) % 3 == 1).count() == 4),
        5 => {
            assert_eq!(joined.count(), 24);
            assert!((0..24).all(|i| p.x[i] == side(i) && p.t[i] == side(i)));
        }
        _ => {}
    }
}

#[test]
fn phases_keep_their_promises() {
    let mut s = Solver::new(&mixed(1, 100), &quick()).unwrap();
    s.advance();
    for phase in 1..=5 {
        s.advance();
        assert!(!s.now.is_empty());
        for c in &s.now {
            reached(&s.geometry, c, phase);
        }
    }
}

#[test]
fn random_cubes() {
    for seed in 10..13 {
        let count = length(&solve(&mixed(seed, 100)));
        assert!(count < 85, "{count}");
    }
}

#[test]
fn nearly_solved_cubes() {
    let big = Big::new(5);
    let from = |moves: &str| big.apply(&big.solved(), moves).unwrap();
    for (moves, most) in [
        ("", 0),
        ("R", 1),
        ("Rw2", 1),
        ("Rw U Fw'", 3),
        ("Rw U Fw' D2 Bw L", 6),
        // Like a 3x3 from the start: no need to reduce anything.
        ("R U2 F' L D' B2 R' U F2 L'", 22),
    ] {
        let route = solve(&from(moves));
        assert!(length(&route) <= most, "{moves}: {route:?}");
        assert!(moves.contains('w') || route.len() == 1);
    }
}

#[test]
fn parity() {
    // Two wings of one edge trade places, which no 3x3 turn can undo. They
    // turn over on the way, so both look flipped next to the middle.
    let big = Big::new(5);
    let mut state = big.solved().into_bytes();
    for col in [1, 3] {
        state[big.at(0, 4, col)] = b'F';
        state[big.at(2, 0, col)] = b'U';
    }
    let state = String::from_utf8(state).unwrap();
    assert!(problems(&state).is_empty());
    for moves in ["", "R U2 F' L D' B2"] {
        assert!(length(&solve(&big.apply(&state, moves).unwrap())) < 85);
    }
}

#[test]
fn bad_input() {
    let big = Big::new(5);
    let solved = big.solved();
    let mut twisted = solved.clone().into_bytes();
    let corner = [big.at(0, 4, 4), big.at(1, 0, 0), big.at(2, 0, 4)];
    (twisted[corner[0]], twisted[corner[1]], twisted[corner[2]]) = (b'F', b'U', b'R');
    let mut centers = solved.clone().into_bytes();
    centers[big.at(0, 1, 1)] = b'R';
    let text = |b: Vec<u8>| String::from_utf8(b).unwrap();
    for state in ["", "U", SOLVED, &Big::new(7).solved(), &solved.replace('U', "?"), &"é".repeat(75), &text(twisted), &text(centers)] {
        assert!(Solver::new(state, &ROUNDS).is_none(), "{state}");
    }
}

#[test]
fn turns_merge_where_stages_meet() {
    let turns = |s: &str| s.split_whitespace().map(|m| number(m).unwrap()).collect::<Vec<_>>();
    let mut stages = [turns("Uw R L"), turns("R' F"), turns("F' L' Uw' D")];
    tidy(&mut stages);
    assert_eq!(stages, [vec![], vec![], turns("D")]);
    let mut stages = [turns("U Rw"), turns("R L2 Rw"), turns("F")];
    tidy(&mut stages);
    assert_eq!(stages, [turns("U Rw2"), turns("R L2"), turns("F")]);
}

#[test]
fn last_phase_measures_solved() {
    let g = Geometry::new();
    let turns: Vec<u8> = (0..36).filter(|&t| fifth(t)).collect();
    let table = pairs::Fifth::new(&g, &turns, 8);
    let solved = g.parse(&g.big.solved());
    assert_eq!(table.root(&solved).far, 0);
    for &t in &turns {

        let p = g.turn(&solved, t);
        let next = table.root(&p);
        assert_eq!(next.far, (t >= 18) as u8, "{}", name(t));
    }
}
