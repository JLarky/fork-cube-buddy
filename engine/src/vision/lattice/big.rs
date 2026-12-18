//! Big cube detector (4x4 to 7x7 and beyond): the free-pose lattice of the
//! 3x3 detector, for an N×N grid of tiles.
//!
//! Every pair of neighbouring patches proposes a lattice. Grow it over all
//! patches in reach, refit the perspective, then slide an N×N window over
//! the tiles it found: each well-covered window is one candidate side. Two
//! visible sides can line up as one long grid near 45°, so keep shifted
//! windows and let the joint selection pick sides that share an edge.
//!
//! Stickerless tiles of one colour can merge into one patch, so long
//! patches also vote as two halves, and only most cells need a patch: the
//! colour samples and seams then check every cell.
use super::evidence::{contrast, sample_uv};
use super::regions::{vivid, Image, Patch};
use super::{difference, Frame, Grid, Rgb, V};
use serde::Serialize;

#[derive(Debug, Serialize, Clone)]
pub struct BigDetection {
    /// Row-major, n×n.
    pub colors: Vec<Rgb>,
    pub points: Vec<[f32; 2]>,
    pub confidence: f32,
}

#[derive(Clone, Copy, Debug)]
struct Proposal {
    grid: Grid,
    support: f32,
}

struct Lattice {
    n: usize,
    h: f32,
}

impl Lattice {
    fn new(n: usize) -> Self {
        Lattice {
            n,
            h: (n as f32 - 1.) * 0.5,
        }
    }

    fn cell(&self, i: usize) -> V {
        V((i % self.n) as f32 - self.h, (i / self.n) as f32 - self.h)
    }

    // Cell pitch and perspective bounds, scaled for a face of n pitches.
    fn valid(&self, g: Grid, image: f32) -> bool {
        let area = g.a.cross(g.b);
        let longest = g.a.sq().max(g.b.sq());
        let span = self.n as f32;
        (g.p.abs() + g.q.abs()) * (self.h + 0.5) < 0.36
            && longest.sqrt() * span < image * 1.25
            && longest.sqrt() > (image * 0.026).max(8.)
            && area > (g.a.sq() + g.b.sq()) * 0.24
    }

    fn corners(&self, g: Grid) -> [V; 4] {
        let e = self.h + 0.32;
        [V(-e, -e), V(e, -e), V(e, e), V(-e, e)].map(|uv| g.at(uv))
    }

    // Two sides of one cube share a whole edge (see `adjacent` for the 3x3).
    fn adjacent(&self, g: Grid, k: Grid) -> bool {
        let e = self.h + 0.5;
        let edge = |g: Grid| [V(-e, -e), V(e, -e), V(e, e), V(-e, e)].map(|uv| g.at(uv));
        let (a, b) = (edge(g), edge(k));
        (0..4).any(|i| {
            (0..4).any(|j| {
                if g.depth()[i] * e < -0.022 || k.depth()[j] * e < -0.022 {
                    return false;
                }
                let tolerance = 0.0225
                    * (a[i] - a[(i + 1) % 4])
                        .sq()
                        .max((b[j] - b[(j + 1) % 4]).sq());
                (a[i] - b[(j + 1) % 4]).sq() < tolerance && (a[(i + 1) % 4] - b[j]).sq() < tolerance
            })
        })
    }
}

// Least squares homography in local cell units (see `fit` for the 3x3),
// from (lattice position, patch) pairs.
fn fit(g: Grid, matches: &[(V, Patch)]) -> Option<Grid> {
    let mut m = [[0f32; 9]; 8];
    let base = Grid { p: 0., q: 0., ..g };
    for &(V(u, v), p) in matches {
        let V(x, y) = base.inverse(p.c);
        for row in [
            [1., u, v, 0., 0., 0., -x * u, -x * v, x],
            [0., 0., 0., 1., u, v, -y * u, -y * v, y],
        ] {
            for k in 0..8 {
                if row[k] == 0. {
                    continue;
                }
                for j in k..9 {
                    m[k][j] += row[k] * row[j];
                }
            }
        }
    }
    m[6][6] += 0.25;
    m[7][7] += 0.25;
    for k in 0..8 {
        if m[k][k] < 1e-4 {
            return None;
        }
        let inv = 1. / m[k][k];
        for value in &mut m[k][k + 1..] {
            *value *= inv;
        }
        for i in k + 1..8 {
            for j in i..9 {
                m[i][j] -= m[k][k] * m[k][i] * m[k][j];
            }
        }
    }
    let mut s = [0.; 8];
    for i in (0..8).rev() {
        s[i] = m[i][8];
        for j in i + 1..8 {
            s[i] -= m[i][j] * s[j];
        }
    }
    let [x, u, v, y, w, z, p, q] = s;
    let offset = g.a * x + g.b * y;
    Some(Grid {
        c: g.c + offset,
        a: g.a * u + g.b * w - offset * p,
        b: g.a * v + g.b * z - offset * q,
        p,
        q,
    })
}

