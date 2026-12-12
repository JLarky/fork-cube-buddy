use super::{peak, Rgb};

const NEUTRAL: f32 = 0.21;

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

    // White balance can swing a neutral sticker through arbitrary hues.
    // Gradually trade circular hue for saturation as either color fades.
    fn chroma_cost(self, other: Self) -> f32 {
        let weight = ((self.saturation.min(other.saturation) - NEUTRAL) * 2.5).clamp(0.0, 1.0);
        let dh = (self.hue - other.hue).abs();
        let hue = dh.min(360.0 - dh) * weight;
        let sat = (self.saturation - other.saturation) * (65.0 - 25.0 * weight);
        hue * hue + sat * sat
    }

    pub(super) fn cost(self, other: Self) -> f32 {
        let light = (self.value - other.value) * 0.035;
        self.chroma_cost(other) + light * light
    }
}

// The caller orders faces spatially, not by pigment. Exposure can change
// between views, so brightness alone cannot distinguish two centers.
pub(super) fn suspect_centers(centers: &[Color; 6]) -> u8 {
    let mut suspect = 0;
    for (i, &a) in centers.iter().enumerate() {
        // A dark logo or shadow must not become the neutral reference.
        if a.saturation <= NEUTRAL && a.value < 85.0 {
            suspect |= 1 << i;
        }
        for (j, &b) in centers[..i].iter().enumerate() {
            if a.saturation.max(b.saturation) <= NEUTRAL || a.chroma_cost(b) < 7.0 * 7.0 {
                suspect |= (1 << i) | (1 << j);
            }
        }
    }
    suspect
}
