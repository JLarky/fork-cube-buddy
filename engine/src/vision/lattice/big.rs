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
//!
//! From 6x6 up the outer rows are often wider than the inner ones, up to
//! about 1.7 times. So look for the even inner tiles alone too, then measure
//! how wide the rows around them are. Up to 5x5 all rows are equal.
use super::evidence::{contrast, sample_uv};
use super::regions::{vivid, Image, Patch};
use super::{difference, peak, Frame, Grid, Rgb, V};
use serde::Serialize;

#[derive(Debug, Serialize, Clone)]
pub struct BigDetection {
    /// Row-major, n×n.
    pub colors: Vec<Rgb>,
    pub points: Vec<[f32; 2]>,
    pub confidence: f32,
    /// Width of the outer rows, in inner ones.
    pub outer: f32,
}

#[derive(Clone, Copy, Debug)]
struct Proposal {
    grid: Grid,
    support: f32,
    outer: f32,
}

// Positions are in pitches of the inner rows, from the centre.
#[derive(Clone, Copy)]
struct Lattice {
    n: usize,
    h: f32,
    outer: f32,
}

impl Lattice {
    fn new(n: usize, outer: f32) -> Self {
        Lattice {
            n,
            h: (n as f32 - 1.) * 0.5,
            outer,
        }
    }

    fn half(&self) -> f32 {
        self.h - 0.5 + self.outer
    }

    // The middle of a row.
    fn mid(&self, k: usize) -> f32 {
        let wide = (self.outer - 1.) * 0.5;
        k as f32 - self.h + if k == 0 { -wide } else if k == self.n - 1 { wide } else { 0. }
    }

    fn width(&self, k: usize) -> f32 {
        if k == 0 || k == self.n - 1 {
            self.outer
        } else {
            1.
        }
    }

    // The seam before row k.
    fn seam(&self, k: usize) -> f32 {
        if k == 0 {
            -self.half()
        } else if k == self.n {
            self.half()
        } else {
            k as f32 - self.h - 0.5
        }
    }

    // The row around a position, up to the outer edge.
    fn row(&self, t: f32) -> Option<usize> {
        (t.abs() < self.half()).then(|| (t + self.h).round().clamp(0., self.n as f32 - 1.) as usize)
    }

    fn cell(&self, i: usize) -> V {
        V(self.mid(i % self.n), self.mid(i / self.n))
    }

    fn size(&self, i: usize) -> V {
        V(self.width(i % self.n), self.width(i / self.n))
    }

    // Cell pitch and perspective bounds, scaled for a face of n pitches.
    fn valid(&self, g: Grid, image: f32) -> bool {
        let area = g.a.cross(g.b);
        let longest = g.a.sq().max(g.b.sq());
        let span = 2. * self.half();
        (g.p.abs() + g.q.abs()) * self.half() < 0.36
            && longest.sqrt() * span < image * 1.25
            && longest.sqrt() > (image * 0.026).max(8.)
            && area > (g.a.sq() + g.b.sq()) * 0.24
    }

    fn corners(&self, g: Grid) -> [V; 4] {
        let e = self.half() - 0.18;
        [V(-e, -e), V(e, -e), V(e, e), V(-e, e)].map(|uv| g.at(uv))
    }

