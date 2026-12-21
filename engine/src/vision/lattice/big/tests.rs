use super::*;

const N: usize = 480;
const PALETTE: [Rgb; 6] = [
    [239, 239, 231],
    [211, 25, 31],
    [15, 188, 89],
    [246, 209, 29],
    [247, 105, 14],
    [19, 82, 219],
];

#[derive(Clone, Copy)]
struct Scene {
    n: usize,
    center: V,
    pitch: f32,
    yaw: f32,
    tilt: f32,
    roll: f32,
    distance: f32,
    sides: usize,
    stickerless: bool,
    seed: u32,
    // Palette index of every tile of the first sides, row-major, instead
    // of pseudo-random colours.
    tiles: Option<&'static [usize]>,
    // Width of the outer rows.
    outer: f32,
    // Fingers over the edges.
    fingers: bool,
    // Lamp light on all sides but the first: white looks beige.
    warm: bool,
}

impl Scene {
    // A scrambled-looking colour per tile; neighbours match now and then.
    fn color(&self, k: usize, i: usize) -> usize {
        let k0 = k * self.n * self.n;
        if let Some(&tile) = self.tiles.and_then(|tiles| tiles.get(k0 + i)) {
            return tile;
        }
        let mut x = (self.seed ^ (k as u32 * 977 + i as u32 * 7919)).wrapping_mul(2654435761);
        x ^= x >> 15;
        (x.wrapping_mul(2246822519) >> 13) as usize % 6
    }

    fn lamp(&self, k: usize) -> [f32; 3] {
        if self.warm && k > 0 { [1., 0.84, 0.67] } else { [1.; 3] }
    }

    fn shade(&self, k: usize, u: f32) -> f32 {
        let h = (self.n as f32 - 1.) * 0.5;
        0.96 - 0.14 * k as f32 + 0.046 * u / h
    }