// Integer lattice positions within `reach` of the grid origin, one patch
// each: the closest, if within `radius` pitches and about one cell in size.
fn gather(g: Grid, patches: &[Patch], reach: i32, radius: f32) -> Vec<((i32, i32), Patch, f32)> {
    let mut hits: Vec<((i32, i32), Patch, f32)> = Vec::new();
    for &p in patches {
        let xy = g.inverse(p.c);
        let (i, j) = (xy.0.round() as i32, xy.1.round() as i32);
        if i.abs() > reach || j.abs() > reach {
            continue;
        }
        let uv = V(i as f32, j as f32);
        let d = (xy - uv).sq();
        if d > radius * radius || !p.fits(g, uv) || !fills(g, uv, p) {
            continue;
        }
        match hits.iter_mut().find(|(k, _, _)| *k == (i, j)) {
            Some(hit) if d < hit.2 => *hit = ((i, j), p, d),
            Some(_) => {}
            None => hits.push(((i, j), p, d)),
        }
    }
    hits
}

// A tile covers most of its cell: about 0.55 to 0.9 of its area with
// stickers or gaps, half of that for a merged patch split in two. A
// lattice along the diagonals of the real one has cells twice as big.
// The moments of a uniform parallelogram have determinant area squared.
//
// The tile must also be about square in the cell's own frame. A sheared
// lattice (a, b - a) has cells of the right area but the wrong shape: in
// it, a square tile looks stretched along a diagonal. With cell edges e, f
// the cell's moments are C = eeᵀ + ffᵀ; for a matching patch C⁻¹M is
// isotropic, so tr²/(4 det) of it stays near 1.
fn fills(g: Grid, uv: V, p: Patch) -> bool {
    let (xx, xy, yy) = p.moments();
    let det = (xx * yy - xy * xy).max(1e-3);
    let e = g.at(uv + V(0.5, 0.)) - g.at(uv - V(0.5, 0.));
    let f = g.at(uv + V(0., 0.5)) - g.at(uv - V(0., 0.5));
    let cell = e.cross(f).abs().max(1.);
    let ratio = det.sqrt() / cell;
    let (cxx, cxy, cyy) = (e.0 * e.0 + f.0 * f.0, e.0 * e.1 + f.0 * f.1, e.1 * e.1 + f.1 * f.1);
    // tr(C⁻¹M) with C⁻¹ = adj(C)/det(C), and det(C) = cell².
    let trace = (cyy * xx - 2. * cxy * xy + cxx * yy) / (cell * cell);
    let isotropy = trace * trace / (4. * det / (cell * cell));
    (0.3..1.35).contains(&ratio) && isotropy < 1.7
}

// Re-centre a grid on another lattice point, as a fresh affine seed.
fn recentre(g: Grid, uv: V) -> Grid {
    let c = g.at(uv);
    Grid {
        c,
        a: g.at(uv + V(1., 0.)) - c,
        b: g.at(uv + V(0., 1.)) - c,
        p: 0.,
        q: 0.,
    }
}