    // Two sides of one cube share a whole edge (see `adjacent` for the 3x3).
    fn adjacent(&self, g: Grid, other: &Lattice, k: Grid) -> bool {
        let (e, o) = (self.half(), other.half());
        let edge = |g: Grid, e: f32| [V(-e, -e), V(e, -e), V(e, e), V(-e, e)].map(|uv| g.at(uv));
        let (a, b) = (edge(g, e), edge(k, o));
        (0..4).any(|i| {
            (0..4).any(|j| {
                if g.depth()[i] * e < -0.022 || k.depth()[j] * o < -0.022 {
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
        if d > radius * radius || !p.fits(g, uv) || !fills(g, uv, V(1., 1.), p) {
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
fn fills(g: Grid, uv: V, size: V, p: Patch) -> bool {
    let (xx, xy, yy) = p.moments();
    let det = (xx * yy - xy * xy).max(1e-3);
    let (w, h) = (V(size.0 * 0.5, 0.), V(0., size.1 * 0.5));
    let e = g.at(uv + w) - g.at(uv - w);
    let f = g.at(uv + h) - g.at(uv - h);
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
                        let candidate = Proposal { grid, support, outer: 1. };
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

// From the even inner tiles to the whole side: the tiles around them, as
// wide as they are, all four edges alike.
fn widen(n: usize, inner: Grid, patches: &[Patch], image: f32) -> Option<Proposal> {
    let edge = n as f32 * 0.5 - 1.;
    // How wide is the outer row, if this patch is the middle of its tile?
    let width = |V(x, y): V| {
        let (out, along) = (x.abs().max(y.abs()), x.abs().min(y.abs()));
        (along < edge && (edge + 0.45..edge + 0.92).contains(&out)).then_some(2. * (out - edge))
    };
    let mut votes: Vec<f32> = patches.iter().filter_map(|p| width(inner.inverse(p.c))).collect();
    votes.sort_unstable_by(f32::total_cmp);
    // Perspective guessed from the inner tiles alone is a little off.
    let near = |a: f32| votes.iter().filter(move |&&v| (a..a + 0.3).contains(&v));
    let first = votes.iter().copied().max_by_key(|&a| near(a).count())?;
    let mut outer = near(first).sum::<f32>() / near(first).count() as f32;
    let mut grid = inner;
    let mut hits: Vec<(usize, Patch, f32)> = Vec::new();
    for round in 0..6 {
        outer = outer.clamp(1., 1.75);
        let l = Lattice::new(n, outer);
        hits.clear();
        for &p in patches {
            let xy = grid.inverse(p.c);
            let (Some(i), Some(j)) = (l.row(xy.0), l.row(xy.1)) else { continue };
            let k = j * n + i;
            let (uv, size) = (l.cell(k), l.size(k));
            let d = (xy - uv).sq();
            let radius = if round < 3 { 0.4 } else { 0.27 };
            if d > radius * radius || !p.fits_tile(grid, uv, size) || !fills(grid, uv, size, p) {
                continue;
            }
            match hits.iter_mut().find(|hit| hit.0 == k) {
                Some(hit) if d < hit.2 => *hit = (k, p, d),
                Some(_) => {}
                None => hits.push((k, p, d)),
            }
        }
        let matches: Vec<(V, Patch)> = hits.iter().map(|&(k, p, _)| (l.cell(k), p)).collect();
        grid = fit(grid, &matches).filter(|g| l.valid(*g, image))?;
        let mut widths: Vec<f32> = hits.iter().filter_map(|&(_, p, _)| width(grid.inverse(p.c))).collect();
        if widths.len() < n {
            return None;
        }
        widths.sort_unstable_by(f32::total_cmp);
        outer = widths[widths.len() / 2];
    }
    if !(0.94..1.8).contains(&outer) {
        return None;
    }
    if outer < 1.06 {
        outer = 1.;
    }
    let l = Lattice::new(n, outer);
    let covered = |on: &dyn Fn(usize) -> bool| hits.iter().filter(|hit| on(hit.0)).count() * 2 >= n - 1;
    if !(covered(&|k| k < n) && covered(&|k| k >= n * (n - 1)) && covered(&|k| k % n == 0) && covered(&|k| k % n == n - 1)) {
        return None;
    }
    let support = hits
        .iter()
        .map(|&(k, p, _)| (1. - 19. * (grid.inverse(p.c) - l.cell(k)).sq()).max(0.))
        .sum::<f32>();
    (support >= 0.42 * (n * n) as f32).then_some(Proposal {
        grid: grid.upright(),
        support,
        outer,
    })
}

// Contrast along the seams between cells. On stickerless cubes a seam
// between like colours is only a faint groove, so score each line by its
// mean and require most segments, not all, to show an edge.
fn seams(l: &Lattice, image: &Image, g: Grid) -> Option<(f32, f32)> {
    let (mut inner, mut inner_strong, mut inner_count) = (0., 0, 0);
    let (mut outer, mut outer_strong, mut outer_count) = (0., 0, 0);
    for normal in [V(1., 0.), V(0., 1.)] {
        let tangent = V(normal.1, normal.0);
        for k in 0..=l.n {
            let line = l.seam(k);
            let edge = k == 0 || k == l.n;
            let mut line_score = 0.;
            for t in 0..l.n {
                let mut score = 0.;
                for j in -2..=2 {
                    let mid = normal * line + tangent * (l.mid(t) + j as f32 * 0.17 * l.width(t));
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

// White tiles in lamp light: one pale warm colour, beside at least two vivid ones.
fn beige(muted: &[Rgb], colors: &[Rgb]) -> bool {
    let pale = |c: Rgb| c[0] > 96 && c[0] >= c[1] && c[1] >= c[2] && c[2] as f32 > c[0] as f32 * 0.52;
    let mut middle = muted.to_vec();
    middle.sort_unstable_by_key(|&c| c.iter().map(|&x| x as u16).sum::<u16>());
    let middle = middle[middle.len() / 2];
    let bright: Vec<Rgb> = colors
        .iter()
        .copied()
        .filter(|&c| vivid(c) && (peak(c) as f32) * 0.55 > c.into_iter().min().unwrap() as f32)
        .collect();
    muted.iter().all(|&c| pale(c) && difference(c, middle) < 42)
        && bright.len() * 3 >= colors.len()
        && bright.iter().filter(|&&c| difference(c, bright[0]) > 60).count() >= 3
}

fn check(l: &Lattice, image: &Image, patches: &[Patch], proposal: Proposal) -> Option<BigDetection> {
    let g = proposal.grid;
    let e = l.half() + 0.5;
    // A keyboard, a tiled floor or a bigger cube continues the grid exactly
    // past two or more edges. A neighbouring side of the cube is folded
    // away, so at most one edge (seen near 45°) can look continued.
    // One bit per cell along each edge, so split halves don't count twice.
    let mut bits = [0u16; 4];
    for &p in patches {
        let xy = g.inverse(p.c);
        for (i, (along, away)) in [(xy.0, -xy.1), (xy.1, xy.0), (xy.0, xy.1), (xy.1, -xy.0)].into_iter().enumerate() {
            let Some(k) = l.row(along).filter(|_| (away - e).abs() < 0.15) else { continue };
            let off = V(along - l.mid(k), away - e).sq();
            let (uv, size) = match i {
                0 => (V(l.mid(k), -e), V(l.width(k), 1.)),
                1 => (V(e, l.mid(k)), V(1., l.width(k))),
                2 => (V(l.mid(k), e), V(l.width(k), 1.)),
                _ => (V(-e, l.mid(k)), V(1., l.width(k))),
            };
            if off < 0.02 && p.fits_tile(g, uv, size) && fills(g, uv, size, p) {
                bits[i] |= 1 << k;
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
            let corner = |t: f32| (1..l.n).any(|k| (t - l.seam(k)).abs() < 0.15);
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
    // white side in shadow), not a whole row of wood or skin. A side in
    // warm shade shows all its white tiles in one beige: allow any number
    // of those, on a clean grid with enough vivid colours around them.
    let muted: Vec<Rgb> = colors.iter().copied().filter(|&c| !vivid(c)).collect();
    if muted.len() > l.n / 2
        && (muted.len() >= l.n || inner < 0.7 || outer < 0.55 || proposal.support < 0.75 * count as f32)
        && !(inner > 0.75 && outer > 0.7 && proposal.support > 0.7 * count as f32 && beige(&muted, &colors))
    {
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
        outer: l.outer,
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
fn compatible(mut faces: Vec<(Grid, BigDetection)>) -> Vec<(Grid, BigDetection)> {
    faces.sort_by(|a, b| b.1.confidence.total_cmp(&a.1.confidence));
    faces.truncate(64);
    let n = faces.len();
    let mut clashes = vec![0u64; n];
    let shape = |d: &BigDetection| Lattice::new((d.colors.len() as f32).sqrt() as usize, d.outer);
    for i in 0..n {
        for j in 0..i {
            let (l, k) = (shape(&faces[i].1), shape(&faces[j].1));
            if overlap(l.corners(faces[i].0), k.corners(faces[j].0)) || !l.adjacent(faces[i].0, &k, faces[j].0) {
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
    let image = Image::new(frame);
    let mut patches = image.patches_up_to(240);
    // Two like-coloured tiles merged into one patch vote as two.
    let halves: Vec<Patch> = patches.iter().filter_map(|p| p.split()).flatten().collect();
    patches.extend(halves);
    let size = image.n as f32;
    let mut proposals = propose(&Lattice::new(n, 1.), &patches, size);
    if n >= 6 {
        let inner = propose(&Lattice::new(n - 2, 1.), &patches, size);
        proposals.extend(inner.into_iter().filter_map(|p| widen(n, p.grid, &patches, size)));
    }
    let mut faces: Vec<(Grid, BigDetection)> = proposals
        .iter()
        .filter_map(|&p| check(&Lattice::new(n, p.outer), &image, &patches, p).map(|d| (p.grid, d)))
        .collect();
    // An even grid also half fits slightly wider outer rows.
    let wide: Vec<(Grid, f32)> = faces.iter().filter(|f| f.1.outer > 1.).map(|f| (f.0, f.1.confidence)).collect();
    faces.retain(|(g, d)| {
        d.outer > 1. || !wide.iter().any(|(w, c)| w.inverse(g.c).sq() < 0.09 && *c > d.confidence - 0.03)
    });
    // The middle of a 7x7 with wide outer rows looks like a lone 5x5.
    if n < 6 && !faces.is_empty() {
        let l = Lattice::new(n, 1.);
        for p in proposals.iter().filter_map(|p| widen(n + 2, p.grid, &patches, size)) {
            let big = Lattice::new(n + 2, p.outer);
            if check(&big, &image, &patches, p).is_some_and(|d| d.confidence > 0.8) {
                faces.retain(|(g, _)| !overlap(l.corners(*g), big.corners(p.grid)));
            }
        }
    }
    compatible(faces).into_iter().map(|(_, d)| d).collect()
}

/// When no whole side is found: how big are the tiles of a cube in the
/// picture, as a share of it? Zero if there are none. Nine coloured tiles
/// in a square are enough.
pub(in crate::vision) fn tiles(frame: &Frame<'_>) -> f32 {
    let l = Lattice::new(3, 1.);
    let image = Image::new(frame);
    let size = image.n as f32;
    propose(&l, &image.patches_up_to(240), size)
        .iter()
        .find(|p| {
            let colors: Vec<Rgb> = (0..9)
                .filter_map(|i| sample_uv(&image, p.grid, l.cell(i), 0.075))
                .filter(|&(rgb, stable)| stable > 0.6 && vivid(rgb))
                .map(|s| s.0)
                .collect();
            colors.len() == 9
                && colors.iter().any(|&c| difference(c, colors[0]) > 60)
                && seams(&l, &image, p.grid).is_some_and(|(inner, _)| inner > 0.6)
        })
        .map_or(0., |p| p.grid.a.cross(p.grid.b).sqrt() / size)
}

#[cfg(test)]
mod tests;
