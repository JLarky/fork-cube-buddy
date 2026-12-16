//! 2x2 detector. Without centers, look for a cube corner instead: up to
//! three faces of four stickers around the vertex nearest the camera.
//!
//! Under weak perspective the corner is O plus the projected cube edges
//! e1, e2, e3. Face k spans (e_k, e_k+1); its stickers sit at O + u e_k +
//! v e_k+1 for u, v in {1/4, 3/4}. Any face of four stickers proposes two
//! edges; the third follows (up to sign) because the projected unit axes
//! of an orthographic view add up to an isotropic matrix. Then the other
//! faces must be there, and pieces must have different colors on each of
//! their sides. A keyboard or a tiled floor, all in one plane, can't.
use super::evidence::sample_at;
use super::{difference, peak, Frame, Image, Patch, Rgb, V};
use serde::Serialize;

#[derive(Debug, Serialize, Clone)]
pub struct Face2 {
    /// Black where a sticker is covered or unreadable.
    pub colors: [Rgb; 4],
    pub points: [[f32; 2]; 4],
}

/// One view of a cube corner. Edges e0, e1, e2 leave the vertex clockwise
/// on screen; face k spans e_k and e_k+1. Its stickers: at the vertex, next
/// along e_k, next along e_k+1, and the far one (see `CELLS`).
#[derive(Debug, Serialize, Clone)]
pub struct Corner {
    pub faces: Vec<Face2>,
    pub vertex: [f32; 2],
    pub confidence: f32,
}

// (u, v): along the face's first edge e_k, then along e_k+1.
const CELLS: [V; 4] = [V(0.25, 0.25), V(0.75, 0.25), V(0.25, 0.75), V(0.75, 0.75)];

#[derive(Clone, Copy, Debug)]
struct Model {
    o: V,
    e: [V; 3],
}

impl Model {
    fn at(&self, face: usize, uv: V) -> V {
        self.o + self.e[face] * uv.0 + self.e[(face + 1) % 3] * uv.1
    }

    // Edges sorted clockwise on screen (y down), as seen from outside.
    fn clockwise(mut self) -> Self {
        self.e.sort_by(|a, b| a.1.atan2(a.0).total_cmp(&b.1.atan2(b.0)));
        self
    }

    // The third edge from two, up to sign: the projected unit axes of an
    // orthographic view add up to an isotropic matrix.
    fn third(e: V, f: V) -> V {
        let (xx, xy, yy) = (e.0 * e.0 + f.0 * f.0, e.0 * e.1 + f.0 * f.1, e.1 * e.1 + f.1 * f.1);
        let disc = (((xx - yy) * 0.5).powi(2) + xy * xy).sqrt();
        let angle = 0.5 * (2. * xy).atan2(xx - yy) + std::f32::consts::FRAC_PI_2;
        let (s, c) = angle.sin_cos();
        V(c, s) * (2. * disc).sqrt()
    }

    // Under orthographic projection, the projected unit axes have
    // isotropic total variance. Allow for perspective and noise.
    fn plausible(&self, n: f32) -> bool {
        let (mut xx, mut yy, mut xy) = (0., 0., 0.);
        for V(x, y) in self.e {
            xx += x * x;
            yy += y * y;
            xy += x * y;
        }
        let size = (xx + yy) * 0.5;
        // Each pair of edges must span its face: a face seen exactly
        // edge-on still has a little width.
        let spread = (0..3).all(|k| self.e[k].cross(self.e[(k + 1) % 3]) > 0.08 * size);
        (xx - yy).powi(2) + 4. * xy * xy < 0.3 * (xx + yy).powi(2)
            && spread
            && size.sqrt() > 0.06 * n
            && size.sqrt() < 0.7 * n
    }

    fn cell_area(&self, face: usize) -> f32 {
        self.e[face].cross(self.e[(face + 1) % 3]).abs() / 4.
    }
}