    // Cast camera rays against up to three orthogonal faces of the cube,
    // in front of a warm, cluttered background, then blur and add noise.
    fn render(&self) -> (Vec<u8>, Vec<Vec<[f32; 2]>>) {
        let n = self.n;
        let l = Lattice::new(n, self.outer);
        let half = l.half();
        let h = (n as f32 - 1.) * 0.5;
        let (s, c) = self.yaw.sin_cos();
        let (t, d) = self.tilt.sin_cos();
        let (sr, cr) = self.roll.sin_cos();
        let axes = [[c, 0., s], [-s * t, d, c * t], [-s * d, -t, c * d]]
            .map(|[x, y, z]| [x * cr - y * sr, x * sr + y * cr, z]);
        let f = self.pitch * self.distance;
        let mut points = vec![];
        for k in 0..self.sides {
            let (a, b, m) = (axes[k], axes[(k + 1) % 3], axes[(k + 2) % 3]);
            points.push(
                (0..n * n)
                    .map(|i| {
                        let V(u, v) = l.cell(i);
                        let q = |axis: usize| a[axis] * u + b[axis] * v - m[axis] * half;
                        let proj = f / (self.distance + q(2));
                        [self.center.0 + q(0) * proj, self.center.1 + q(1) * proj]
                    })
                    .collect(),
            );
        }
        let mut data = Vec::with_capacity(N * N * 4);
        for y in 0..N {
            for x in 0..N {
                let ray = |a: [f32; 3]| {
                    ((x as f32 - self.center.0) * a[0] + (y as f32 - self.center.1) * a[1]) / f + a[2]
                };
                let mut color = match (x / 41 + y / 59) % 4 {
                    1 => [144, 102, 88],
                    2 => [170, 140, 126],
                    _ => [210, 173, 149],
                };
                for k in 0..self.sides {
                    let (a, b, m) = (axes[k], axes[(k + 1) % 3], axes[(k + 2) % 3]);
                    let lambda = (self.distance * m[2] - half) / ray(m);
                    let (u, v) = (
                        lambda * ray(a) - self.distance * a[2],
                        lambda * ray(b) - self.distance * b[2],
                    );
                    if u.abs().max(v.abs()) >= half {
                        continue;
                    }
                    let (cu, cv) = (l.row(u).unwrap(), l.row(v).unwrap());
                    let i = cu + n * cv;
                    // Wider tiles have the same gaps and corners.
                    let off = |t: f32, k: usize| ((t - l.mid(k)).abs() - (l.width(k) - 1.) * 0.5).max(0.);
                    let (dx, dy) = (off(u, cu), off(v, cv));
                    let rgb = PALETTE[self.color(k, i)];
                    let light = self.shade(k, cu as f32 - h);
                    let lamp = self.lamp(k);
                    let tile: Rgb = std::array::from_fn(|c| (rgb[c] as f32 * light * lamp[c]) as u8);
                    color = if self.stickerless {
                        // Tiles butt together: a narrow shaded groove and a
                        // dark dimple where four rounded corners meet.
                        if dx > 0.43 && dy > 0.43 {
                            [34; 3]
                        } else if dx.max(dy) > 0.465 {
                            tile.map(|x| (x as f32 * 0.55) as u8)
                        } else {
                            tile
                        }
                    } else {
                        let r = ((dx - 0.31).max(0.).powi(2) + (dy - 0.31).max(0.).powi(2)).sqrt();
                        if r > 0.165 {
                            [23; 3]
                        } else if (dx - 0.13).powi(2) + (dy - 0.17).powi(2) < 0.0025 && self.color(k + 7, i) == 0 {
                            [255; 3]
                        } else {
                            tile
                        }
                    };
                }
                if self.fingers {
                    // From the left and the bottom, over part of the outer rows.
                    let m = self.pitch * half;
                    for (cx, cy, rx, ry) in [(-1.25, -0.35, 0.5, 0.13), (-1.2, 0.1, 0.42, 0.13), (0.3, 1.3, 0.14, 0.5)] {
                        let (dx, dy) = ((x as f32 - self.center.0) / m - cx, (y as f32 - self.center.1) / m - cy);
                        if (dx / rx).powi(2) + (dy / ry).powi(2) < 1. {
                            color = [205, 150, 125];
                        }
                    }
                }
                data.extend(color);
                data.push(255);
            }
        }
        for d in [4, N * 4] {
            let copy = data.clone();
            for i in d..data.len() - d {
                data[i] = ((copy[i - d] as u16 + copy[i] as u16 + copy[i + d] as u16) / 3) as u8;
            }
        }
        let mut seed = 43u32;
        for x in &mut data {
            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
            *x = x.saturating_add_signed(((seed >> 24) % 15) as i8 - 7);
        }
        (data, points)
    }

    fn detect(&self, size: usize) -> (Vec<BigDetection>, Vec<Vec<[f32; 2]>>) {
        let (data, points) = self.render();
        let frame = Frame {
            rgba: &data,
            width: N,
            height: N,
            side: N as f32,
        };
        (find(&frame, size), points)
    }

    fn verify(&self) {
        self.verify_at_least(self.sides);
    }

    // Every side found must be right. A side seen nearly edge-on may be
    // missed: the scanner gets a better look as the cube turns.
    fn verify_at_least(&self, sides: usize) {
        let n = self.n;
        let started = std::time::Instant::now();
        let (faces, points) = self.detect(n);
        let elapsed = started.elapsed();
        assert!((sides..=self.sides).contains(&faces.len()), "{n}: {} of {} sides", faces.len(), self.sides);
        let mut used = vec![false; self.sides];
        for face in &faces {
            let mut ids: Vec<usize> = (0..n * n).collect();
            let mut best = (f32::INFINITY, 0, ids.clone());
            for _ in 0..4 {
                for (k, expected) in points.iter().enumerate() {
                    let mut error = 0f32;
                    for (i, &j) in ids.iter().enumerate() {
                        let [x, y] = face.points[i];
                        error = error.max((x - expected[j][0]).hypot(y - expected[j][1]) / self.pitch);
                    }
                    if error < best.0 {
                        best = (error, k, ids.clone());
                    }
                }
                // Clockwise, like `rotate` in the app.
                ids = (0..n * n).map(|i| ids[(n - 1 - i % n) * n + i / n]).collect();
            }
            let (error, k, ids) = best;
            assert!((face.outer - self.outer).abs() < 0.12, "{n}: outer {} of {}", face.outer, self.outer);
            assert!(error < 0.2 && !used[k], "{n}: off by {error} pitches");
            used[k] = true;
            let h = (n as f32 - 1.) * 0.5;
            for (i, j) in ids.into_iter().enumerate() {
                let rgb = PALETTE[self.color(k, j)];
                let light = self.shade(k, (j % n) as f32 - h);
                let lamp = self.lamp(k);
                let expected: Rgb = std::array::from_fn(|c| (rgb[c] as f32 * light * lamp[c]) as u8);
                assert!(
                    difference(face.colors[i], expected) < 30,
                    "{n}: tile {j} of side {k}: {:?} expected {expected:?}",
                    face.colors[i]
                );
            }
        }
        eprintln!("{n}x{n}, {} sides: {elapsed:?}", self.sides);
    }
}

