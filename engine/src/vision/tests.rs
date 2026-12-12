use super::*;
use crate::cube::{apply, SOLVED};

fn classify(scan: &[Rgb]) -> String {
    let a = assemble(scan, b"BUUFUU");
    if a.alternatives == 1 {
        a.state
    } else {
        String::new()
    }
}

fn detect(rgba: &[u8], w: usize, h: usize) -> Option<Detection> {
    detect_all(rgba, w, h).into_iter().next()
}

const COLORS: [Rgb; 6] = [
    [247, 241, 238],
    [225, 21, 28],
    [5, 194, 110],
    [252, 216, 39],
    [251, 114, 13],
    [22, 101, 236],
];

fn samples(state: &str) -> Vec<Rgb> {
    state
        .bytes()
        .map(|b| COLORS[b"URFDLB".iter().position(|&x| x == b).unwrap()])
        .collect()
}

#[test]
fn classify_exposure_and_red_wraparound() {
    let state = apply(SOLVED, "R U F2 L' B D' B2 R F U");
    let mut scan = samples(&state);
    for (i, p) in scan.iter_mut().enumerate() {
        let v = 0.6 + (i / 9) as f32 * 0.08;
        *p = p.map(|x| (x as f32 * v) as u8);
        p[1] += (i % 7 * 2) as u8;
    }
    assert_eq!(classify(&scan), state);
}

#[test]
fn recover_borderline_red_orange_even_if_counts_match() {
    let mut scan = samples(SOLVED);
    scan[9] = [232, 63, 13];
    scan[36] = [232, 54, 13];
    assert_eq!(classify(&scan), SOLVED);
}

#[test]
fn two_equally_plausible_legal_states_are_rejected() {
    // Swapping both UR/UL and DR/DL preserves parity. The four ambiguous
    // stickers supply no evidence for choosing either state over the other.
    let mut scan = samples(SOLVED);
    for i in [10, 37, 16, 43] {
        scan[i] = [232, 58, 13];
    }
    assert!(classify(&scan).is_empty());
}

#[test]
fn refuse_weak_or_impossible_scans() {
    assert!(classify(&[]).is_empty());
    assert!(classify(&[[240; 3]; 54]).is_empty());
    let mut scan = samples(SOLVED);
    scan.swap(7, 19); // flipped edge
    assert!(classify(&scan).is_empty());
    scan.swap(7, 19);
    scan[0] = [214, 0, 240];
    assert!(classify(&scan).is_empty());
    scan[0] = COLORS[0];
    scan[13] = COLORS[4];
    assert!(classify(&scan).is_empty());
}

const N: usize = 360;

fn image(mut at: impl FnMut(f32, f32) -> Rgb) -> Vec<u8> {
    let mut data = Vec::with_capacity(N * N * 4);
    for y in 0..N {
        for x in 0..N {
            data.extend(at(x as f32, y as f32));
            data.push(255);
        }
    }
    data
}

#[test]
fn refuse_non_cubes() {
    assert!(detect(&[], N, N).is_none());
    assert!(detect(&[0; 16], usize::MAX, usize::MAX).is_none());
    let mut random = 1u32;
    for data in [
        image(|_, _| [222; 3]),
        image(|x, y| [(x * 0.6) as u8, (y * 0.6) as u8, 154]),
        image(|x, _| if x as i32 % 91 < 8 { [12; 3] } else { [252; 3] }),
        image(|_, _| {
            random = random.wrapping_mul(1664525).wrapping_add(1013904223);
            [(random >> 24) as u8; 3]
        }),
        image(|_, _| {
            std::array::from_fn(|_| {
                random = random.wrapping_mul(1664525).wrapping_add(1013904223);
                174 + ((random >> 24) as u8 % 48)
            })
        }),
    ] {
        assert!(detect(&data, N, N).is_none());
    }
}

#[test]
fn rounded_faces_with_offset_roll_perspective_and_glare() {
    let mixed = std::array::from_fn(|i| COLORS[i % 6]);
    for (roll, pitch, gap, colors) in [
        (0.13f32, 87.0, 0.01, mixed),
        (-0.07, 73.0, 0.01, [COLORS[2]; 9]),
        (0.02, 89.0, 0.07, mixed),
        (-0.14, 78.0, 0.05, [COLORS[0]; 9]),
    ] {
        let (s, c) = roll.sin_cos();
        let coords = |x: f32, y: f32| {
            let (x, y) = ((x - 190.0) / pitch, (y - 168.0) / pitch);
            let depth = 1.0 + 0.035 * y;
            ((x * c + y * s) / depth, (y * c - x * s) / depth)
        };
        let mut data = image(|x, y| {
            let (u, v) = coords(x, y);
            if u.abs().max(v.abs()) >= 1.5 {
                return [164, 144, 122];
            }
            let dx = (u - u.round()).abs();
            let dy = (v - v.round()).abs();
            if (dx - 0.32).max(0.0).hypot((dy - 0.32).max(0.0)) > 0.18 - gap {
                return [22; 3];
            }
            if dx.hypot(dy) < 0.11 {
                return [255; 3];
            }
            colors[(4.0 + u.round() + 3.0 * v.round()) as usize]
        });
        // Mimic camera blur and a small amount of sensor noise.
        for step in [4, N * 4] {
            let raw = data.clone();
            for i in 2 * step..raw.len() - 2 * step {
                let sum: u16 = (0..5)
                    .map(|k| u16::from(raw[i + k * step - 2 * step]))
                    .sum();
                data[i] = (sum / 5) as u8;
            }
        }
        let mut seed = 1u32;
        for pixel in &mut data {
            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
            *pixel = pixel.saturating_add_signed(((seed >> 24) % 15) as i8 - 7);
        }
        let detection = detect(&data, N, N).unwrap_or_else(|| panic!("roll={roll}"));
        assert!(detection.confidence >= 0.68, "{detection:?}");
        for (color, expected) in detection.colors.into_iter().zip(colors) {
            assert!(difference(color, expected) <= 6);
        }
        for (i, [x, y]) in detection.points.into_iter().enumerate() {
            let (u, v) = coords(x, y);
            let error = (u + 1.0 - (i % 3) as f32).hypot(v + 1.0 - (i / 3) as f32);
            assert!(error < 0.19, "roll={roll} error={error} {detection:?}");
        }
    }
}
