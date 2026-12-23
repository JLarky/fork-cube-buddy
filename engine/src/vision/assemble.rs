//! Jointly infer the missing camera rolls and any borderline sticker colors.
use super::classify::{suspect_centers, Color};
use crate::cube::{self, CORNERS, EDGES};
use serde::Serialize;
use std::collections::BTreeMap;

const FACES: &[u8; 6] = b"URFDLB";
// Neighbors clockwise from 12 o'clock, viewed from outside. A neighbor at
// the top of a photo must rotate clockwise to its index in this list.
pub(super) const AROUND: [&[u8; 4]; 6] = [b"BRFL", b"UBDF", b"URDL", b"FRBL", b"UFDB", b"ULDR"];
const CW: [usize; 9] = [6, 3, 0, 7, 4, 1, 8, 5, 2];

#[derive(Debug, Serialize)]
pub struct Assembly {
    pub state: String,
    pub rotations: [u8; 6],
    /// Sides with doubtful colors, even after accounting for camera roll.
    pub uncertain: String,
    pub alternatives: usize,
    /// Sides whose rolls differ among the cubes that fit.
    pub loose: String,
    /// Two neighbors to see together next.
    pub seam: String,
}

impl Assembly {
    pub(super) fn new(
        state: String,
        rotations: [u8; 6],
        uncertain: u8,
        alternatives: usize,
        ways: &[[u8; 6]],
    ) -> Self {
        let loose = (0..6)
            .filter(|&f| ways.iter().any(|w| w[f] != rotations[f]))
            .fold(0, |m, f| m | 1 << f);
        Self {
            state,
            rotations,
            uncertain: letters(uncertain),
            alternatives,
            loose: letters(loose),
            seam: if ways.len() > 1 { best_seam(ways) } else { String::new() },
        }
    }
}

// Of neighbouring sides, the two whose shared edge leaves the fewest cubes
// in the worst case. Empty if no edge tells them apart.
fn best_seam(ways: &[[u8; 6]]) -> String {
    let mut best = (ways.len(), String::new());
    for a in 0..6 {
        for b in (a + 1..6).filter(|b| b % 3 != a % 3) {
            let mut classes = [0; 16];
            for way in ways {
                classes[(way[a] * 4 + way[b]) as usize] += 1;
            }
            let most = *classes.iter().max().unwrap();
            if most < best.0 {
                best = (most, letters(1 << a | 1 << b));
            }
        }
    }
    best.1
}

pub(super) fn letters(mask: u8) -> String {
    (0..6)
        .filter(|i| mask & (1 << i) != 0)
        .map(|i| FACES[i] as char)
        .collect()
}

#[derive(Clone, Copy, PartialEq)]
struct Sticker {
    nearest: u8,
    // Extra cost over the best color, or MAX if not credible.
    penalty: [u16; 6],
}

fn costs(color: Color, centers: &[Color; 6]) -> [f32; 6] {
    centers.map(|center| color.cost(center))
}

fn nearest(costs: &[f32; 6]) -> usize {
    (0..6)
        .min_by(|&a, &b| costs[a].total_cmp(&costs[b]))
        .unwrap()
}

// A center may be the only sample of its color in a particular exposure.
// Pull each reference toward the median of its cluster, unwrapping red at 0°.
fn calibrate(colors: &[Color; 54], centers: [Color; 6]) -> [Color; 6] {
    let labels = colors.map(|c| nearest(&costs(c, &centers)));
    let adjusted = std::array::from_fn(|i| {
        let mut center = centers[i];
        let mut group: Vec<_> = colors
            .iter()
            .zip(labels)
            .filter_map(|(&c, label)| (label == i).then_some(c))
            .collect();
        if group.len() >= 5 {
            let mid = group.len() / 2;
            let delta = |c: &Color| (c.hue - center.hue + 180.0).rem_euclid(360.0) - 180.0;
            group.sort_unstable_by(|a, b| delta(a).total_cmp(&delta(b)));
            center.hue = (center.hue + 0.6 * delta(&group[mid])).rem_euclid(360.0);
            group.sort_unstable_by(|a, b| a.saturation.total_cmp(&b.saturation));
            center.saturation += 0.6 * (group[mid].saturation - center.saturation);
        }
        center
    });
    if suspect_centers(&adjusted) == 0 {
        adjusted
    } else {
        centers
    }
}