const BASE: Scene = Scene {
    n: 5,
    center: V(240., 240.),
    pitch: 52.,
    yaw: 0.12,
    tilt: 0.1,
    roll: 0.3,
    distance: 30.,
    sides: 1,
    stickerless: false,
    seed: 1,
    tiles: None,
    outer: 1.,
    fingers: false,
    warm: false,
};

#[test]
fn one_side_of_a_five_and_a_seven() {
    BASE.verify();
    Scene {
        n: 7,
        pitch: 40.,
        roll: 2.7,
        seed: 2,
        ..BASE
    }
    .verify();
}

#[test]
fn two_and_three_sides() {
    for (n, pitch) in [(5, 34.), (7, 25.)] {
        Scene {
            n,
            pitch,
            yaw: 0.72,
            tilt: 0.05,
            roll: -0.5,
            distance: 26.,
            sides: 2,
            seed: 3,
            ..BASE
        }
        .verify();
        // The 3x3 tests' view of three sides, at the same perspective.
        Scene {
            n,
            pitch: pitch * 0.92,
            yaw: 0.72,
            tilt: 0.61,
            roll: 1.04,
            distance: 10. * n as f32 / 3.,
            sides: 3,
            seed: 4,
            ..BASE
        }
        .verify_at_least(2);
    }
}

// White tiles look beige in lamp light, half a side of them in a pattern.
#[test]
fn two_sides_in_lamp_light() {
    let stripes: Vec<usize> = (0..98)
        .map(|i| if i % 14 < 7 { [1, 0][i % 7 % 2] } else { [2, 0][i % 7 % 2] })
        .collect();
    let tiles: &'static [usize] = Box::leak(stripes.into_boxed_slice());
    for (tiles, seed) in [(Some(tiles), 1), (None, 3), (None, 8)] {
        for outer in [1., 1.4] {
            let pitch = 7. * 25. / (5. + 2. * outer);
            let scene = Scene { n: 7, pitch, yaw: 0.8, tilt: 0.1, roll: -0.5, distance: 24., sides: 2, stickerless: true, outer, seed, warm: true, tiles, ..BASE };
            scene.verify();
        }
    }
    Scene { n: 5, pitch: 34., yaw: 0.72, tilt: 0.05, roll: 0.9, distance: 26., sides: 2, seed: 9, warm: true, ..BASE }.verify();
}

// Beige tiles without a cube's colours around them are wood or stone.
#[test]
fn no_side_in_a_beige_floor() {
    let floor: Vec<usize> = (0..49).map(|i| if i % 11 == 5 { 1 } else { 0 }).collect();
    let tiles: &'static [usize] = Box::leak([vec![0; 49], floor].concat().into_boxed_slice());
    let scene = Scene { n: 7, pitch: 25., yaw: 0.8, tilt: 0.1, distance: 24., sides: 2, stickerless: true, warm: true, tiles: Some(tiles), ..BASE };
    assert!(scene.detect(7).0.len() < 2);
}

#[test]
fn stickerless_tiles() {
    for (n, pitch) in [(5, 48.), (7, 36.)] {
        Scene {
            n,
            pitch,
            stickerless: true,
            seed: 5,
            ..BASE
        }
        .verify();
        Scene {
            n,
            pitch: pitch * 0.7,
            yaw: 0.72,
            tilt: 0.61,
            roll: 0.4,
            distance: 10. * n as f32 / 3.,
            sides: 3,
            stickerless: true,
            seed: 6,
            ..BASE
        }
        .verify_at_least(2);
    }
}