// Assign patches to the twelve predicted stickers.
fn assign(m: &Model, patches: &[Patch]) -> [[Option<Patch>; 4]; 3] {
    let mut hits = [[None; 4]; 3];
    for face in 0..3 {
        let (e, f) = (m.e[face], m.e[(face + 1) % 3]);
        let det = e.cross(f);
        for (i, &uv) in CELLS.iter().enumerate() {
            let mut best = 0.09;
            for p in patches {
                // Offset in face coordinates (in units of the face edge).
                let d = p.c - m.at(face, uv);
                let (u, v) = (d.cross(f) / det, e.cross(d) / det);
                let r = u * u + v * v;
                if r >= best {
                    continue;
                }
                // The patch must be about one sticker in size.
                let (xx, xy, yy) = p.moments();
                let area = (xx * yy - xy * xy).sqrt();
                let cell = m.cell_area(face);
                if area < 0.12 * cell || area > 1.4 * cell {
                    continue;
                }
                best = r;
                hits[face][i] = Some(*p);
            }
        }
    }
    hits
}

// Linear least squares for O and the three edges from matched stickers.
fn refit(m: &Model, hits: &[[Option<Patch>; 4]; 3]) -> Option<Model> {
    // Unknowns per coordinate: O, e1, e2, e3 (4). Same design for x and y.
    let mut ata = [[0f32; 4]; 4];
    let mut atx = [0f32; 4];
    let mut aty = [0f32; 4];
    let mut count = 0;
    for face in 0..3 {
        for (i, hit) in hits[face].iter().enumerate() {
            let Some(p) = hit else { continue };
            let mut row = [1., 0., 0., 0.];
            row[1 + face] = CELLS[i].0;
            row[1 + (face + 1) % 3] = CELLS[i].1;
            for r in 0..4 {
                for c in 0..4 {
                    ata[r][c] += row[r] * row[c];
                }
                atx[r] += row[r] * p.c.0;
                aty[r] += row[r] * p.c.1;
            }
            count += 1;
        }
    }
    // A weak prior towards the current model keeps unseen edges in place.
    let prior = [m.o, m.e[0], m.e[1], m.e[2]];
    for r in 0..4 {
        ata[r][r] += 0.05;
        atx[r] += 0.05 * prior[r].0;
        aty[r] += 0.05 * prior[r].1;
    }
    if count < 4 {
        return None;
    }
    let x = solve4(ata, atx)?;
    let y = solve4(ata, aty)?;
    Some(Model {
        o: V(x[0], y[0]),
        e: [V(x[1], y[1]), V(x[2], y[2]), V(x[3], y[3])],
    })
}

fn solve4(mut a: [[f32; 4]; 4], mut b: [f32; 4]) -> Option<[f32; 4]> {
    for k in 0..4 {
        let pivot = (k..4).max_by(|&i, &j| a[i][k].abs().total_cmp(&a[j][k].abs()))?;
        a.swap(k, pivot);
        b.swap(k, pivot);
        if a[k][k].abs() < 1e-6 {
            return None;
        }
        for i in k + 1..4 {
            let f = a[i][k] / a[k][k];
            for j in k..4 {
                a[i][j] -= f * a[k][j];
            }
            b[i] -= f * b[k];
        }
    }
    let mut x = [0.; 4];
    for k in (0..4).rev() {
        x[k] = (b[k] - (k + 1..4).map(|j| a[k][j] * x[j]).sum::<f32>()) / a[k][k];
    }
    Some(x)
}

// Contrast across a short slice: a dark seam or a color step.
fn contrast(image: &Image, a: V, b: V) -> f32 {
    let count = ((b - a).sq().sqrt().ceil() as usize).clamp(4, 24);
    let step = (b - a) * (1. / count as f32);
    let mut lo = image.at(a);
    let mut hi = lo;
    for i in 1..=count {
        let p = image.at(a + step * (i as f32));
        for c in 0..3 {
            lo[c] = lo[c].min(p[c]);
            hi[c] = hi[c].max(p[c]);
        }
    }
    (difference(hi, lo).saturating_sub(9) as f32 / 48.).min(1.)
}

