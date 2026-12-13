use super::*;

const N: usize = 360;
const PALETTE: [Rgb; 6] = [
    [239, 239, 231],
    [211, 25, 31],
    [15, 188, 89],
    [246, 209, 29],
    [247, 105, 14],
    [19, 82, 219],
];

struct Scene {
    center: V,
    pitch: f32,
    yaw: f32,
    tilt: f32,
    roll: f32,
    distance: f32,
    sides: usize,
    solved: bool,
    gap: f32,
}

impl Scene {
    // Cast camera rays against three orthogonal planes. Include a warm
    // background with clutter, rounded caps, shadows, glare, blur and noise.
    fn render(&self) -> (Vec<u8>, Vec<[[f32; 2]; 9]>) {
        let (s, c) = self.yaw.sin_cos();
        let (t, d) = self.tilt.sin_cos();
        let (sr, cr) = self.roll.sin_cos();
        let axes = [[c, 0., s], [-s * t, d, c * t], [-s * d, -t, c * d]]
            .map(|[x, y, z]| [x * cr - y * sr, x * sr + y * cr, z]);
        let f = self.pitch * self.distance;
        let mut points = vec![];
        for k in 0..self.sides {
            let (a, b, n) = (axes[k], axes[(k + 1) % 3], axes[(k + 2) % 3]);
            points.push(std::array::from_fn(|i| {
                let q = |axis: usize| a[axis] * cell(i).0 + b[axis] * cell(i).1 - n[axis] * 1.5;
                let proj = f / (self.distance + q(2));
                [self.center.0 + q(0) * proj, self.center.1 + q(1) * proj]
            }));
        }
        let mut data = Vec::new();
        for y in 0..N {
            for x in 0..N {
                let ray = |a: [f32; 3]| {
                    ((x as f32 - self.center.0) * a[0] + (y as f32 - self.center.1) * a[1]) / f
                        + a[2]
                };
                let mut color = match (x / 31 + y / 45) % 4 {
                    1 => [144, 102, 88],
                    2 => [170, 140, 126],
                    _ => [210, 173, 149],
                };
                for k in 0..self.sides {
                    let (a, b, n) = (axes[k], axes[(k + 1) % 3], axes[(k + 2) % 3]);
                    let lambda = (self.distance * n[2] - 1.5) / ray(n);
                    let (u, v) = (
                        lambda * ray(a) - self.distance * a[2],
                        lambda * ray(b) - self.distance * b[2],
                    );
                    if u.abs().max(v.abs()) >= 1.5 {
                        continue;
                    }
                    let dx = (u - u.round()).abs();
                    let dy = (v - v.round()).abs();
                    let r = ((dx - 0.31).max(0.).powi(2) + (dy - 0.31).max(0.).powi(2)).sqrt();
                    let i = (4. + u.round() + 3. * v.round()) as usize;
                    let rgb = PALETTE[if self.solved { k } else { (i + 2 * k) % 6 }];
                    let intensity = 0.96 - 0.14 * k as f32 + 0.046 * u;
                    color = if r > 0.19 - self.gap {
                        [23; 3]
                    } else if (dx - 0.13).powi(2) + (dy - 0.17).powi(2) < 0.0025
                        && i.is_multiple_of(4)
                    {
                        [255; 3]
                    } else {
                        rgb.map(|x| (x as f32 * intensity) as u8)
                    };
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

    fn verify(&self) {
        let (data, points) = self.render();
        let frame = Frame {
            rgba: &data,
            width: N,
            height: N,
            side: N as f32,
        };
        let faces = find(&frame);
        assert_eq!(faces.len(), self.sides, "{faces:?} expected {points:?}");
        assert!(faces.windows(2).all(|p| p[0].confidence >= p[1].confidence));
        let mut used = vec![false; self.sides];
        for face in &faces {
            assert!(face.confidence >= 0.65);
            let mut ids = [0, 1, 2, 3, 4, 5, 6, 7, 8];
            let mut best = (f32::INFINITY, 0, ids);
            for _ in 0..4 {
                for (k, expected) in points.iter().enumerate() {
                    let mut error = 0f32;
                    for (i, &j) in ids.iter().enumerate() {
                        let [x, y] = face.points[i];
                        error =
                            error.max((x - expected[j][0]).hypot(y - expected[j][1]) / self.pitch);
                    }
                    if error < best.0 {
                        best = (error, k, ids);
                    }
                }
                ids = [6, 3, 0, 7, 4, 1, 8, 5, 2].map(|i| ids[i]);
            }
            let (error, k, ids) = best;
            assert!(error < 0.17 && !used[k], "{error} {face:?} {points:?}");
            used[k] = true;
            for (i, j) in ids.into_iter().enumerate() {
                let rgb = PALETTE[if self.solved { k } else { (j + 2 * k) % 6 }];
                let value = 0.96 - 0.14 * k as f32 + 0.046 * cell(j).0;
                let expected = rgb.map(|x| (x as f32 * value) as u8);
                assert!(
                    difference(face.colors[i], expected) < 17,
                    "{expected:?} {face:?}"
                );
            }
        }
    }
}

#[test]
fn free_pose() {
    let small = Scene {
        center: V(77., 281.),
        pitch: 23.,
        yaw: 0.15,
        tilt: 0.23,
        roll: 2.6,
        distance: 36.,
        sides: 1,
        solved: false,
        gap: 0.05,
    };
    small.verify();
    Scene {
        center: V(178., 179.),
        pitch: 94.,
        yaw: 0.16,
        tilt: 0.08,
        roll: 3.28,
        distance: 11.,
        solved: true,
        gap: 0.009,
        ..small
    }
    .verify();
    Scene {
        center: V(151., 147.),
        pitch: 52.,
        yaw: 0.77,
        tilt: 0.04,
        roll: -0.68,
        distance: 10.,
        sides: 2,
        gap: 0.017,
        ..small
    }
    .verify();
    Scene {
        center: V(179., 178.),
        pitch: 55.,
        yaw: 0.72,
        tilt: 0.61,
        roll: 1.04,
        distance: 10.,
        sides: 3,
        gap: 0.03,
        ..small
    }
    .verify();
}

#[test]
fn no_shift_across_a_ridge() {
    // At ~45 degrees the projections are very nearly a single 6x3 grid.
    // Don't choose an apparently perfect 3x3 straddling its middle.
    for (yaw, roll) in [(0.65, -0.23), (0.785, 0.), (0.82, 1.3), (0.94, 3.8)] {
        Scene {
            center: V(180., 180.),
            pitch: 54.,
            yaw,
            tilt: 0.02,
            roll,
            distance: 18.,
            sides: 2,
            solved: false,
            gap: 0.027,
        }
        .verify();
    }
}

#[test]
fn faint_white_seams_and_printed_center() {
    let colors = [0, 0, 5, 0, 0, 5, 0, 0, 4].map(|i| PALETTE[i]);
    let mut rgba = Vec::new();
    for y in 0..N {
        for x in 0..N {
            let (u, v) = (x as i32 - 165, y as i32 - 135);
            let color = if u.abs().max(v.abs()) >= 81 {
                [86; 3]
            } else {
                let (col, row) = ((u + 81) / 54, (v + 81) / 54);
                let (dx, dy) = ((u + 81) % 54 - 27, (v + 81) % 54 - 27);
                let rgb = colors[(3 * row + col) as usize];
                // The caps nearly touch except at their rounded corners.
                if (dx.abs() - 16).max(0).pow(2) + (dy.abs() - 16).max(0).pow(2) > 11 * 11 {
                    [36; 3]
                } else if dx == -27 || dy == -27 {
                    rgb.map(|c| c.saturating_sub(14))
                } else if (u + v).abs() <= 11 && (u - v).abs() <= 25 {
                    [43, 68, 96] // diagonal print over most of the central sample
                } else {
                    rgb
                }
            };
            rgba.extend(color);
            rgba.push(255);
        }
    }
    let faces = crate::vision::detect_all(&rgba, N, N);
    assert_eq!(faces.len(), 1, "{faces:?}");
    for (sample, expected) in faces[0].colors.into_iter().zip(colors) {
        assert!(difference(sample, expected) < 10, "{faces:?}");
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
    assert!(find(&Frame {
        rgba: &rgba,
        width: N,
        height: N,
        side: N as f32
    })
    .is_empty());
}

#[test]
fn live_recovers_the_visible_rows_beside_a_finger() {
    let (mut pixels, truth) = Scene {
        center: V(180., 180.),
        pitch: 37.,
        yaw: 0.62,
        tilt: 0.04,
        roll: 0.,
        distance: 19.,
        sides: 2,
        solved: false,
        gap: 0.025,
    }
    .render();
    // Cover the outer row of the left-hand face, including its boundary.
    let left = truth[1];
    let cut = ((left[4][0] + left[7][0]) * 0.5) as usize;
    for y in 0..N {
        for x in 0..cut {
            let start = (y * N + x) * 4;
            pixels[start..start + 3].copy_from_slice(&[224, 156, 132]);
        }
    }
    let scanned = crate::vision::detect_all(&pixels, N, N);
    assert_eq!(scanned.len(), 1);
    let live = crate::vision::detect(&pixels, N, N, true);
    assert_eq!(live.len(), 2, "{live:?}");
    for [x, y] in &left[..6] {
        assert!(
            live.iter()
                .flat_map(|d| d.points)
                .any(|[u, v]| (x - u).hypot(y - v) < 6.),
            "{x},{y} {live:?}"
        );
    }
}

#[test]
fn live_sees_flush_same_color_caps_but_not_solid_rectangles() {
    // Two stickerless sides. The only contrast inside each face comes
    // from the four dimples between caps and the printed center logo.
    let render = |dimples: bool, mixed: bool| {
        let mut pixels = Vec::new();
        for y in 0..N {
            for x in 0..N {
                let u = (x as f32 - 180.) / 31.;
                let v = (y as f32 - 135. + 12. * u.abs()) / 44.;
                let rgb = if u.abs() >= 3. || !(0.0..3.0).contains(&v) {
                    [80, 61, 57]
                } else if dimples
                    && (1..=2).any(|i| {
                        (1..=2)
                            .any(|j| (u.abs() - i as f32).powi(2) + (v - j as f32).powi(2) < 0.009)
                    })
                {
                    [68, 51, 40]
                } else if (u - 1.5).abs() + (v - 1.5).abs() < 0.3 {
                    [57, 83, 115]
                } else if u < 0. {
                    PALETTE[1]
                } else if mixed && u > 2. {
                    PALETTE[2]
                } else {
                    PALETTE[0]
                };
                pixels.extend(rgb);
                pixels.push(255);
            }
        }
        crate::vision::detect(&pixels, N, N, true)
    };
    let found = render(true, false);
    assert_eq!(found.len(), 2, "{found:?}");
    for color in &PALETTE[..2] {
        assert!(
            found
                .iter()
                .any(|d| d.colors.iter().all(|rgb| rgb == color)),
            "{found:?}"
        );
    }
    assert!(render(false, false).is_empty());
    assert!(!render(true, true)
        .iter()
        .any(|d| d.colors == [PALETTE[0]; 9]));
}