fn stickers(colors: &[Color; 54], bad: &mut u8, weak: &mut u8) -> [Sticker; 54] {
    let centers = std::array::from_fn(|i| colors[9 * i + 4]);
    // Keep the measured palette even for a draft. Calibration must not
    // turn indistinguishable centers into a confident reconstruction.
    *bad |= suspect_centers(&centers);
    let centers = calibrate(colors, centers);
    let mut baseline = 0.0;
    let result = std::array::from_fn(|i| {
        let cost = costs(colors[i], &centers);
        let label = if i % 9 == 4 { i / 9 } else { nearest(&cost) };
        let low = cost[label];
        baseline += low;
        if colors[i].value < 40.0 || low > 26.0 * 26.0 {
            *bad |= 1 << (i / 9);
        }
        let mut penalty = [u16::MAX; 6];
        penalty[label] = 0;
        if i % 9 != 4 {
            for j in 0..6 {
                let margin = cost[j] - low;
                let gap = centers[j].cost(centers[label]);
                if j != label && cost[j] <= 26.0 * 26.0 && margin < (0.6 * gap).min(256.0) {
                    penalty[j] = margin.round() as u16;
                    *weak |= 1 << (i / 9);
                }
            }
        }
        if low > 13.0 * 13.0 {
            *weak |= 1 << (i / 9);
        }
        Sticker {
            nearest: FACES[label],
            penalty,
        }
    });
    if baseline > 48.0 * 13.0 * 13.0 {
        *bad |= *weak;
    }
    result
}

fn cubies() -> impl Iterator<Item = &'static [usize]> {
    CORNERS
        .iter()
        .map(|p| p.as_slice())
        .chain(EDGES.iter().map(|p| p.as_slice()))
}

#[derive(Clone, Copy)]
struct Piece {
    id: usize,
    colors: [usize; 3],
    cost: u16,
}

struct Slot {
    indices: &'static [usize],
    choices: Vec<Piece>,
}

// All 24 oriented pieces of each kind. Only cyclic permutations of a
// corner are possible, not reflections. The unused third edge color is ignored.
fn pieces() -> [Vec<Piece>; 2] {
    let mut list = [Vec::new(), Vec::new()];
    for (id, p) in cubies().enumerate() {
        for turn in 0..p.len() {
            let colors = std::array::from_fn(|k| p[(k + turn) % p.len()] / 9);
            list[p.len() - 2].push(Piece {
                id,
                colors,
                cost: 0,
            });
        }
    }
    list
}

fn match_pieces(
    oriented: &[Sticker; 54],
    slots: &mut [Slot],
    catalog: &[Vec<Piece>; 2],
) -> (usize, u8) {
    // For an invalid draft, prefer the rolls explaining the most distinct
    // pieces. Remember both ends of a duplicate, not just its second slot.
    let mut matched = [0u8; 20];
    let mut conflicts = 0;
    for slot in slots {
        slot.choices.clear();
        let mask = slot.indices.iter().fold(0, |m, i| m | (1 << (i / 9)));
        let mut found = false;
        'piece: for mut piece in catalog[slot.indices.len() - 2].iter().copied() {
            let mut exact = true;
            for (&i, j) in slot.indices.iter().zip(piece.colors) {
                let p = oriented[i].penalty[j];
                if p == u16::MAX {
                    continue 'piece;
                }
                piece.cost += p;
                exact &= oriented[i].nearest == FACES[j];
            }
            if exact {
                found = true;
                let previous = matched[piece.id];
                if previous != 0 {
                    conflicts |= previous | mask;
                }
                matched[piece.id] = mask;
            }
            slot.choices.push(piece);
        }
        if !found {
            conflicts |= mask;
        }
    }
    let count = matched.iter().filter(|&&m| m != 0).count();
    (count, conflicts)
}

// Scores are squared hue-equivalent distances above independent nearest
// matches. A close runner-up is a real ambiguity, not a tie to break by roll.
const MARGIN: u16 = 36;
const MAX_COST: u16 = 480;
struct Search {
    remaining: usize,
    best: u16,
    states: BTreeMap<[u8; 54], (u16, [u8; 6])>,
}

