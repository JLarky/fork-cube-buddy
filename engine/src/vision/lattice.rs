//! Free-pose detector. A sticker needn't have four visible straight edges:
//! find patches of low colour variation, then let *other* patches vote for
//! the missing ones. Only commit to a lattice after checking both the image
//! under it and the image along its predicted seams.
use super::{difference, peak, Detection, Frame, Rgb};
use std::ops::{Add, Mul, Sub};

pub(super) mod big;
mod evidence;
pub(super) mod live;
pub(super) mod two;
mod regions;
#[cfg(test)]
mod tests;
use regions::{Image, Patch};

#[derive(Clone, Copy, Default, Debug)]
struct V(f32, f32);

impl Add for V {
    type Output = V;
    fn add(self, b: V) -> V {
        V(self.0 + b.0, self.1 + b.1)
    }
}
impl Sub for V {
    type Output = V;
    fn sub(self, b: V) -> V {
        V(self.0 - b.0, self.1 - b.1)
    }
}
impl Mul<f32> for V {
    type Output = V;
    fn mul(self, s: f32) -> V {
        V(self.0 * s, self.1 * s)
    }
}
impl V {
    fn cross(self, b: V) -> f32 {
        self.0 * b.1 - self.1 * b.0
    }
    fn sq(self) -> f32 {
        self.0 * self.0 + self.1 * self.1
    }
}

fn cell(i: usize) -> V {
    V((i % 3) as f32 - 1., (i / 3) as f32 - 1.)
}

/// Coordinates in cell pitches from the central sticker. a,b are the
/// derivatives there; p,q describe convergence of parallel lines.
#[derive(Clone, Copy, Debug)]
struct Grid {
    c: V,
    a: V,
    b: V,
    p: f32,
    q: f32,
}
impl Grid {
    fn at(self, V(u, v): V) -> V {
        self.c + (self.a * u + self.b * v) * (1. / (1. + self.p * u + self.q * v))
    }

    fn inverse(self, xy: V) -> V {
        let d = xy - self.c;
        let u = d.cross(self.b);
        let v = self.a.cross(d);
        V(u, v) * (1. / (self.a.cross(self.b) - self.p * u - self.q * v))
    }

    fn valid(self, n: f32) -> bool {
        let area = self.a.cross(self.b);
        let longest = self.a.sq().max(self.b.sq());
        // Bound foreshortening by the smallest singular value and make
        // sure no corner can approach the vanishing line.
        self.p.abs() + self.q.abs() < 0.245
            && longest < (n * 0.405).powi(2)
            && longest > (n * 0.044).powi(2)
            && area > (self.a.sq() + self.b.sq()) * 0.24
            && area > longest.sqrt() * (n * 0.023).max(6.)
    }

    // Pick the quarter-turn closest to screen axes. Never reflect a face.
    fn upright(mut self) -> Self {
        for _ in 0..3 {
            if self.a.0 + self.b.1 >= (self.b.0 - self.a.1).abs() {
                break;
            }
            (self.a, self.b) = (self.b, self.a * (-1.));
            (self.p, self.q) = (self.q, -self.p);
        }
        self
    }

    // Derivative of projective depth along the inward normal at each
    // edge (top, right, bottom, left). Positive on the near edges.
    fn depth(self) -> [f32; 4] {
        [self.q, -self.p, -self.q, self.p]
    }

    fn corners(self) -> [V; 4] {
        [0, 2, 8, 6].map(|i| self.at(cell(i) * 1.32))
    }
}