// Seams of one face: inner cross and outer rim, in face coordinates.
fn seams(image: &Image, m: &Model, face: usize) -> (f32, f32) {
    let probe = |at: V, normal: V| {
        let a = m.at(face, at - normal * 0.09);
        let b = m.at(face, at + normal * 0.09);
        contrast(image, a, b)
    };
    let mut inner = 0.;
    let mut outer = 0.;
    for t in [0.15, 0.35, 0.65, 0.85] {
        inner += probe(V(0.5, t), V(1., 0.)) + probe(V(t, 0.5), V(0., 1.));
        outer += probe(V(1., t), V(1., 0.)) + probe(V(t, 1.), V(0., 1.));
    }
    (inner / 8., outer / 8.)
}

// Stickers are saturated, or bright and nearly neutral (white). Light gray
// plastic, wood in shadow and skin are neither. Some(true) for colors.
// White must be about as bright as `white`: see `white_level`.
fn sticker(rgb: Rgb, white: f32) -> Option<bool> {
    let hi = peak(rgb) as f32;
    let lo = rgb[0].min(rgb[1]).min(rgb[2]) as f32;
    let saturation = (hi - lo) / hi.max(1.);
    // Pastel plastic: light blue and green are pale, but never warm like skin.
    let [r, g, b] = rgb.map(|c| c as f32);
    let cool = g.max(b) > r + 0.15 * hi;
    if (saturation >= 0.45 || (saturation >= 0.2 && cool)) && hi >= 55. {
        Some(true)
    } else if saturation <= 0.3 && hi >= white {
        Some(false)
    } else {
        None
    }
}

// A white side turned away from the light is gray. Judge it against the
// colors of the same cube rather than by absolute brightness.
fn white_level(image: &Image, m: &Model) -> f32 {
    let mut peaks = vec![];
    for face in 0..3 {
        let (e, f) = (m.e[face] * 0.25, m.e[(face + 1) % 3] * 0.25);
        for &uv in &CELLS {
            if let Some((rgb, stable)) = sample_at(image, m.at(face, uv), e, f) {
                if stable >= 0.6 && sticker(rgb, 255.) == Some(true) {
                    peaks.push(peak(rgb) as f32);
                }
            }
        }
    }
    if peaks.len() < 3 {
        return 185.;
    }
    peaks.sort_by(f32::total_cmp);
    (peaks[peaks.len() / 2] * 0.55).clamp(120., 185.)
}

fn read(image: &Image, m: &Model, face: usize, white: f32) -> (Face2, f32) {
    let mut colors = [[0; 3]; 4];
    let mut points = [[0.; 2]; 4];
    let mut score = 0.;
    // Nearly edge-on faces show slivers of a sticker, or of the hand.
    let largest = (0..3).map(|k| m.cell_area(k)).fold(0., f32::max);
    let thin = m.cell_area(face) < 0.3 * largest;
    for (i, &uv) in CELLS.iter().enumerate() {
        let xy = m.at(face, uv);
        let V(x, y) = image.offset + xy * image.scale;
        points[i] = [x, y];
        let n = image.n as f32;
        if xy.0.min(xy.1) < 2. || xy.0.max(xy.1) > n - 3. {
            continue;
        }
        let (e, f) = (m.e[face] * 0.25, m.e[(face + 1) % 3] * 0.25);
        if let Some((rgb, stable)) = sample_at(image, xy, e, f) {
            // A printed logo on a white sticker makes it less uniform.
            let kind = sticker(rgb, white);
            let enough = if kind == Some(false) { 0.35 } else { 0.6 };
            if stable >= enough && kind.is_some() && !thin {
                colors[i] = rgb;
                score += stable;
            }
        }
    }
    (Face2 { colors, points }, score / 4.)
}