impl Search {
    fn visit(
        &mut self,
        slots: &[Slot],
        used: u32,
        cost: u16,
        state: &mut [u8; 54],
        rolls: [u8; 6],
    ) {
        if self.remaining == 0 || cost > self.best + MARGIN {
            return;
        }
        self.remaining -= 1;
        let Some((slot, rest)) = slots.split_first() else {
            if cube::valid(std::str::from_utf8(state).unwrap()) {
                self.best = self.best.min(cost);
                // Symmetric faces can admit several rolls for the same state.
                let entry = self.states.entry(*state).or_insert((cost, rolls));
                *entry = (*entry).min((cost, rolls));
                if self.states.len() > 4096 {
                    self.remaining = 0;
                }
            }
            return;
        };
        for piece in &slot.choices {
            let bit = 1 << piece.id;
            if used & bit == 0 {
                for (&index, color) in slot.indices.iter().zip(piece.colors) {
                    state[index] = FACES[color];
                }
                self.visit(rest, used | bit, cost + piece.cost, state, rolls);
            }
        }
    }
}

/// Face samples are row-major in URFDLB center order. `up` names the neighbor
/// above each image, or '?'. Zero alternatives means the result is only a draft.
pub fn assemble(samples: &[[u8; 3]], up: &[u8]) -> Assembly {
    let Ok(samples): Result<&[_; 54], _> = samples.try_into() else {
        return Assembly {
            state: cube::SOLVED.into(),
            rotations: [0; 6],
            uncertain: letters(63),
            alternatives: 0,
            loose: String::new(),
            seam: String::new(),
        };
    };
    let mut bad = if up.is_empty() || up.len() == 6 {
        0
    } else {
        63
    };
    let mut weak = 0;
    let scan = stickers(&samples.map(Color::new), &mut bad, &mut weak);
    let faces: [Vec<_>; 6] = std::array::from_fn(|f| {
        let mut face: [Sticker; 9] = scan[f * 9..f * 9 + 9].try_into().unwrap();
        let top = up.get(f).copied().unwrap_or(b'?');
        let hint = AROUND[f].iter().position(|&n| n == top);
        if top != b'?' && hint.is_none() {
            bad |= 1 << f;
        }
        let mut options = Vec::new();
        for r in 0..4 {
            if hint.is_none_or(|h| h == r) && !options.iter().any(|&(_, prev)| prev == face) {
                options.push((r as u8, face));
            }
            face = CW.map(|k| face[k]);
        }
        options
    });

    let catalog = pieces();
    let mut slots: Vec<_> = cubies()
        .map(|indices| Slot {
            indices,
            choices: Vec::new(),
        })
        .collect();
    // The rolls alone require at most 4^6 * 21 nodes. Allow room for
    // color branches too, but never declare uniqueness on a truncated search.
    let mut search = Search {
        remaining: 250_000,
        best: MAX_COST,
        states: BTreeMap::new(),
    };
    let mut draft = (0, scan.map(|s| s.nearest), [0; 6], 0);
    for index in 0..faces.iter().map(Vec::len).product::<usize>() {
        let mut id = index;
        let mut oriented = scan;
        let rolls = std::array::from_fn(|f| {
            let (roll, face) = &faces[f][id % faces[f].len()];
            id /= faces[f].len();
            oriented[f * 9..f * 9 + 9].copy_from_slice(face);
            *roll
        });
        let mut state = oriented.map(|s| s.nearest);
        let (count, conflicts) = match_pieces(&oriented, &mut slots, &catalog);
        if index == 0 || count > draft.0 {
            draft = (count, state, rolls, conflicts);
        }
        if slots.iter().all(|s| !s.choices.is_empty()) {
            slots.sort_unstable_by_key(|s| s.choices.len());
            search.visit(&slots, 0, 0, &mut state, rolls);
        }
        if search.remaining == 0 {
            break;
        }
    }
    let (_, mut state, mut rotations, conflicts) = draft;
    let mut uncertain = if bad != 0 { bad } else { weak | conflicts };
    let mut alternatives = 0;
    let mut ways = Vec::new();
    if let Some((&best, &(score, rolls))) = search.states.iter().min_by_key(|(_, value)| **value) {
        state = best;
        rotations = rolls;
        if bad == 0 && score <= MAX_COST && search.remaining > 0 {
            uncertain = 0;
            for (other, &(cost, turns)) in &search.states {
                if cost > score + MARGIN {
                    continue;
                }
                alternatives += 1;
                if other == &state {
                    continue;
                }
                // Compare colors in the same camera roll. A shared edge
                // settles orientation, but cannot settle a color tie.
                for f in 0..6 {
                    let start = f * 9;
                    let mut face: [u8; 9] = state[start..start + 9].try_into().unwrap();
                    for _ in 0..(turns[f] + 4 - rotations[f]) % 4 {
                        face = CW.map(|k| face[k]);
                    }
                    if face != other[start..start + 9] {
                        uncertain |= 1 << f;
                    }
                }
                ways.push(turns);
            }
            if uncertain != 0 {
                ways.clear();
            } else if alternatives > 1 {
                ways.push(rotations);
            }
        }
    }
    if alternatives == 0 && uncertain == 0 {
        uncertain = 63;
    }
    Assembly::new(
        String::from_utf8(state.to_vec()).unwrap(),
        rotations,
        uncertain,
        alternatives,
        &ways,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cube::{apply, SOLVED};

    const COLORS: [[u8; 3]; 6] = [
        [247, 241, 238],
        [225, 21, 28],
        [5, 194, 110],
        [252, 216, 39],
        [251, 114, 13],
        [22, 101, 236],
    ];
    const UNKNOWN: &[u8] = b"??????";
    const UPRIGHT: &[u8] = b"BUUFUU";
    const ROLLS: [u8; 6] = [1, 3, 0, 3, 2, 1];
    const SCRAMBLE: &str = "R U F2 L' B D' B2 R F U";

    fn photos(state: &str, rolls: [u8; 6]) -> [[u8; 3]; 54] {
        photos_with_palette(state, rolls, COLORS)
    }

    fn photos_with_palette(state: &str, rolls: [u8; 6], palette: [[u8; 3]; 6]) -> [[u8; 3]; 54] {
        let mut result = [[0; 3]; 54];
        for (i, label) in state.bytes().enumerate() {
            let (mut x, mut y) = (i % 3, i % 9 / 3);
            for _ in 0..rolls[i / 9] {
                (x, y) = (y, 2 - x);
            }
            result[i / 9 * 9 + y * 3 + x] =
                palette[FACES.iter().position(|&b| b == label).unwrap()];
        }
        result
    }

    #[test]
    fn measured_palettes_in_spatial_order() {
        let state = apply(SOLVED, SCRAMBLE);
        let [white, red, green, yellow, orange, blue] = COLORS;
        let pink = [245, 82, 164];
        let purple = [139, 34, 210];
        for palette in [
            [white, pink, green, yellow, orange, blue],
            [white, red, green, yellow, pink, purple],
            [purple, blue, orange, pink, green, white],
            // No neutral; distinguish a pale pink from red by saturation.
            [red, [245, 157, 157], [10, 178, 183], purple, yellow, blue],
        ] {
            let mut scan = photos_with_palette(&state, ROLLS, palette);
            for (i, rgb) in scan.iter_mut().enumerate() {
                let light = 0.6 + (i / 9) as f32 * 0.07;
                *rgb = rgb.map(|c| (c as f32 * light) as u8);
                rgb[i % 3] += (i % 7) as u8;
            }
            let a = assemble(&scan, UNKNOWN);
            assert_eq!(a.alternatives, 1, "{palette:?}: {a:?}");
            assert_eq!(a.state, state);
            assert_eq!(a.rotations, ROLLS);
            assert!(a.uncertain.is_empty());
        }
    }

    #[test]
    fn indistinguishable_centers_only_produce_drafts() {
        let mut palette = COLORS;
        palette[1] = [139, 34, 210];
        for (a, b) in [
            ([245, 85, 154], [245, 85, 154]),
            ([255, 0, 5], [40, 1, 0]), // hue wrap and different exposure
            ([245, 245, 245], [151, 125, 134]), // two near-neutrals
        ] {
            palette[0] = a;
            palette[5] = b;
            let scan = photos_with_palette(SOLVED, [0; 6], palette);
            let draft = assemble(&scan, UPRIGHT);
            assert_eq!(draft.alternatives, 0, "{draft:?}");
            assert_eq!(draft.uncertain, "UB");
        }
    }

    #[test]
    fn dark_logo_is_not_a_neutral_reference() {
        let mut palette = COLORS;
        palette.swap(0, 3);
        let mut scan = photos_with_palette(SOLVED, [0; 6], palette);
        scan[3 * 9 + 4] = [62; 3];
        let draft = assemble(&scan, UPRIGHT);
        assert_eq!(draft.alternatives, 0);
        assert_eq!(draft.uncertain, "D");
    }

    #[test]
    fn noisy_scrambles() {
        for moves in [
            SCRAMBLE,
            "U2 L B D R' F U B' D' R F2 D U2",
            "B L F2 D2 U' R F2 R U",
        ] {
            let state = apply(SOLVED, moves);
            let mut scan = photos(&state, ROLLS);
            for (i, rgb) in scan.iter_mut().enumerate() {
                let light = 0.6 + (i / 9) as f32 * 0.07;
                *rgb = rgb.map(|c| (c as f32 * light) as u8);
                rgb[1] += (i % 7 * 2) as u8;
            }
            for hint in [UNKNOWN, b"RFULDL"] {
                let a = assemble(&scan, hint);
                assert_eq!(a.alternatives, 1, "{moves}: {a:?}");
                assert_eq!(a.state, state);
                assert_eq!(a.rotations, ROLLS);
                assert!(a.uncertain.is_empty());
            }
        }
    }

    #[test]
    fn symmetry_and_partial_hints() {
        let solved = photos(SOLVED, ROLLS);
        assert_eq!(assemble(&solved, UNKNOWN).alternatives, 1);
        assert_eq!(assemble(&solved, b"RFULDL").rotations, ROLLS);
        let state = apply(SOLVED, "R");
        let scan = photos(&state, ROLLS);
        let a = assemble(&scan, UNKNOWN);
        assert_eq!(a.alternatives, 2);
        assert_eq!(a.loose, "UFDB");
        assert!(a.uncertain.is_empty());
        assert_eq!(a.seam.len(), 2);
        assert!(cube::valid(&a.state));
        let a = assemble(&scan, b"R?????");
        assert_eq!(a.alternatives, 1);
        assert_eq!(a.state, state);
        assert!(a.uncertain.is_empty());
    }

    #[test]
    fn invalid_inputs_only_produce_drafts() {
        let mut scan = photos(SOLVED, [0; 6]);
        scan.swap(7, 19); // flipped edge
        for pixels in [&scan[..], &scan[..53], &[], &[[240; 3]; 54], &[[0; 3]; 54]] {
            let a = assemble(pixels, UNKNOWN);
            assert_eq!(a.state.len(), 54);
            assert_eq!(a.alternatives, 0, "{a:?}");
            assert!(!a.uncertain.is_empty());
        }
        scan.swap(7, 19);
        scan[21] = [214, 0, 240];
        let a = assemble(&scan, UNKNOWN);
        assert_eq!(a.alternatives, 0);
        assert_eq!(a.uncertain, "F");
        let scan = photos(&apply(SOLVED, SCRAMBLE), ROLLS);
        for hint in [b"U?????", b"B?????"] {
            // impossible top; wrong top
            let a = assemble(&scan, hint);
            assert_eq!(a.alternatives, 0, "{a:?}");
            assert!(a.uncertain.contains('U'));
        }
    }

    #[test]
    fn broad_color_uncertainty_never_forces_a_unique_answer() {
        let mut scan = photos(&apply(SOLVED, SCRAMBLE), ROLLS);
        for (i, p) in scan.iter_mut().enumerate() {
            if i % 9 != 4 && (*p == COLORS[1] || *p == COLORS[4]) {
                *p = [232, 58, 13];
            }
        }
        let a = assemble(&scan, UNKNOWN);
        assert_ne!(a.alternatives, 1, "{a:?}");
        assert!(!a.uncertain.is_empty());
        // 2^48 color assignments would overwhelm a sticker-by-sticker search.
        for (i, p) in scan.iter_mut().enumerate() {
            if i % 9 != 4 {
                *p = [232, 58, 13];
            }
        }
        assert_eq!(assemble(&scan, UNKNOWN).alternatives, 0);
    }

    #[test]
    fn red_orange_swaps_and_real_color_ties() {
        let state = apply(SOLVED, SCRAMBLE);
        let mut scan = photos(&state, ROLLS);
        for (color, shifted) in [(COLORS[1], [232, 63, 13]), (COLORS[4], [232, 54, 13])] {
            let i = (0..54).find(|&i| i % 9 != 4 && scan[i] == color).unwrap();
            scan[i] = shifted;
        }
        let a = assemble(&scan, UNKNOWN);
        assert_eq!(a.state, state, "{a:?}");
        assert_eq!(a.rotations, ROLLS);
        assert_eq!(a.alternatives, 1);
        let mut scan = photos(SOLVED, [0; 6]);
        for i in [10, 37, 16, 43] {
            scan[i] = [232, 58, 13];
        }
        let a = assemble(&scan, UPRIGHT);
        assert_eq!(a.alternatives, 2, "{a:?}");
        assert_eq!(a.uncertain, "RL");
        assert!(a.seam.is_empty() && a.loose.is_empty());
    }
}
