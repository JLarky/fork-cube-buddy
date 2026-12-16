//! Single threaded WASM ABI. Each worker has its own instance. JS writes up to
//! 1 MiB to input(), then reads a JSON response before issuing another call.
use crate::{cube, vision};
use serde::Serialize;
use std::cell::RefCell;

thread_local! {
    static INPUT: RefCell<Vec<u8>> = RefCell::new(vec![0; 1024 * 1024]);
    static OUTPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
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
            "two" => respond(cube::two::solve(state, args[2])),
            "rotations" => respond(cube::two::rotations(state)),
            _ => respond(None::<()>),
        }
    })
}