fn propose(l: &Lattice, patches: &[Patch], image: f32) -> Vec<Proposal> {
    let n = l.n as i32;
    let mut proposals: Vec<Proposal> = Vec::new();
    let mut nearby = Vec::new();
    for &origin in patches {
        nearby.clear();
        for &p in patches {
            let d = p.c - origin.c;
            let r = origin.distance2(d);
            if (0.65..7.).contains(&r) && (0.55..8.).contains(&p.distance2(d)) {
                nearby.push((r, d));
            }
        }
        nearby.sort_unstable_by(|a, b| a.0.total_cmp(&b.0));
        nearby.truncate(8);
        for &(_, a) in &nearby {
            for &(_, b) in &nearby {
                let g = Grid {
                    c: origin.c,
                    a,
                    b,
                    p: 0.,
                    q: 0.,
                };
                if !l.valid(g, image) || !origin.fits(g, V(0., 0.)) {
                    continue;
                }
                // Grow one ring at a time, refitting the perspective at
                // each step. Near 45° the next side continues the grid at a
                // fold; its tiles drift off the refined lattice instead of
                // bending it.
                let pairs = |hits: &[((i32, i32), Patch, f32)]| -> Vec<(V, Patch)> {
                    hits.iter().map(|&((i, j), p, _)| (V(i as f32, j as f32), p)).collect()
                };
                let mut grown = Some(g);
                for reach in 1..n {
                    let Some(current) = grown else { break };
                    let hits = gather(current, patches, reach, 0.27);
                    if hits.len() < [0, 5, 9, 14, 20, 26, 32, 38, 44][reach as usize] {
                        grown = None;
                        break;
                    }
                    grown = fit(current, &pairs(&hits)).filter(|g| l.valid(*g, image));
                }
                let Some(grown) = grown else { continue };
                let hits = gather(grown, patches, n - 1, 0.24);
                // Slide the window: every placement that covers the seed.
                let mut seen = vec![false; (2 * n - 1) as usize * (2 * n - 1) as usize];
                for &((i, j), _, _) in &hits {
                    seen[((j + n - 1) * (2 * n - 1) + i + n - 1) as usize] = true;
                }
                for oy in -(n - 1)..=0 {
                    for ox in -(n - 1)..=0 {
                        let inside = |i: i32, j: i32| (ox..ox + n).contains(&i) && (oy..oy + n).contains(&j);
                        let count = hits.iter().filter(|&&((i, j), _, _)| inside(i, j)).count();
                        if count * 2 < l.n * l.n {
                            continue;
                        }
                        // Each outer row and column must show tiles in about
                        // half its cells: not one stray background patch.
                        let at = |i: i32, j: i32| seen[((j + n - 1) * (2 * n - 1) + i + n - 1) as usize] as i32;
                        let row = |j: i32| (ox..ox + n).map(|i| at(i, j)).sum::<i32>() * 2 >= n - 1;
                        let col = |i: i32| (oy..oy + n).map(|j| at(i, j)).sum::<i32>() * 2 >= n - 1;
                        if !(row(oy) && row(oy + n - 1) && col(ox) && col(ox + n - 1)) {
                            continue;
                        }
                        let centre = V(ox as f32 + l.h, oy as f32 + l.h);
                        let seed = recentre(grown, centre);
                        let window: Vec<(V, Patch)> = hits
                            .iter()
                            .filter(|&&((i, j), _, _)| inside(i, j))
                            .map(|&((i, j), p, _)| (V(i as f32, j as f32) - centre, p))
                            .collect();
                        let Some(grid) = fit(seed, &window) else { continue };
                        if !l.valid(grid, image) {
                            continue;
                        }
                        let mut support = 0.;
                        for &(uv, p) in &window {
                            let error = (grid.inverse(p.c) - uv).sq();
                            support += (1. - 19. * error).max(0.);
                        }
                        if support < 0.42 * (l.n * l.n) as f32 {
                            continue;
                        }
                        let grid = grid.upright();
                        let candidate = Proposal { grid, support };
                        if let Some(old) = proposals.iter_mut().find(|old| {
                            let k = old.grid;
                            k.inverse(grid.c).sq() < 0.09
                                && [grid.a, grid.b].iter().all(|d| {
                                    let V(x, y) = k.inverse(k.c + *d);
                                    x.abs().min(y.abs()) < 0.2 && (x.abs().max(y.abs()) - 1.).abs() < 0.2
                                })
                        }) {
                            if support > old.support {
                                *old = candidate;
                            }
                        } else {
                            proposals.push(candidate);
                        }
                    }
                }
            }
        }
    }
    proposals.sort_unstable_by(|a, b| b.support.total_cmp(&a.support));
    proposals.truncate(48);
    proposals
}

