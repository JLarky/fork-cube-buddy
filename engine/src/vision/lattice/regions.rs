use super::{difference, peak, Frame, Grid, Rgb, V};

pub(super) struct Image {
    pub n: usize,
    pub scale: f32,
    pub offset: V,
    pixels: Vec<Rgb>,
}

/// The second central moment of a uniform parallelogram, times twelve,
/// is aaᵀ+bbᵀ for its edge vectors a,b. Rounded corners, erosion by the
/// contrast mask, and logos shrink or distort this a little.
#[derive(Clone, Copy, Debug)]
pub(super) struct Patch {
    pub c: V,
    xx: f32,
    xy: f32,
    yy: f32,
    det: f32,
    quality: f32,
}

impl Patch {
    // Twelve times the second central moments: aaᵀ+bbᵀ for edges a, b.
    pub fn moments(self) -> (f32, f32, f32) {
        (self.xx, self.xy, self.yy)
    }

    // Cholesky factor of the moment matrix aaᵀ+bbᵀ.
    pub fn axes(self) -> (V, V) {
        let w = self.xx.sqrt();
        (V(w, self.xy / w), V(0., self.det.sqrt() / w))
    }

    // Two like-coloured tiles side by side merge into one patch on a
    // stickerless cube. Split a patch about twice as long as wide.
    pub fn split(self) -> Option<[Patch; 2]> {
        let tr = self.xx + self.yy;
        let disc = ((self.xx - self.yy).powi(2) * 0.25 + self.xy * self.xy).sqrt();
        let (long, short) = (tr * 0.5 + disc, tr * 0.5 - disc);
        if short <= 0. || !(2.5..6.5).contains(&(long / short)) {
            return None;
        }
        let angle = 0.5 * (2. * self.xy).atan2(self.xx - self.yy);
        let axis = V(angle.cos(), angle.sin());
        // Twelve times the second moment is the squared length.
        let half = long.sqrt() * 0.25;
        let quarter = long * 0.25;
        let (c, s2) = (axis.0, axis.1);
        let xx = quarter * c * c + short * s2 * s2;
        let yy = quarter * s2 * s2 + short * c * c;
        let xy = (quarter - short) * c * s2;
        let part = |c: V| Patch { c, xx, xy, yy, det: xx * yy - xy * xy, quality: self.quality * 0.5 };
        Some([part(self.c + axis * half), part(self.c - axis * half)])
    }

    pub fn distance2(self, V(x, y): V) -> f32 {
        (self.yy * x * x + self.xx * y * y - 2. * self.xy * x * y) / self.det
    }

    pub fn fits(self, g: Grid, uv: V) -> bool {
        self.fits_tile(g, uv, V(1., 1.))
    }

    pub fn fits_tile(self, g: Grid, uv: V, size: V) -> bool {
        // Pull the ellipse back through the local Jacobian. Both squared
        // principal diameters must be consistent with a single cell, not a
        // diagonal straddling several cells or a tiny patch of background.
        let depth = 1. + uv.0 * g.p + uv.1 * g.q;
        let offset = g.at(uv) - g.c;
        let a = (g.a - offset * g.p) * (size.0 / depth);
        let b = (g.b - offset * g.q) * (size.1 / depth);
        let trace = self.distance2(a) + self.distance2(b);
        let det = a.cross(b).powi(2) / self.det;
        let largest = 0.5 * (trace + (trace * trace - 4. * det).max(0.).sqrt());
        largest < 14. && det > largest * 0.58 && det < 49.
    }
}

impl Image {
    pub fn new(f: &Frame<'_>) -> Self {
        // Cap work on high resolution photos without shrinking the camera
        // worker's normal 360x360 crop. Preserve the crop-to-frame transform.
        let n = (f.side as usize).min(480);
        let scale = f.side / n as f32;
        let offset = V(
            (f.width as f32 - f.side + scale - 1.) * 0.5,
            (f.height as f32 - f.side + scale - 1.) * 0.5,
        );
        let mut pixels = Vec::with_capacity(n * n);
        for y in 0..n {
            let start = (offset.1 + scale * y as f32).round() as usize * f.width;
            for x in 0..n {
                let i = (start + (offset.0 + scale * x as f32).round() as usize) * 4;
                pixels.push([f.rgba[i], f.rgba[i + 1], f.rgba[i + 2]]);
            }
        }
        // Low-pass before measuring local contrast. The separable filter
        // preserves even a one-pixel dark valley between like colours.
        let mut tmp = pixels.clone();
        for d in [1, n] {
            for i in d..n * n - d {
                tmp[i] = std::array::from_fn(|c| {
                    ((pixels[i - d][c] as u16
                        + 2 * pixels[i][c] as u16
                        + pixels[i + d][c] as u16
                        + 2)
                        / 4) as u8
                });
            }
            std::mem::swap(&mut pixels, &mut tmp);
        }
        Self {
            n,
            scale,
            offset,
            pixels,
        }
    }