#[test]
fn only_the_right_size() {
    // A 5x5 isn't a 7x7, nor is a 7x7 one or more 5x5s.
    let five = Scene { pitch: 44., ..BASE };
    assert!(five.detect(7).0.is_empty());
    let seven = Scene {
        n: 7,
        pitch: 36.,
        ..BASE
    };
    assert!(seven.detect(5).0.is_empty(), "{:?}", seven.detect(5).0);
}

#[test]
fn wide_outer_rows() {
    for outer in [1., 1.1, 1.25, 1.5, 1.7] {
        for stickerless in [false, true] {
            let scene = Scene {
                n: 7,
                pitch: 7. * 36. / (5. + 2. * outer),
                outer,
                stickerless,
                seed: 7,
                ..BASE
            };
            for roll in [0., 0.4, 1.9, -0.7] {
                Scene { roll, ..scene }.verify();
            }
            Scene { yaw: 0.45, tilt: -0.3, distance: 25., ..scene }.verify();
            Scene { pitch: scene.pitch * 0.72, yaw: 0.72, tilt: 0.61, roll: 1.04, distance: 25., sides: 3, ..scene }
                .verify_at_least(2);
            let covered = Scene { roll: 0., fingers: true, ..scene }.detect(7).0;
            assert_eq!(covered.len(), 1, "{outer}: covered by fingers");
            // A covered edge can hide that it is a little wider.
            assert!((covered[0].outer - outer).abs() < 0.26, "{outer}: {} under fingers", covered[0].outer);
            // The even middle alone is no 5x5.
            assert!(scene.detect(5).0.is_empty(), "{outer}: a 7x7 as a 5x5");
        }
    }
    // Any pose and size from the front.
    for i in 0..60 {
        let some = |k: u32| ((i * 37 + k * 101 + 13) * 7919 % 1000) as f32 / 1000.;
        let outer = 1. + 0.1 * (i % 7) as f32;
        Scene {
            n: 7,
            pitch: 7. * (20. + 18. * some(1)) / (5. + 2. * outer),
            outer,
            seed: i,
            stickerless: i % 2 == 0,
            roll: 6.28 * some(2),
            yaw: some(3) - 0.5,
            tilt: some(4) - 0.5,
            distance: 22. + 12. * some(5),
            ..BASE
        }
        .verify();
    }
}

#[test]
fn repeating_tiles_are_not_faces() {
    let mut rgba = Vec::new();
    for y in 0..N {
        for x in 0..N {
            let color = if x % 45 < 4 || y % 45 < 4 {
                [27; 3]
            } else {
                PALETTE[(x / 45 + y / 45) % 6]
            };
            rgba.extend(color);
            rgba.push(255);
        }
    }
    let frame = Frame {
        rgba: &rgba,
        width: N,
        height: N,
        side: N as f32,
    };
    for n in [5, 7] {
        assert!(find(&frame, n).is_empty());
    }
}

// Draw a scene with each found grid (white dots, a ring on the first tile)
// and the true tile centres (black dots) to $BIG_DUMP/<name>.ppm.
#[cfg(test)]
fn dump(scene: &Scene, size: usize, name: &str) {
    let Ok(dir) = std::env::var("BIG_DUMP") else { return };
    let (mut data, truth) = scene.render();
    let frame = Frame { rgba: &data.clone(), width: N, height: N, side: N as f32 };
    let found = find(&frame, size);
    let mut dot = |x: f32, y: f32, r: i32, rgb: [u8; 3]| {
        for dy in -r..=r {
            for dx in -r..=r {
                let (px, py) = (x as i32 + dx, y as i32 + dy);
                if dx * dx + dy * dy <= r * r && (0..N as i32).contains(&px) && (0..N as i32).contains(&py) {
                    let i = (py as usize * N + px as usize) * 4;
                    data[i..i + 3].copy_from_slice(&rgb);
                }
            }
        }
    };
    for side in &truth {
        for &[x, y] in side {
            dot(x, y, 2, [0; 3]);
        }
    }
    for d in &found {
        for (i, &[x, y]) in d.points.iter().enumerate() {
            dot(x, y, if i == 0 { 5 } else { 3 }, [255; 3]);
        }
        eprintln!("{name}: confidence {}", d.confidence);
    }
    let mut out = format!("P6 {N} {N} 255\n").into_bytes();
    for px in data.chunks(4) {
        out.extend(&px[..3]);
    }
    std::fs::write(format!("{dir}/{name}.ppm"), out).unwrap();
}

