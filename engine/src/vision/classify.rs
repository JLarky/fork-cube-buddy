use super::{peak, Rgb};

#[derive(Clone, Copy)]
pub(super) struct Color {
    pub(super) hue: f32,
    pub(super) saturation: f32,
    pub(super) value: f32,
}

impl Color {
    pub(super) fn new(rgb: Rgb) -> Self {
        let [r, g, b] = rgb.map(f32::from);
        let value = peak(rgb) as f32;
        let range = value - r.min(g).min(b);
        let hue = if range == 0.0 {
            0.0
        } else if value == r {
            ((g - b) / range).rem_euclid(6.0)
        } else if value == g {
            (b - r) / range + 2.0
        } else {
            (r - g) / range + 4.0
        } * 60.0;
        Self {
            hue,
            saturation: range / value.max(1.0),
            value,
        }
    }

    // Exposure changes as each new face fills the frame. Use a circular hue
    // distance, ignore the hue of white and give brightness very little weight.
    pub(super) fn cost(self, center: Self, white: bool) -> f32 {
        let dh = (self.hue - center.hue).abs();
        let hue = if white { 0.0 } else { dh.min(360.0 - dh) };
        let sat = (self.saturation - center.saturation) * if white { 65.0 } else { 40.0 };
        let light = (self.value - center.value) * 0.035;
        hue * hue + sat * sat + light * light
    }
}

pub(super) fn centers_ok([u, r, f, d, l, b]: [Color; 6]) -> bool {
    // Broad sanity limits only: reject the wrong face order and centers too
    // close to distinguish. Actual matching is against this cube's centers.
    let red = if r.hue > 180.0 { r.hue - 360.0 } else { r.hue };
    u.saturation < 0.45
        && u.value >= 85.0
        && [r, f, d, l, b].iter().all(|c| c.saturation >= 0.38)
        && (-37.0..=20.0).contains(&red)
        && (4.0..=50.0).contains(&l.hue)
        && (35.0..=86.0).contains(&d.hue)
        && (78.0..=179.0).contains(&f.hue)
        && (170.0..=265.0).contains(&b.hue)
        && l.hue - red >= 7.0
        && d.hue - l.hue >= 7.0
        && f.hue - d.hue >= 15.0
        && b.hue - f.hue >= 15.0
}
