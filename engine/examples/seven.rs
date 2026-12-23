// Read URFDLB states on stdin and print elapsed seconds and moves for replay.
use cube_buddy::cube::big_solve::Seven;
use std::time::Instant;

fn main() {
    for line in std::io::stdin().lines() {
        let state = line.unwrap();
        let start = Instant::now();
        let mut solver = Seven::new(&state).unwrap();
        let mut prior = 0.0;
        while solver.advance() {
            let progress = solver.progress();
            assert!((prior..=1.0).contains(&progress));
            prior = progress;
        }
        let moves: Vec<_> = solver.route().unwrap().into_iter().flat_map(|s| s.moves).collect();
        println!("{:.4} {}", start.elapsed().as_secs_f64(), moves.join(" "));
    }
}