// Fit in local cell units, not image pixels. Linearize a homography by
// multiplying both coordinates by its denominator. A weak zero-perspective
// prior stops sparse, noisy matches from flinging the far corners away.
fn fit(g: Grid, matches: &[Option<Patch>; 9]) -> Option<Grid> {
    let mut m = [[0f32; 9]; 8];
    let base = Grid { p: 0., q: 0., ..g };
    for (i, p) in matches.iter().enumerate() {
        let Some(p) = p else { continue };
        let V(u, v) = cell(i);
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
    // Symmetric elimination; only the upper triangle is stored.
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

#[derive(Clone, Copy)]
struct Proposal {
    grid: Grid,
    support: f32,
}

// Assign a patch to at most one sticker. Re-estimate after the first fit:
// perspective can displace an entire row relative to an affine seed.
fn assign(g: Grid, patches: &[Patch], radius: f32) -> [Option<Patch>; 9] {
    let mut hits = [None; 9];
    let mut distances = [radius * radius; 9];
    for &p in patches {
        let V(x, y) = g.inverse(p.c);
        if x.abs().max(y.abs()) > 1.4 {
            continue;
        }
        let i = (x + 1.5) as usize + 3 * (y + 1.5) as usize;
        let d = (V(x, y) - cell(i)).sq();
        if d < distances[i] && p.fits(g, cell(i)) {
            distances[i] = d;
            hits[i] = Some(p);
        }
    }
    hits
}

fn spans(hits: &[Option<Patch>; 9]) -> bool {
    hits.iter().flatten().count() >= 5
        && [0, 2].iter().all(|&k| {
            (0..3).any(|i| hits[k * 3 + i].is_some()) && (0..3).any(|i| hits[i * 3 + k].is_some())
        })
}

fn propose(patches: &[Patch], n: f32) -> Vec<Proposal> {
    let mut proposals: Vec<Proposal> = Vec::new();
    let mut nearby = Vec::new();
    for &origin in patches {
        // Every L of three neighbours is an affine hypothesis. Nearest
        // means in the metric of the patch's second moments: the two axes
        // of a heavily tilted face can have very different pixel lengths.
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
                let mut g = Grid {
                    c: origin.c,
                    a,
                    b,
                    p: 0.,
                    q: 0.,
                };
                if !g.valid(n) || !origin.fits(g, V(0., 0.)) {
                    continue;
                }
                for shift in [V(0., 0.), a, b, a + b] {
                    g.c = origin.c + shift;
                    let hits = assign(g, patches, 0.36);
                    if !spans(&hits) {
                        continue;
                    }
                    let Some(first) = fit(g, &hits) else { continue };
                    if !first.valid(n) {
                        continue;
                    }
                    let hits = assign(first, patches, 0.205);
                    if !spans(&hits) {
                        continue;
                    }
                    let Some(grid) = fit(first, &hits) else {
                        continue;
                    };
                    if !grid.valid(n) {
                        continue;
                    }
                    let mut support = 0.;
                    for (i, p) in hits.iter().enumerate() {
                        if let Some(p) = p {
                            let error = (grid.inverse(p.c) - cell(i)).sq();
                            support += (1. - 19. * error).max(0.);
                        }
                    }
                    if support < 4.35 {
                        continue;
                    }
                    // Suppress repeated votes for the same lattice before
                    // expensive colour and seam checks. Keep shifted grids:
                    // two abutting faces can form an apparent 3x6 array.
                    let grid = grid.upright();
                    let candidate = Proposal { grid, support };
                    if let Some(old) = proposals.iter_mut().find(|old| {
                        let h = old.grid;
                        h.inverse(grid.c).sq() < 0.09
                            && [grid.a, grid.b].iter().all(|d| {
                                let V(x, y) = h.inverse(h.c + *d);
                                x.abs().min(y.abs()) < 0.31
                                    && (x.abs().max(y.abs()) - 1.).abs() < 0.28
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
    proposals.sort_unstable_by(|a, b| b.support.total_cmp(&a.support));
    proposals.truncate(40);
    proposals
}

// Separating axes on slightly inset outlines leave room for jitter at a
// shared edge. Normals point inward since all grids have positive winding.
fn overlap(a: [V; 4], b: [V; 4]) -> bool {
    [(a, b), (b, a)].into_iter().all(|(p, q)| {
        (0..4).all(|i| {
            let edge = p[(i + 1) % 4] - p[i];
            q.iter().any(|&v| edge.cross(v - p[i]) > 0.)
        })
    })
}

// Two visible sides of one cube must have a common edge. This also
// disambiguates a lattice shifted one column *away* from the ridge.
fn adjacent(g: Grid, h: Grid) -> bool {
    let edge = |g: Grid| [0, 2, 8, 6].map(|i| g.at(cell(i) * 1.5));
    let (a, b) = (edge(g), edge(h));
    (0..4).any(|i| {
        (0..4).any(|j| {
            // Both planes should recede away from the shared edge, not rise
            // towards the camera across the middle of a proposed face.
            if g.depth()[i] < -0.015 || h.depth()[j] < -0.015 {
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

pub(super) fn find(frame: &Frame<'_>) -> Vec<Detection> {
    let image = Image::new(frame);
    let patches = image.patches();
    select(&image, &patches, &propose(&patches, image.n as f32))
        .into_iter()
        .map(|(_, d)| d)
        .collect()
}

fn select(image: &Image, patches: &[Patch], proposals: &[Proposal]) -> Vec<(Grid, Detection)> {
    let faces = proposals
        .iter()
        .copied()
        .filter_map(|p| evidence::check(image, patches, p).map(|d| (p.grid, d)))
        .collect();
    compatible(faces)
}

fn compatible(mut faces: Vec<(Grid, Detection)>) -> Vec<(Grid, Detection)> {
    faces.sort_by(|a, b| b.1.confidence.total_cmp(&a.1.confidence));
    // Select jointly, not greedily: a perfect but shifted grid across a
    // ridge should never beat the two faces on either side of it. Keep
    // one bit per candidate in the clash masks below.
    faces.truncate(64);
    let n = faces.len();
    let mut clashes = vec![0u64; n];
    for i in 0..n {
        for j in 0..i {
            if overlap(faces[i].0.corners(), faces[j].0.corners())
                || !adjacent(faces[i].0, faces[j].0)
            {
                clashes[i] |= 1 << j;
            }
        }
    }
    // Several mediocre partial fits must not outweigh one excellent one.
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