// Faces of 2x2 stickers: a corner cell and its neighbours along both edges.
fn faces(image: &Image, patches: &[Patch], n: f32) -> Vec<(V, V, V)> {
    let mut out: Vec<(V, V, V, usize)> = vec![];
    let mut near = Vec::new();
    for p in patches {
        near.clear();
        for q in patches {
            let d = q.c - p.c;
            if (0.5..14.).contains(&p.distance2(d)) && (0.2..40.).contains(&q.distance2(d)) {
                near.push(d);
            }
        }
        // One neighbour is enough on a stickerless cube, where tiles merge
        // or hide under fingers: a tile's shape gives the other edge.
        // Its moments are aaᵀ + bbᵀ; take away the known edge a.
        let (xx, xy, yy) = p.moments();
        for &a in &near {
            if !(0.5..2.2).contains(&p.distance2(a)) {
                continue;
            }
            let (rx, rxy, ry) = (xx - a.0 * a.0, xy - a.0 * a.1, yy - a.1 * a.1);
            let disc = ((rx - ry).powi(2) * 0.25 + rxy * rxy).sqrt();
            let lambda = (rx + ry) * 0.5 + disc;
            if lambda <= 0.25 * a.sq() || lambda > 4. * a.sq() {
                continue;
            }
            let angle = 0.5 * (2. * rxy).atan2(rx - ry);
            let b = V(angle.cos(), angle.sin()) * lambda.sqrt();
            for b in [b, b * -1.] {
                let (a, b) = if a.cross(b) > 0. { (a, b) } else { (b, a) };
                let origin = p.c - (a + b) * 0.5;
                let center = origin + a + b;
                if !out.iter().any(|(o, e, f, _)| (*o + (*e + *f) * 0.5 - center).sq() < 0.04 * a.sq().min(b.sq())) {
                    out.push((origin, a * 2., b * 2., 2));
                }
            }
        }
        for &a in &near {
            for &b in &near {
                let area = a.cross(b);
                // Positive winding, not too skewed.
                if area <= 0.25 * (a.sq() + b.sq()) * 0.5 || a.sq().max(b.sq()) > 3. * a.sq().min(b.sq()) {
                    continue;
                }
                if a.sq().max(b.sq()).sqrt() > 0.35 * n {
                    continue;
                }
                let origin = p.c - (a + b) * 0.5; // the face corner next to p
                let cells = [p.c, p.c + a, p.c + b, p.c + a + b];
                let mut hits = 0;
                for (k, &c) in cells.iter().enumerate() {
                    let r2 = (a.sq().min(b.sq())) * 0.06;
                    if k == 0 || patches.iter().any(|q| (q.c - c).sq() < r2) {
                        hits += 1;
                    }
                }
                if hits < 3 {
                    continue;
                }
                let center = origin + a + b;
                if let Some(old) = out.iter_mut().find(|(o, e, f, _)| {
                    let c = *o + (*e + *f) * 0.5;
                    (c - center).sq() < 0.04 * a.sq().min(b.sq())
                        && ((*e - a * 2.).sq() < 0.05 * a.sq() || (*e - b * 2.).sq() < 0.05 * b.sq() || (*e + a * 2.).sq() < 0.05 * a.sq() || (*e + b * 2.).sq() < 0.05 * b.sq())
                }) {
                    if hits > old.3 {
                        *old = (origin, a * 2., b * 2., hits);
                    }
                } else {
                    out.push((origin, a * 2., b * 2., hits));
                }
            }
        }
    }
    let mut scored: Vec<(f32, V, V, V)> = out
        .into_iter()
        .filter_map(|(o, e, f, _)| {
            let model = Model { o, e: [e, f, V(0., 0.)] };
            let (face, quality) = read(image, &model, 0, 185.);
            let known = face.colors.iter().filter(|&&c| c != [0; 3]).count();
            let (inner, outer) = seams(image, &model, 0);
            (known >= 3 && inner > 0.3).then_some((quality + 0.5 * inner + 0.3 * outer, o, e, f))
        })
        .collect();
    scored.sort_by(|a, b| b.0.total_cmp(&a.0));
    scored.truncate(60);
    scored.into_iter().map(|(_, o, e, f)| (o, e, f)).collect()
}

