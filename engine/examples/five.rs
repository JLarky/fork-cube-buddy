// Solve seeded random 5x5 cubes (200 random moves each, or fewer) and report route
// lengths and times: after the first route, the first round and the end.
// With STATES=1, only print the cubes (to solve them elsewhere).
// cargo run --release --example five -- [cubes] [first seed] [moves]
use cube_buddy::cube::big::{Big, FACES};
use cube_buddy::cube::big_solve::{Solver, ROUNDS};
use std::time::Instant;

fn scramble(seed: u64, count: u64) -> String {
    let mut s = seed.wrapping_mul(0x9e37_79b9_7f4a_7c15);
    let mut random = |n: u64| {
        s ^= s << 13;
        s ^= s >> 7;
        s ^= s << 17;
        ((s >> 20) % n) as usize
    };
    let mut turn = || {
        let face = FACES[random(6)] as char;
        format!("{face}{}{}", ["", "w"][random(2)], ["", "2", "'"][random(3)])
    };
    let moves: Vec<String> = (0..count).map(|_| turn()).collect();
    let big = Big::new(5);
    big.apply(&big.solved(), &moves.join(" ")).unwrap()
}

fn main() {
    let mut args = std::env::args().skip(1).map(|a| a.parse::<u64>().unwrap());
    let (count, seed) = (args.next().unwrap_or(50), args.next().unwrap_or(1));
    let moves = args.next().unwrap_or(200);
    // Length and seconds for each cube at each of the three moments.
    let mut all = [vec![], vec![], vec![]];
    for seed in seed..seed + count {
        let state = scramble(seed, moves);
        if std::env::var_os("STATES").is_some() {
            println!("{state}");
            continue;
        }
        let start = Instant::now();
        let mut solver = Solver::new(&state, &ROUNDS).unwrap();
        let mut length = None;
        loop {
            let (had, early) = (length, solver.progress() < 0.3);
            let more = solver.advance();
            let now = start.elapsed().as_secs_f64();
            length = solver.route().map(|r| r.iter().map(|s| s.moves.len()).sum::<usize>());
            // The first round ends at 30%.
            let moments = [had.is_none() && length.is_some(), early && (!more || solver.progress() >= 0.3), !more];
            for (list, _) in all.iter_mut().zip(moments).filter(|(_, hit)| *hit) {
                list.push((length.unwrap(), now));
            }
            if !more {
                break;
            }
        }
        let parts: Vec<usize> = solver.route().unwrap().iter().map(|s| s.moves.len()).collect();
        let [a, b, c] = [0, 1, 2].map(|i| *all[i].last().unwrap());
        println!("{seed}: {} at {:.1}s, {} at {:.1}s, {} at {:.1}s {parts:?}", a.0, a.1, b.0, b.1, c.0, c.1);
    }
    if all[0].is_empty() {
        return;
    }
    for (name, list) in ["first route", "first round", "end"].iter().zip(&all) {
        let n = list.len() as f64;
        let lengths = || list.iter().map(|r| r.0);
        println!(
            "{name}: average {:.2} turns, {} to {}, after {:.2}s, at most {:.2}s ({n} cubes)",
            lengths().sum::<usize>() as f64 / n,
            lengths().min().unwrap(),
            lengths().max().unwrap(),
            list.iter().map(|r| r.1).sum::<f64>() / n,
            list.iter().map(|r| r.1).fold(0.0, f64::max),
        );
    }
}
