use super::{cell, difference, peak, Detection, Grid, Image, Patch, Proposal, Rgb, V};

pub(super) fn sample(image: &Image, g: Grid, i: usize) -> Option<(Rgb, f32)> {
    // Keep samples inside the projective cell. Cover more of the centre
    // cap so a printed logo doesn't dominate the component medians.
    sample_uv(image, g, cell(i), if i == 4 { 0.11 } else { 0.08 })
}

// The same at any lattice position (in cell pitches from the grid centre).
pub(super) fn sample_uv(image: &Image, g: Grid, uv: V, spacing: f32) -> Option<(Rgb, f32)> {
    let pixels: [Rgb; 49] = std::array::from_fn(|j| {
        let d = V((j % 7) as f32 - 3., (j / 7) as f32 - 3.);
        image.at(g.at(uv + d * spacing))
    });
    let rgb = std::array::from_fn(|c| *pixels.map(|p| p[c]).select_nth_unstable(24).1);
    if peak(rgb) < 34 {
        return None;
    }
    let stable = pixels
        .iter()
        .filter(|&&c| difference(c, rgb) <= 19.max(peak(rgb) / 6))
        .count() as f32
        / 49.;
    (stable >= 0.43).then_some((rgb, stable))
}

// The same robust sample over a parallelogram with half-extents e and f.
pub(super) fn sample_at(image: &Image, xy: V, e: V, f: V) -> Option<(Rgb, f32)> {
    let pixels: [Rgb; 49] = std::array::from_fn(|j| {
        let (dx, dy) = ((j % 7) as f32 - 3., (j / 7) as f32 - 3.);
        image.at(xy + e * (dx * 0.2) + f * (dy * 0.2))
    });
    let rgb = std::array::from_fn(|c| *pixels.map(|p| p[c]).select_nth_unstable(24).1);
    if peak(rgb) < 34 {
        return None;
    }
    let stable = pixels
        .iter()
        .filter(|&&c| difference(c, rgb) <= 19.max(peak(rgb) / 6))
        .count() as f32
        / 49.;
    Some((rgb, stable))
}

// Contrast across a short slice normal to a seam in rectified space. RGB
// range sees both a step and a valley, even if the stickers on either side
// have identical colour. Saturate individual votes to require continuity.
pub(super) fn contrast(image: &Image, a: V, b: V) -> f32 {
    let count = ((b - a).sq().sqrt().ceil() as usize).clamp(4, 36);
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

pub(super) fn seams(image: &Image, g: Grid, outer: bool) -> Option<f32> {
    // Like-coloured caps can sit almost flush. Probe the wider gaps near
    // rounded corners too, but stay clear of background at outer corners.
    let (gap, step) = if outer { (1.5, 0.13) } else { (0.5, 0.2) };
    let mut sum = 0.;
    let mut strong = 0;
    for normal in [V(1., 0.), V(0., 1.)] {
        let tangent = V(normal.1, normal.0);
        for line in [-gap, gap] {
            let mut line_score = 0.;
            for k in -1..=1 {
                let mut score = 0.;
                for j in -2..=2 {
                    let mid = normal * line + tangent * (k as f32 + j as f32 * step);
                    score +=
                        contrast(image, g.at(mid - normal * 0.18), g.at(mid + normal * 0.18)) * 0.2;
                }
                if score > 0.28 {
                    strong += 1;
                }
                line_score += score;
            }
            if !outer && line_score < 0.44 {
                return None;
            }
            sum += line_score;
        }
    }
    (strong >= if outer { 7 } else { 9 }).then_some(sum / 12.)
}

pub(super) fn check(image: &Image, patches: &[Patch], proposal: Proposal) -> Option<Detection> {
    let g = proposal.grid;
    // A keyboard or tiled floor can produce many equally good 3x3 crops.
    // One whole extra column is possible on an adjacent cube face, but
    // near-perfect continuation on multiple sides is suspicious.
    let mut ring = [0u8; 4];
    for &p in patches {
        let xy = g.inverse(p.c);
        let uv = V(xy.0.round(), xy.1.round());
        if uv.0.abs().max(uv.1.abs()) == 2. && (uv - xy).sq() < 0.013 && p.fits(g, uv) {
            for (i, (along, away)) in [(uv.0, -uv.1), (uv.1, uv.0), (uv.0, uv.1), (uv.1, -uv.0)]
                .into_iter()
                .enumerate()
            {
                if away == 2. && along.abs() <= 1. {
                    ring[i] |= 1 << (along + 1.) as usize;
                }
            }
        }
    }
    if ring.iter().filter(|s| s.count_ones() >= 2).count() >= 2 {
        return None;
    }
    let mut points = [[0.; 2]; 9];
    let mut colors = [[0; 3]; 9];
    let mut uniformity = 0.;
    for i in 0..9 {
        let xy = g.at(cell(i));
        if xy.0.min(xy.1) < 2. || xy.0.max(xy.1) > image.n as f32 - 3. {
            return None;
        }
        let V(x, y) = image.offset + xy * image.scale;
        points[i] = [x, y];
        let (rgb, stable) = sample(image, g, i)?;
        colors[i] = rgb;
        uniformity += stable / 9.;
    }
    if uniformity < 0.79 {
        return None;
    }
    let inner = seams(image, g, false)?;
    let outer = seams(image, g, true)?;
    // Wood, skin or keys can look very uniform too. For muted colours
    // (also possible on a cube under glare), insist on clear geometry.
    if colors.iter().filter(|&&c| super::regions::vivid(c)).count() < 7
        && (inner < 0.82 || outer < 0.66 || proposal.support < 7.)
    {
        return None;
    }
    // An adjacent face can continue the grid at a near edge. At the
    // *far* edge that is geometrically implausible: the hypothesis often
    // straddles the ridge by one column. Downrank rather than discard; a
    // couple of background regions could also line up by chance.
    let extension = ring
        .into_iter()
        .zip(g.depth())
        .any(|(s, z)| s.count_ones() >= 2 && z < -0.02);
    let confidence =
        (0.32 * uniformity + 0.29 * proposal.support / 9. + 0.26 * inner + 0.13 * outer).min(1.)
            - if extension { 0.09 } else { 0. };
    (confidence >= 0.65).then_some(Detection {
        colors,
        points,
        confidence,
    })
}
