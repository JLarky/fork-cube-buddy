# Blood engine

This engine builds cube solving, teaching, scanning, and assembly into WebAssembly.
`src/engine.blood` exports `input`, `output_len`, `command`, `detect_all`,
`detect_corner`, `detect_big`, `tile_size`, `assemble`, and `assemble_big`.
The `createEngine` wrapper in `../src/engine.ts` provides `valid`, `bigProblems`,
`bigApply`, `fast`, `optimal`, `solve`, `tricks`, `guided`, `suggest`, `apply`,
`two`, `bigStart`, `bigStep`, `rotations`, `assemble`, `assembleBig`, `detectBig`,
`tileSize`, `detectCorner`, and `detectAll`.

JavaScript writes command JSON or image bytes into the input buffer returned by
`input()`. A command takes the JSON byte length. Each call returns a pointer to
its result; `output_len()` gives the result byte length. Make fresh memory views
after each call. A view becomes invalid if WebAssembly memory grows.

Blood has no global variables. `store.c` owns the input and output buffers and
the slots for tables and the paused 5x5 or 7x7 search. Those values must survive
between calls. A paused search stays a Blood value behind a handle from `std.hot`;
`store.c` only remembers the handle.

Indices are `u64`. A checked 64-bit multiply is slow on wasm32. Hot functions
can use `@overflow(wrap)` when the range is proven; add a comment that states
the bound.

## Source files

| File | Purpose |
| --- | --- |
| `src/assemble.blood` | Assembles six 3x3 scans into a legal cube state. |
| `src/assemble_big.blood` | Assembles scans of an odd big cube. |
| `src/assemble_tests.blood` | Tests 3x3 assembly and its uncertain colors. |
| `src/big.blood` | Validates big cube states and dispatches big cube commands. |
| `src/big_beam.blood` | Searches with a limited number of best states. |
| `src/big_beam_tests.blood` | Tests that search against recorded results. |
| `src/big_centers.blood` | Searches center pieces and their orientations. |
| `src/big_hold.blood` | Saves and resumes big cube searches between calls. |
| `src/big_layers.blood` | Joins and shortens turns of neighbouring layers. |
| `src/big_model.blood` | Models big cube stickers, moves, pieces, and tables. |
| `src/big_obliques.blood` | Pairs the off-center pieces of a 7x7. |
| `src/big_obliques_tests.blood` | Tests the pairing and joined turns. |
| `src/big_pairs.blood` | Searches edge pairing phases. |
| `src/big_select.blood` | Picks the best states in a fixed order. |
| `src/big_select_tests.blood` | Tests that order. |
| `src/big_seven.blood` | Runs the stages of the 7x7 solver. |
| `src/big_seven_tests.blood` | Solves whole 7x7 cubes. |
| `src/big_solve.blood` | Searches and steps 5x5 reductions. |
| `src/big_tests.blood` | Tests big cube moves, checks, and search phases. |
| `src/classify.blood` | Scores sticker colors and finds suspect centers. |
| `src/classify_tests.blood` | Tests color scoring and center checks. |
| `src/cube.blood` | Models, validates, and turns a 3x3 cube. |
| `src/cube_tests.blood` | Tests cube moves and state checks. |
| `src/engine.blood` | Exposes the WebAssembly API and routes requests. |
| `src/fast.blood` | Finds short paths between cube states. |
| `src/json.blood` | Reads command strings and writes JSON results. |
| `src/json_tests.blood` | Tests JSON parsing and output. |
| `src/lattice.blood` | Fits and orders grids found in camera images. |
| `src/lattice_big.blood` | Finds grids on big cube faces. |
| `src/lattice_evidence.blood` | Samples pixels and scores grid evidence. |
| `src/lattice_live.blood` | Finds partial cube views for live coaching. |
| `src/lattice_math.blood` | Provides scanner math with matching float results. |
| `src/lattice_regions.blood` | Finds image regions and sticker candidates. |
| `src/lattice_sort.blood` | Sorts scanner results in reference order. |
| `src/lattice_two.blood` | Finds corners and stickers for 2x2 views. |
| `src/lessons.blood` | Builds the seven beginner lesson stages. |
| `src/min2phase.blood` | Implements the two-phase 3x3 solver. |
| `src/optimal.blood` | Searches for short optimal 3x3 solutions. |
| `src/state.blood` | Borrows persistent C-owned table slots. |
| `src/tricks.blood` | Builds and formats beginner solving tricks. |
| `src/tricks_first.blood` | Finds first-layer tricks. |
| `src/tricks_last.blood` | Finds last-layer tricks. |
| `src/two.blood` | Solves 2x2 cubes and cube rotations. |
| `src/vision.blood` | Exposes scan functions for camera images. |
| `src/vision_tests.blood` | Tests image scans and sorting. |
| `store.c` | Holds buffers and state blocks across WebAssembly calls. |

## Build and compare

Run `npm run wasm` to build the app's engine. Run `npm test` to run Blood,
Node, and browser tests. `tests/engine-answers.test.mjs` checks recorded answers.
The recorded answers came from the earlier Rust engine.

For profiling, build with `blood build --symbols` and run Node with
`node --cpu-prof`. Compare builds with
`node compare.mjs old.wasm new.wasm [area] [seed]`.