#[test]
#[ignore]
fn dump_failures() {
    dump(&Scene { n: 5, pitch: 34., yaw: 0.72, tilt: 0.05, roll: -0.5, distance: 26., sides: 2, seed: 3, ..BASE }, 5, "five-two");
    dump(&Scene { n: 7, pitch: 36. * 0.7, yaw: 0.72, tilt: 0.61, roll: 0.4, distance: 70. / 3., sides: 3, stickerless: true, seed: 6, ..BASE }, 7, "seven-three-stickerless");
    dump(&Scene { n: 7, pitch: 36., ..BASE }, 5, "seven-as-five");
    dump(&Scene { n: 5, pitch: 34. * 0.92, yaw: 0.72, tilt: 0.61, roll: 1.04, distance: 50. / 3., sides: 3, seed: 4, ..BASE }, 5, "five-three");
    dump(&Scene { n: 7, pitch: 25. * 0.92, yaw: 0.72, tilt: 0.61, roll: 1.04, distance: 70. / 3., sides: 3, seed: 4, ..BASE }, 7, "seven-three");
}

// Pictures of all six sides of a scrambled 5x5 and 7x7 for the end-to-end
// test, each side alone at a slight angle and an arbitrary roll, with the
// state they show: BIG_FIXTURES=tests/fixtures/big cargo test -- --ignored
#[test]
#[ignore]
fn write_fixtures() {
    let Ok(dir) = std::env::var("BIG_FIXTURES") else { return };
    use crate::cube::big::{Big, FACES};
    for (n, moves, stickerless) in [
        (5, "Uw2 L Lw' Fw2 D2 Rw' D2 Bw2 F2 R' Lw2 F Fw2 Rw' Uw' D2 F' Fw' Uw2 R Bw' B Fw R2 U' F2", false),
        (7, "3Fw R' B Rw' R' 3Fw2 Lw L' D2 B Bw2 3Rw2 Rw2 Dw' 3Fw Bw' 3Fw Fw2 3Dw' 3Rw' B' 3Rw' Fw' 3Bw", true),
    ] {
        let big = Big::new(n);
        let state = big.apply(&big.solved(), moves).unwrap();
        let out = format!("{dir}/{n}");
        std::fs::create_dir_all(&out).unwrap();
        std::fs::write(format!("{out}/state.txt"), &state).unwrap();
        for f in 0..6 {
            let tiles: Vec<usize> = state.as_bytes()[f * n * n..(f + 1) * n * n]
                .iter()
                .map(|&c| FACES.iter().position(|&x| x == c).unwrap())
                .collect();
            let scene = Scene {
                n,
                center: V(240. + 9. * f as f32, 236. - 5. * f as f32),
                pitch: if n == 5 { 50. } else { 38. },
                yaw: 0.1 + 0.03 * f as f32,
                tilt: 0.12 - 0.04 * f as f32,
                roll: 0.2 + 1.6 * f as f32,
                distance: 30.,
                sides: 1,
                stickerless,
                seed: f as u32,
                tiles: Some(Box::leak(tiles.into_boxed_slice())),
                ..BASE
            };
            assert_eq!(scene.detect(n).0.len(), 1, "{n} side {f}");
            let (data, _) = scene.render();
            let mut ppm = format!("P6 {N} {N} 255\n").into_bytes();
            for px in data.chunks(4) {
                ppm.extend(&px[..3]);
            }
            std::fs::write(format!("{out}/{}.ppm", FACES[f] as char), ppm).unwrap();
        }
    }
}
