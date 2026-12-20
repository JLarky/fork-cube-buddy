//! Single threaded WASM ABI. Each worker has its own instance. JS writes up to
//! 1 MiB to input(), then reads a JSON response before issuing another call.
use crate::{cube, vision};
use serde::Serialize;
use std::cell::RefCell;

thread_local! {
    static INPUT: RefCell<Vec<u8>> = RefCell::new(vec![0; 1024 * 1024]);
    static SOLVER: RefCell<Option<cube::big_solve::Solver>> = const { RefCell::new(None) };
    static OUTPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

#[derive(Serialize)]
struct BigStep {
    more: bool,
    progress: f64,
    stages: Option<Vec<cube::big_solve::Stage>>,
}

#[no_mangle]
pub extern "C" fn input() -> *mut u8 {
    INPUT.with_borrow_mut(|b| b.as_mut_ptr())
}

#[no_mangle]
pub extern "C" fn output_len() -> usize {
    OUTPUT.with_borrow(Vec::len)
}

fn respond(data: impl Serialize) -> *const u8 {
    OUTPUT.with_borrow_mut(|buf| {
        buf.clear();
        serde_json::to_writer(&mut *buf, &data).unwrap();
        buf.as_ptr()
    })
}

#[no_mangle]
pub extern "C" fn detect_all(size: usize, live: bool) -> *const u8 {
    INPUT.with_borrow(|buf| respond(vision::detect(&buf[..size * size * 4], size, size, live)))
}

#[no_mangle]
pub extern "C" fn detect_corner(size: usize) -> *const u8 {
    INPUT.with_borrow(|buf| respond(vision::detect2(&buf[..size * size * 4], size, size)))
}

#[no_mangle]
pub extern "C" fn detect_big(size: usize, n: usize) -> *const u8 {
    INPUT.with_borrow(|buf| respond(vision::detect_big(&buf[..size * size * 4], size, size, n)))
}

#[no_mangle]
pub extern "C" fn tile_size(size: usize) -> f32 {
    INPUT.with_borrow(|buf| vision::tile_size(&buf[..size * size * 4], size, size))
}

/// Six sides of n×n samples (3 bytes each), then six bytes naming the
/// neighbour above each picture.
#[no_mangle]
pub extern "C" fn assemble_big(n: usize) -> *const u8 {
    INPUT.with_borrow(|buf| {
        let count = 6 * n * n * 3;
        if n > 9 || count + 6 > buf.len() {
            return respond(None::<()>);
        }
        respond(vision::assemble_big(
            n,
            buf[..count].as_chunks::<3>().0,
            &buf[count..count + 6],
        ))
    })
}

#[no_mangle]
pub extern "C" fn assemble() -> *const u8 {
    INPUT.with_borrow(|buf| {
        respond(vision::assemble(
            buf[..162].as_chunks::<3>().0,
            &buf[162..168],
        ))
    })
}

#[no_mangle]
pub extern "C" fn command(len: usize) -> *const u8 {
    INPUT.with_borrow(|buf| {
        let args: Vec<&str> = serde_json::from_slice(&buf[..len]).unwrap();
        let state = args[1];
        match args[0] {
            "apply" => respond(cube::apply(state, args[2])),
            "fast" => respond(cube::fast(state, args[2], args[3].parse().unwrap_or(21))),
            "optimal" => respond(cube::optimal(state, args[2], args[3].parse().unwrap_or(0))),
            "solve" if cube::valid(state) => respond(cube::solve(state)),
            "tricks" if cube::valid(state) => respond(cube::tricks::tricks(state)),
            "guided" if args.len() == 5 && cube::valid(state) => {
                respond(cube::tricks::guided(state, args[2], args[3], args[4]))
            }
            "suggest" if cube::valid(state) => respond(cube::tricks::suggest(state)),
            "valid" => respond(cube::valid(state)),
            "big_problems" => respond(cube::big::problems(state)),
            "big_apply" => {
                let n = (state.len() / 6).isqrt();
                respond(if (2..=9).contains(&n) { cube::big::Big::new(n).apply(state, args[2]) } else { None })
            }
            // Start a 5x5 search, then call big_step until `more` is false.
            "big_start" => {
                let solver = cube::big_solve::Solver::new(state, &cube::big_solve::ROUNDS);
                let legal = solver.is_some();
                SOLVER.set(solver);
                respond(legal)
            }
            "big_step" => SOLVER.with_borrow_mut(|solver| {
                let Some(solver) = solver else { return respond(None::<()>) };
                let more = solver.advance();
                let progress = if more { solver.progress() } else { 1.0 };
                respond(BigStep { more, progress, stages: solver.route() })
            }),
            "two" => respond(cube::two::solve(state, args[2])),
            "rotations" => respond(cube::two::rotations(state)),
            _ => respond(None::<()>),
        }
    })
}