pub(in crate::vision) fn find(frame: &Frame<'_>) -> Vec<Corner> {
    let image = Image::new(frame);
    let mut patches = image.patches();
    let halves: Vec<Patch> = patches.iter().filter_map(|p| p.split()).flatten().collect();
    patches.extend(halves);
    let n = image.n as f32;
    let mut best: Option<(f32, Model)> = None;
    for (o, e, f) in faces(&image, &patches, n) {
        // Any corner of the face may be the vertex nearest the camera.
        for (corner, x, y) in [(o, e, f), (o + e, f, e * -1.), (o + e + f, e * -1., f * -1.), (o + f, f * -1., e)] {
            let third = Model::third(x, y);
            for g in [third, third * -1.] {
                let model = Model { o: corner, e: [x, y, g] }.clockwise();
                if !model.plausible(n) {
                    continue;
                }
                let Some(score) = evaluate(&image, &patches, model) else { continue };
                if best.is_none_or(|(s, _)| score.0 > s) {
                    best = Some(score);
                }
            }
        }
    }
    let Some((score, model)) = best else { return vec![] };
    let white = white_level(&image, &model);
    let faces = (0..3).map(|face| read(&image, &model, face, white).0).collect();
    let V(x, y) = image.offset + model.o * image.scale;
    vec![Corner {
        faces,
        vertex: [x, y],
        confidence: score.min(1.),
    }]
}

// Refine a hypothesis against all patches and the image; score it.
fn evaluate(image: &Image, patches: &[Patch], mut model: Model) -> Option<(f32, Model)> {
    for _ in 0..2 {
        let hits = assign(&model, patches);
        let Some(next) = refit(&model, &hits) else { break };
        let next = next.clockwise();
        if !next.plausible(image.n as f32) {
            break;
        }
        model = next;
    }
    let hits = assign(&model, patches);
    let matched = hits.iter().flatten().flatten().count();
    if matched < 5 {
        return None;
    }
    let white = white_level(image, &model);
    let read_all: Vec<(Face2, f32)> = (0..3).map(|face| read(image, &model, face, white)).collect();
    // The stickers of one piece always differ. A keyboard or a tiled wall
    // repeats one color across what would be the edges of the cube.
    let mut pairs = 0;
    for k in 0..3 {
        let (a, b) = (&read_all[k].0.colors, &read_all[(k + 1) % 3].0.colors);
        for (x, y) in [(a[0], b[0]), (a[2], b[1])] {
            if x == [0; 3] || y == [0; 3] {
                continue;
            }
            if difference(x, y) < 35 {
                return None;
            }
            pairs += 1;
        }
    }
    let colorful = read_all
        .iter()
        .flat_map(|(f, _)| f.colors)
        .filter(|&c| c != [0; 3] && sticker(c, 255.) == Some(true))
        .count();
    // Wood and skin in shadow are muddy. At least some stickers must glow.
    let bright = read_all
        .iter()
        .flat_map(|(f, _)| f.colors)
        .filter(|&c| c != [0; 3] && sticker(c, 255.) == Some(true) && peak(c) >= 100)
        .count();
    if pairs < 2 || colorful < 4 || bright < 4 {
        return None;
    }
    let mut total = 0.;
    let mut good_faces = 0;
    for face in 0..3 {
        let (f, quality) = read_all[face].clone();
        let (inner, outer) = seams(image, &model, face);
        let known = f.colors.iter().filter(|&&c| c != [0; 3]).count();
        if known >= 3 && inner > 0.4 {
            good_faces += 1;
        }
        total += quality * 0.5 + inner * 0.3 + outer * 0.2;
    }
    if good_faces < 2 {
        return None;
    }
    Some((total / 3. + 0.02 * matched as f32, model))
}