    pub fn at(&self, V(x, y): V) -> Rgb {
        self.pixels
            [((y + 0.5) as usize).min(self.n - 1) * self.n + ((x + 0.5) as usize).min(self.n - 1)]
    }

    pub fn patches(&self) -> Vec<Patch> {
        self.patches_up_to(80)
    }

    // Big cubes show up to three sides of 49 tiles; let them keep more.
    pub fn patches_up_to(&self, limit: usize) -> Vec<Patch> {
        let n = self.n;
        let mut edges = vec![255; n * n];
        // Compare both to the opposite sample (colour steps) and to the
        // centre (plastic gutters). Use several isolevels: the faint shaded
        // side of a cube may sit beside a very bright, reflective side.
        let p = &self.pixels;
        for y in 2..n - 2 {
            for i in y * n + 2..(y + 1) * n - 2 {
                let span = |d: usize| {
                    difference(p[i - d], p[i + d])
                        .max(difference(p[i], p[i - d]))
                        .max(difference(p[i], p[i + d]))
                };
                edges[i] = span(2).max(span(2 * n));
            }
        }
        let mut patches = vec![];
        let mut mask = vec![false; n * n];
        let mut stack = Vec::new();
        for threshold in [5, 10, 23, 48] {
            for (m, &e) in mask.iter_mut().zip(&edges) {
                *m = e < threshold;
            }
            // Bridge small breaks in faint same-colour seams at low
            // thresholds; erosion costs a pixel around all contours.
            if threshold <= 10 {
                for i in n..n * (n - 1) {
                    mask[i] &= edges[i - 1]
                        .max(edges[i + 1])
                        .max(edges[i - n])
                        .max(edges[i + n])
                        < threshold;
                }
            }
            for i in 0..n * n {
                if !mask[i] {
                    continue;
                }
                mask[i] = false;
                stack.push(i);
                let mut count = 0;
                let (mut sx, mut sy, mut xx, mut xy, mut yy) = (0i64, 0i64, 0i64, 0i64, 0i64);
                while let Some(k) = stack.pop() {
                    let (x, y) = ((k % n) as i64, (k / n) as i64);
                    count += 1;
                    sx += x;
                    sy += y;
                    xx += x * x;
                    yy += y * y;
                    xy += x * y;
                    // The contrast mask has an impassable two pixel rim.
                    for j in [k - 1, k + 1, k - n, k + n] {
                        if mask[j] {
                            mask[j] = false;
                            stack.push(j);
                        }
                    }
                }
                if count < (n * n / 3000).max(18) || count > n * n / 6 {
                    continue;
                }
                let area = count as f32;
                let c = V(sx as f32 / area, sy as f32 / area);
                let moment = |s, a, b| 12. * ((s * count as i64 - a * b) as f32) / (area * area);
                let (xx, xy, yy) = (
                    moment(xx, sx, sx) + 1.,
                    moment(xy, sx, sy),
                    moment(yy, sy, sy) + 1.,
                );
                let det = xx * yy - xy * xy;
                let compactness = area / det.sqrt();
                if compactness < 0.46 || det < 0.032 * (xx + yy).powi(2) || peak(self.at(c)) < 22 {
                    continue;
                }
                patches.push(Patch {
                    c,
                    xx,
                    xy,
                    yy,
                    det,
                    quality: compactness * area.sqrt() * if vivid(self.at(c)) { 2.0 } else { 1.0 },
                });
            }
        }
        // A patch surviving several isolevels should cast just one vote.
        patches.sort_unstable_by(|a, b| b.quality.total_cmp(&a.quality));
        let mut unique: Vec<Patch> = Vec::new();
        for p in patches {
            if !unique
                .iter()
                .any(|q| q.distance2(p.c - q.c) < 0.12 && p.distance2(p.c - q.c) < 0.12)
            {
                unique.push(p);
                if unique.len() == limit {
                    break;
                }
            }
        }
        unique
    }
}

// Most sticker pigments are very saturated, or nearly neutral white. A
// weak colour prior keeps wood, hands and other mid-chroma clutter from
// crowding out the actual cube in the bounded patch pool.
pub(super) fn vivid(rgb: Rgb) -> bool {
    let hi = peak(rgb) as f32;
    let lo = rgb[0].min(rgb[1]).min(rgb[2]) as f32;
    lo < hi * 0.55 || (lo > hi * 0.77 && hi > 96.)
}