// Contrast along the seams between cells. On stickerless cubes a seam
// between like colours is only a faint groove, so score each line by its
// mean and require most segments, not all, to show an edge.
fn seams(l: &Lattice, image: &Image, g: Grid) -> Option<(f32, f32)> {
    let (mut inner, mut inner_strong, mut inner_count) = (0., 0, 0);
    let (mut outer, mut outer_strong, mut outer_count) = (0., 0, 0);
    let e = l.h + 0.5;
    for normal in [V(1., 0.), V(0., 1.)] {
        let tangent = V(normal.1, normal.0);
        for k in 0..=l.n {
            let line = k as f32 - e;
            let edge = k == 0 || k == l.n;
            let mut line_score = 0.;
            for t in 0..l.n {
                let mut score = 0.;
                for j in -2..=2 {
                    let mid = normal * line + tangent * (t as f32 - l.h + j as f32 * 0.17);
                    score += contrast(image, g.at(mid - normal * 0.18), g.at(mid + normal * 0.18)) * 0.2;
                }
                let strong = (score > 0.28) as usize;
                if edge {
                    outer_strong += strong;
                    outer_count += 1;
                } else {
                    inner_strong += strong;
                    inner_count += 1;
                }
                line_score += score;
            }
            line_score /= l.n as f32;
            if edge {
                outer += line_score;
            } else {
                if line_score < 0.2 {
                    return None;
                }
                inner += line_score;
            }
        }
    }
    let inner = inner / (2 * (l.n - 1)) as f32;
    let outer = outer / 4.;
    (inner_strong * 10 >= inner_count * 6 && outer_strong * 2 >= outer_count).then_some((inner, outer))
}

fn check(l: &Lattice, image: &Image, patches: &[Patch], proposal: Proposal) -> Option<BigDetection> {
    let g = proposal.grid;
    let e = l.h + 1.;
    // A keyboard, a tiled floor or a bigger cube continues the grid exactly
    // past two or more edges. A neighbouring side of the cube is folded
    // away, so at most one edge (seen near 45°) can look continued.
    // One bit per cell along each edge, so split halves don't count twice.
    let mut bits = [0u16; 4];
    for &p in patches {
        let xy = g.inverse(p.c);
        let uv = V(xy.0.round(), xy.1.round());
        if uv.0.abs().max(uv.1.abs()) == e && (uv - xy).sq() < 0.02 && p.fits(g, uv) && fills(g, uv, p) {
            for (i, (along, away)) in [(uv.0, -uv.1), (uv.1, uv.0), (uv.0, uv.1), (uv.1, -uv.0)]
                .into_iter()
                .enumerate()
            {
                if away == e && along.abs() <= l.h {
                    bits[i] |= 1 << (along + l.h) as u32;
                }
            }
        }
    }
    let ring = bits.map(|b| b.count_ones() as usize);
    // Where four cells meet there is a seam, never a tile. On a lattice
    // along the diagonals of the real one, those corners are tile centres.
    let between = patches
        .iter()
        .filter(|p| {
            let V(x, y) = g.inverse(p.c);
            let corner = |t: f32| (t - t.floor() - 0.5).abs() < 0.15 && t.abs() < l.h;
            corner(x) && corner(y)
        })
        .count();
    if between * 4 > l.n * l.n {
        return None;
    }
    if ring.iter().filter(|&&s| s * 3 >= l.n * 2).count() >= 2 {
        return None;
    }
    let count = l.n * l.n;
    let mut points = Vec::with_capacity(count);
    let mut colors = Vec::with_capacity(count);
    let mut uniformity = 0.;
    let middle = count / 2;
    for i in 0..count {
        let uv = l.cell(i);
        let xy = g.at(uv);
        if xy.0.min(xy.1) < 2. || xy.0.max(xy.1) > image.n as f32 - 3. {
            return None;
        }
        let V(x, y) = image.offset + xy * image.scale;
        points.push([x, y]);
        let spacing = if i == middle && l.n % 2 == 1 { 0.11 } else { 0.075 };
        let (rgb, stable) = sample_uv(image, g, uv, spacing)?;
        colors.push(rgb);
        uniformity += stable / count as f32;
    }
    if uniformity < 0.74 {
        return None;
    }
    let (inner, outer) = seams(l, image, g)?;
    // Cube colours are vivid or bright white. Allow a few muted tiles (a
    // white side in shadow), not a whole row of wood or skin.
    let muted = colors.iter().filter(|&&c| !vivid(c)).count();
    if muted > l.n / 2 && (muted >= l.n || inner < 0.7 || outer < 0.55 || proposal.support < 0.75 * count as f32) {
        return None;
    }
    // One colour across the whole grid: nothing proves these are tiles.
    if colors.iter().all(|&c| difference(c, colors[0]) < 30) && inner < 0.5 {
        return None;
    }
    let extension = ring.into_iter().zip(g.depth()).any(|(s, z)| s * 3 >= l.n * 2 && z < -0.02 / e);
    let confidence = (0.32 * uniformity + 0.29 * proposal.support / count as f32 + 0.26 * inner + 0.13 * outer)
        .min(1.)
        - if extension { 0.09 } else { 0. };
    (confidence >= 0.62).then_some(BigDetection {
        colors,
        points,
        confidence,
    })
}

