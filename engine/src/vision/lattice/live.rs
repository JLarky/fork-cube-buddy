//! In a normal grip the fingers often cover a row of the next face. Use
//! the edge of a detected face to look for the rest of the cube. Never
//! send these partial observations to the six-face scanner.
use super::{
    adjacent, assign, cell, compatible, difference, evidence, overlap, propose, select, Detection,
    Frame, Grid, Image, Patch, V,
};

pub(in crate::vision) fn find(frame: &Frame<'_>) -> Vec<Detection> {
    let image = Image::new(frame);
    let patches = image.patches();
    let proposals = propose(&patches, image.n as f32);
    let mut faces = select(&image, &patches, &proposals);
    if faces.len() < 2 {
        // Never accept a large solid patch in isolation. Require a second
        // face sharing an edge, with the same geometry checks as the scanner.
        let panels = compatible(
            patches
                .iter()
                .filter_map(|&p| whole(&image, p))
                .filter(|(g, _)| {
                    faces
                        .iter()
                        .all(|(h, _)| adjacent(*g, *h) && !overlap(g.corners(), h.corners()))
                })
                .collect(),
        );
        if faces.len() + panels.len() >= 2 {
            faces.extend(panels.into_iter().take(3 - faces.len()));
        }
    }
    // The scanner requires all nine caps. Here a covered corner or an
    // unstable sample can be left unknown instead of losing the whole grid.
    if faces.is_empty() {
        let best = proposals
            .into_iter()
            .filter_map(|p| {
                let inner = evidence::seams(&image, p.grid, false)?;
                let outer = evidence::seams(&image, p.grid, true)?;
                let score = 0.4 * inner + 0.2 * outer + 0.4 * p.support / 9.;
                if score < 0.63 {
                    return None;
                }
                let detection = partial(&image, p.grid, score, 6)?;
                Some((p.grid, detection))
            })
            .max_by(|a, b| a.1.confidence.total_cmp(&b.1.confidence));
        faces.extend(best);
    }
    if let Some(&(anchor, _)) = faces.first() {
        if faces.len() < 3 {
            if let Some(next) = neighbor(&image, &patches, anchor, &faces) {
                faces.push(next);
            }
        }
    }
    faces.into_iter().map(|(_, d)| d).collect()
}

// Under weak perspective the three projected unit vectors have equal
// total variance along every image axis. Allow for perspective and noise,
// but reject e.g. a second grid continuing into the background.
fn plausible(g: Grid, third: V) -> bool {
    let mut xx = 0.;
    let mut yy = 0.;
    let mut xy = 0.;
    for V(x, y) in [g.a, g.b, third] {
        xx += x * x;
        yy += y * y;
        xy += x * y;
    }
    (xx - yy).powi(2) + 4. * xy * xy < 0.18 * (xx + yy).powi(2)
}

fn neighbor(
    image: &Image,
    patches: &[Patch],
    g: Grid,
    faces: &[(Grid, Detection)],
) -> Option<(Grid, Detection)> {
    let mut best = 0.;
    let mut result = None;
    for (edge, depth) in g.depth().into_iter().enumerate() {
        if depth < -0.035 {
            continue;
        }
        // Share the entire bottom edge of the new grid with this edge of g.
        let t = [V(1., 0.), V(0., 1.), V(-1., 0.), V(0., -1.)][edge];
        let origin = V(t.1, -t.0) * 1.5;
        let mid = g.at(origin);
        let p = (t.0 * g.p + t.1 * g.q) / (1. - 1.5 * depth);
        let a = (g.at(origin + t) - mid) * (1. + p);
        // In coordinates along and away from the seam, position is
        // mid + (a*u + b*v)/(1+p*u+q*v). A patch away from the seam
        // proposes the remaining direction b. Test the other cells, not
        // just that patch. Unlike the scanner we need not see all rows.
        for patch in patches {
            let d = patch.c - mid;
            if a.cross(d) >= 0. {
                continue;
            }
            for i in 0..6 {
                let V(u, y) = cell(i);
                let v = 1.5 - y;
                let q = 0.045;
                let b = (d * (1. + p * u + q * v) - a * u) * (1. / v);
                if !plausible(g, b) {
                    continue;
                }
                let scale = 1. / (1. + q * 1.5);
                let offset = b * (1.5 * scale);
                let h = Grid {
                    c: mid + offset,
                    a: (a - offset * p) * scale,
                    b: (offset * q - b) * scale,
                    p: p * scale,
                    q: -q * scale,
                };
                if !h.valid(image.n as f32) || !patch.fits(h, cell(i)) {
                    continue;
                }
                let hits = assign(h, patches, 0.24);
                let mut support = 0.;
                for (j, hit) in hits.iter().enumerate() {
                    if let Some(patch) = hit {
                        support += 1. - 12. * (h.inverse(patch.c) - cell(j)).sq();
                    }
                }
                if support < 3.2
                    || support <= best
                    || faces
                        .iter()
                        .any(|(other, _)| overlap(other.corners(), h.corners()))
                {
                    continue;
                }
                let Some(inner) = evidence::seams(image, h, false) else {
                    continue;
                };
                let score = support * inner;
                if score <= best {
                    continue;
                }
                let confidence = (0.54 + 0.22 * inner + 0.025 * support).min(0.9);
                if let Some(d) = partial(image, h, confidence, 4) {
                    best = score;
                    result = Some((h, d));
                }
            }
        }
    }
    result
}

