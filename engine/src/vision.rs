//! Multi-view cube scanning and reconstruction.
use serde::Serialize;

mod assemble;
mod assemble_big;
mod classify;
mod lattice;
pub use assemble::assemble;
pub use assemble_big::assemble_big;
#[cfg(test)]
mod tests;

#[derive(Debug, Serialize)]
pub struct Detection {
    pub colors: [[u8; 3]; 9],
    pub points: [[f32; 2]; 9],
    pub confidence: f32,
}

type Rgb = [u8; 3];

fn difference(a: Rgb, b: Rgb) -> u8 {
    a[0].abs_diff(b[0])
        .max(a[1].abs_diff(b[1]))
        .max(a[2].abs_diff(b[2]))
}

fn peak(c: Rgb) -> u8 {
    c[0].max(c[1]).max(c[2])
}

struct Frame<'a> {
    rgba: &'a [u8],
    width: usize,
    height: usize,
    side: f32,
}

pub fn detect_all(rgba: &[u8], width: usize, height: usize) -> Vec<Detection> {
    detect(rgba, width, height, false)
}

pub(crate) fn detect(rgba: &[u8], width: usize, height: usize, live: bool) -> Vec<Detection> {
    let side = width.min(height) as f32;
    if side < 96.0
        || width
            .checked_mul(height)
            .and_then(|n| n.checked_mul(4))
            .is_none_or(|n| n > rgba.len())
    {
        return vec![];
    }
    let frame = Frame {
        rgba,
        width,
        height,
        side,
    };
    if live {
        lattice::live::find(&frame)
    } else {
        lattice::find(&frame)
    }
}

pub use lattice::two::Corner;

/// Find a 2x2 cube corner: up to three faces of four stickers.
pub fn detect2(rgba: &[u8], width: usize, height: usize) -> Vec<Corner> {
    let side = width.min(height) as f32;
    if side < 96.0 || width * height * 4 > rgba.len() {
        return vec![];
    }
    lattice::two::find(&Frame { rgba, width, height, side })
}

pub use lattice::big::BigDetection;

/// Find whole sides of an N×N cube (4 to 9), each as n×n row-major samples.
pub fn detect_big(rgba: &[u8], width: usize, height: usize, n: usize) -> Vec<BigDetection> {
    let side = width.min(height) as f32;
    if side < 96.0
        || width
            .checked_mul(height)
            .and_then(|k| k.checked_mul(4))
            .is_none_or(|k| k > rgba.len())
    {
        return vec![];
    }
    lattice::big::find(&Frame { rgba, width, height, side }, n)
}