fn overlap(a: [V; 4], b: [V; 4]) -> bool {
    [(a, b), (b, a)].into_iter().all(|(p, q)| {
        (0..4).all(|i| {
            let edge = p[(i + 1) % 4] - p[i];
            q.iter().any(|&v| edge.cross(v - p[i]) > 0.)
        })
    })
}

// Jointly pick up to three sides that don't overlap and share edges
// (see `compatible` for the 3x3).
fn compatible(l: &Lattice, mut faces: Vec<(Grid, BigDetection)>) -> Vec<(Grid, BigDetection)> {
    faces.sort_by(|a, b| b.1.confidence.total_cmp(&a.1.confidence));
    faces.truncate(64);
    let n = faces.len();
    let mut clashes = vec![0u64; n];
    for i in 0..n {
        for j in 0..i {
            if overlap(l.corners(faces[i].0), l.corners(faces[j].0)) || !l.adjacent(faces[i].0, faces[j].0) {
                clashes[i] |= 1 << j;
            }
        }
    }
    let score = |i: usize| faces[i].1.confidence.powi(5);
    let mut best = (0., 0u64);
    for i in 0..n {
        let single = 1 << i;
        if score(i) > best.0 {
            best = (score(i), single);
        }
        for j in i + 1..n {
            if clashes[j] & single != 0 {
                continue;
            }
            let pair = single | (1 << j);
            let value = score(i) + score(j);
            if value > best.0 {
                best = (value, pair);
            }
            for (k, mask) in clashes.iter().enumerate().skip(j + 1) {
                if mask & pair == 0 {
                    if value + score(k) > best.0 {
                        best = (value + score(k), pair | (1 << k));
                    }
                    break;
                }
            }
        }
    }
    faces
        .into_iter()
        .enumerate()
        .filter_map(|(i, d)| (best.1 & (1 << i) != 0).then_some(d))
        .collect()
}

pub(in crate::vision) fn find(frame: &Frame<'_>, n: usize) -> Vec<BigDetection> {
    if !(4..=9).contains(&n) {
        return vec![];
    }
    let l = Lattice::new(n);
    let image = Image::new(frame);
    let mut patches = image.patches_up_to(240);
    // Two like-coloured tiles merged into one patch vote as two.
    let halves: Vec<Patch> = patches.iter().filter_map(|p| p.split()).flatten().collect();
    patches.extend(halves);
    let size = image.n as f32;
    let faces: Vec<(Grid, BigDetection)> = propose(&l, &patches, size)
        .into_iter()
        .filter_map(|p| check(&l, &image, &patches, p).map(|d| (p.grid, d)))
        .collect();
    compatible(&l, faces).into_iter().map(|(_, d)| d).collect()
}

#[cfg(test)]
mod tests;