// Black is the missing-sample sentinel; the matcher rejects dark cells.
fn partial(image: &Image, g: Grid, confidence: f32, minimum: usize) -> Option<Detection> {
    let mut colors = [[0; 3]; 9];
    let mut points = [[0.; 2]; 9];
    for j in 0..9 {
        let xy = g.at(cell(j));
        let V(x, y) = image.offset + xy * image.scale;
        points[j] = [x, y];
        if xy.0.min(xy.1) < 2. || xy.0.max(xy.1) > image.n as f32 - 3. {
            continue;
        }
        if let Some((rgb, stable)) = evidence::sample(image, g, j) {
            if stable >= 0.76 || j == 4 {
                colors[j] = rgb;
            }
        }
    }
    if colors[4] == [0; 3] || colors.iter().filter(|&&c| c != [0; 3]).count() < minimum {
        return None;
    }
    Some(Detection {
        colors,
        points,
        confidence,
    })
}

// On stickerless cubes the seams between like colors can all but vanish.
// A single patch may be a whole face. Its moments give the projected axes
// up to rotation; choose the rotation that puts the perimeter on real edges.
fn whole(image: &Image, patch: Patch) -> Option<(Grid, Detection)> {
    let (a, b) = patch.axes();
    // A face spans three pitches. Restore a few pixels of rim lost to
    // the contrast mask. Skip ordinary sticker-sized patches early.
    let span = (a.sq() + b.sq()).sqrt();
    if (span + 5.) / 3. < 0.044 * image.n as f32 {
        return None;
    }
    let pitch = (1. + 5. / span) / 3.;
    let mut best = 0.68;
    let mut result = None;
    for i in -12..12 {
        let (s, c) = (i as f32 * std::f32::consts::PI / 48.).sin_cos();
        let g = Grid {
            c: patch.c,
            a: (a * c + b * s) * pitch,
            b: (b * c - a * s) * pitch,
            p: 0.,
            q: 0.,
        };
        if !g.valid(image.n as f32) {
            continue;
        }
        let Some(score) = evidence::seams(image, g, true) else {
            continue;
        };
        if score > best {
            best = score;
            result = Some(g);
        }
    }
    let g = result?.upright();
    let d = partial(image, g, 0.6 + 0.25 * best, 9)?;
    let reference = d.colors[0];
    if d.colors.iter().any(|&rgb| difference(rgb, reference) > 40) {
        return None;
    }
    // Real caps have dark recesses at the four interior intersections.
    // A flat colored rectangle has only the outer edges, not these gaps.
    let brightness = |rgb: super::Rgb| rgb.into_iter().map(i32::from).sum::<i32>();
    let mut gaps = 0;
    for corner in [0, 2, 6, 8] {
        let uv = cell(corner) * 0.5;
        let threshold = brightness(d.colors[corner]) - 3 * 14;
        'search: for i in -5..=5 {
            for j in -5..=5 {
                let rgb = image.at(g.at(uv + V(i as f32, j as f32) * 0.04));
                if brightness(rgb) <= threshold {
                    gaps += 1;
                    break 'search;
                }
            }
        }
    }
    (gaps >= 3).then_some((g, d))
}
