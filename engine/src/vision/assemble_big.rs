//! Six scanned sides of an odd N×N cube (5x5, 7x7, ...) to one legal state.
//!
//! Its corners, middle edges and centre form a legal 3x3, so the 3x3
//! assembly settles each picture's roll and those stickers. The rest are
//! settled orbit by orbit, as the best one-to-one match of what we saw to
//! the pieces that must be there: each inner-centre orbit holds four of
//! every colour, and each wing orbit holds each of its 24 wings exactly
//! once. A wing can't flip in place, so its colours have a fixed order.
use super::assemble::{assemble, Assembly};
use super::classify::Color;
use crate::cube::big::{Big, FACES};

// Squared hue-equivalent distance at which a sample no longer credibly
// shows a colour, and the extra cost at which a forced choice is unsure.
const CREDIBLE: f32 = 26.0 * 26.0;
const FORCED: f32 = 12.0 * 12.0;

fn letters(mask: u8) -> String {
    (0..6)
        .filter(|i| mask & (1 << i) != 0)
        .map(|i| FACES[i] as char)
        .collect()
}

// Turn a face picture clockwise, like the 3x3's CW table.
fn roll<T: Copy>(face: &[T], n: usize) -> Vec<T> {
    (0..n * n).map(|i| face[(n - 1 - i % n) * n + i / n]).collect()
}

/// Minimum-cost perfect matching of rows to columns of a square matrix
/// (Hungarian method with potentials). Returns the column of each row.
pub(crate) fn hungarian(cost: &[Vec<f32>]) -> Vec<usize> {
    let n = cost.len();
    let (mut u, mut v) = (vec![0f64; n + 1], vec![0f64; n + 1]);
    let mut owner = vec![0usize; n + 1]; // row matched to each column, 1-based
    let mut way = vec![0usize; n + 1];
    for row in 1..=n {
        owner[0] = row;
        let mut col = 0;
        let mut least = vec![f64::INFINITY; n + 1];
        let mut used = vec![false; n + 1];
        loop {
            used[col] = true;
            let (i, mut delta, mut next) = (owner[col], f64::INFINITY, 0);
            for j in 1..=n {
                if used[j] {
                    continue;
                }
                let reduced = cost[i - 1][j - 1] as f64 - u[i] - v[j];
                if reduced < least[j] {
                    least[j] = reduced;
                    way[j] = col;
                }
                if least[j] < delta {
                    delta = least[j];
                    next = j;
                }
            }
            for j in 0..=n {
                if used[j] {
                    u[owner[j]] += delta;
                    v[j] -= delta;
                } else {
                    least[j] -= delta;
                }
            }
            col = next;
            if owner[col] == 0 {
                break;
            }
        }
        loop {
            let previous = way[col];
            owner[col] = owner[previous];
            col = previous;
            if col == 0 {
                break;
            }
        }
    }
    let mut result = vec![0; n];
    for j in 1..=n {
        if owner[j] > 0 {
            result[owner[j] - 1] = j - 1;
        }
    }
    result
}

// Reference colours from the nine stickers per colour that the 3x3 step
// already labelled: per channel medians of hue (unwrapped around the
// centre), saturation and value. One sample can be off; nine rarely are.
fn palette(colors: &[Color], labels: &[(usize, usize)]) -> [Color; 6] {
    std::array::from_fn(|c| {
        let centre = colors[labels.iter().find(|&&(_, l)| l == c).map_or(0, |&(i, _)| i)];
        let mut group: Vec<Color> = labels
            .iter()
            .filter(|&&(_, l)| l == c)
            .map(|&(i, _)| colors[i])
            .collect();
        let mid = group.len() / 2;
        let delta = |x: &Color| (x.hue - centre.hue + 180.0).rem_euclid(360.0) - 180.0;
        group.sort_by(|a, b| delta(a).total_cmp(&delta(b)));
        let hue = (centre.hue + delta(&group[mid])).rem_euclid(360.0);
        group.sort_by(|a, b| a.saturation.total_cmp(&b.saturation));
        let saturation = group[mid].saturation;
        group.sort_by(|a, b| a.value.total_cmp(&b.value));
        Color {
            hue,
            saturation,
            value: group[mid].value,
        }
    })
}

/// `samples`: six faces of n×n colours, row-major in URFDLB centre order.
/// `up` names the neighbour above each picture, or '?', as for the 3x3.
/// The rotations, uncertain faces and alternatives mean the same as there.
pub fn assemble_big(n: usize, samples: &[[u8; 3]], up: &[u8]) -> Assembly {
    let big = Big::new(n.clamp(3, 9));
    if n % 2 == 0 || !(3..=9).contains(&n) || samples.len() != big.len() {
        return Assembly {
            state: big.solved(),
            rotations: [0; 6],
            uncertain: letters(63),
            alternatives: 0,
        };
    }
    let nn = n * n;
    let skeleton = big.skeleton();
    let small: Vec<[u8; 3]> = skeleton.iter().map(|&i| samples[i]).collect();
    let outline = assemble(&small, up);
    // Orient every picture as the 3x3 step decided.
    let mut oriented = samples.to_vec();
    for f in 0..6 {
        let mut face = samples[f * nn..(f + 1) * nn].to_vec();
        for _ in 0..outline.rotations[f] {
            face = roll(&face, n);
        }
        oriented[f * nn..(f + 1) * nn].copy_from_slice(&face);
    }
    let colors: Vec<Color> = oriented.iter().map(|&rgb| Color::new(rgb)).collect();
    let small = outline.state.as_bytes();
    let face = |b: u8| FACES.iter().position(|&f| f == b).unwrap();
    let known: Vec<(usize, usize)> = skeleton.iter().enumerate().map(|(k, &i)| (i, face(small[k]))).collect();
    let references = palette(&colors, &known);
    let costs: Vec<[f32; 6]> = colors.iter().map(|c| references.map(|r| c.cost(r))).collect();
    let nearest = |i: usize| (0..6).min_by(|&a, &b| costs[i][a].total_cmp(&costs[i][b])).unwrap();

    let mut labels = vec![usize::MAX; big.len()];
    for &(i, l) in &known {
        labels[i] = l;
    }
    // Match one orbit's slots (one or two facelets each) to the pieces that
    // must fill it, given as the colour on each of those facelets.
    let mut unsure = 0u8;
    let mut settle = |labels: &mut Vec<usize>, slots: &[Vec<usize>], pieces: &[Vec<usize>]| {
        let fit = |s: &[usize], p: &[usize]| s.iter().zip(p).map(|(&i, &c)| costs[i][c]).sum::<f32>();
        let matrix: Vec<Vec<f32>> = slots.iter().map(|s| pieces.iter().map(|p| fit(s, p)).collect()).collect();
        let chosen = hungarian(&matrix);
        let wishes: Vec<Vec<usize>> = slots.iter().map(|s| s.iter().map(|&i| nearest(i)).collect()).collect();
        for (k, slot) in slots.iter().enumerate() {
            let piece = &pieces[chosen[k]];
            for (&i, &c) in slot.iter().zip(piece) {
                labels[i] = c;
                if costs[i][c] > CREDIBLE {
                    unsure |= 1 << (i / nn);
                }
            }
            // A forced choice: some other slot showing what this one seems
            // to show may be the misread one instead. Flag them all.
            if fit(slot, piece) - fit(slot, &wishes[k]) > FORCED {
                for (j, other) in slots.iter().enumerate() {
                    if j == k || pieces[chosen[j]] == wishes[k] {
                        for &i in other {
                            unsure |= 1 << (i / nn);
                        }
                    }
                }
            }
        }
    };
    let orbits = big.orbits();
    let mut orbit_of = vec![0; big.len()];
    for (k, orbit) in orbits.iter().enumerate() {
        for &i in orbit {
            orbit_of[i] = k;
        }
    }
    let pieces = big.pieces();
    let solved = big.solved();
    let home = |i: usize| face(solved.as_bytes()[i]);
    // Inner centres: four of each colour per orbit, anywhere in it.
    let fours: Vec<Vec<usize>> = (0..24).map(|j| vec![j / 4]).collect();
    for orbit in &orbits {
        let single = pieces.iter().any(|p| p.len() == 1 && p[0] == orbit[0]);
        if orbit.len() == 24 && labels[orbit[0]] == usize::MAX && single {
            let slots: Vec<Vec<usize>> = orbit.iter().map(|&i| vec![i]).collect();
            settle(&mut labels, &slots, &fours);
        }
    }
    // Wings: each slot is a piece with one sticker in each of two orbits.
    // Order them by orbit, so a wing's colours line up with every slot.
    let mut groups: Vec<(usize, Vec<Vec<usize>>)> = vec![];
    for p in pieces.iter().filter(|p| p.len() == 2 && labels[p[0]] == usize::MAX) {
        let slot = if orbit_of[p[0]] < orbit_of[p[1]] { vec![p[0], p[1]] } else { vec![p[1], p[0]] };
        match groups.iter_mut().find(|(k, _)| *k == orbit_of[slot[0]]) {
            Some((_, slots)) => slots.push(slot),
            None => groups.push((orbit_of[slot[0]], vec![slot])),
        }
    }
    for (_, slots) in &groups {
        let wings: Vec<Vec<usize>> = slots.iter().map(|s| s.iter().map(|&i| home(i)).collect()).collect();
        settle(&mut labels, slots, &wings);
    }
    let state: String = labels.iter().map(|&l| FACES[l.min(5)] as char).collect();
    let mut uncertain = unsure;
    for c in outline.uncertain.bytes() {
        uncertain |= 1 << face(c);
    }
    // Without a settled 3x3 outline the rest is only a draft.
    let alternatives = if outline.alternatives == 0 { 0 } else { outline.alternatives };
    Assembly {
        state,
        rotations: outline.rotations,
        uncertain: letters(uncertain),
        alternatives,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const COLORS: [[u8; 3]; 6] = [
        [247, 241, 238],
        [225, 21, 28],
        [5, 194, 110],
        [252, 216, 39],
        [251, 114, 13],
        [22, 101, 236],
    ];
    const ROLLS: [u8; 6] = [1, 3, 0, 3, 2, 1];

    // Pictures of each face, turned by `rolls` like the 3x3 tests.
    fn photos(n: usize, state: &str, rolls: [u8; 6]) -> Vec<[u8; 3]> {
        let nn = n * n;
        let mut result = vec![[0; 3]; 6 * nn];
        for (i, label) in state.bytes().enumerate() {
            let (mut x, mut y) = (i % n, i % nn / n);
            for _ in 0..rolls[i / nn] {
                (x, y) = (y, n - 1 - x);
            }
            result[i / nn * nn + y * n + x] = COLORS[FACES.iter().position(|&b| b == label).unwrap()];
        }
        result
    }

    fn scramble(n: usize) -> String {
        let big = Big::new(n);
        let moves = if n == 5 {
            "Uw2 L Lw' Fw2 D2 Rw' D2 Bw2 F2 R' Lw2 F Fw2 Rw' Uw' D2 F' Fw' Uw2 R Bw' B Fw R2 U'"
        } else {
            "3Fw R' B Rw' R' 3Fw2 Lw L' D2 B Bw2 3Rw2 Rw2 Dw' 3Fw Bw' 3Fw Fw2 3Dw' 3Rw' B' 3Rw' Fw'"
        };
        big.apply(&big.solved(), moves).unwrap()
    }

    #[test]
    fn hungarian_finds_the_cheapest_matching() {
        let cost = vec![vec![4., 1., 3.], vec![2., 0., 5.], vec![3., 2., 2.]];
        assert_eq!(hungarian(&cost), [1, 0, 2]);
    }

    #[test]
    fn scrambled_fives_and_sevens() {
        for n in [5, 7] {
            let state = scramble(n);
            let mut scan = photos(n, &state, ROLLS);
            for (i, rgb) in scan.iter_mut().enumerate() {
                let light = 0.62 + (i / (n * n)) as f32 * 0.07;
                *rgb = rgb.map(|c| (c as f32 * light) as u8);
                rgb[i % 3] = rgb[i % 3].saturating_add((i % 7) as u8);
            }
            let a = assemble_big(n, &scan, b"??????");
            assert_eq!(a.alternatives, 1, "{n}: {a:?}");
            assert_eq!(a.state, state, "{n}");
            assert_eq!(a.rotations, ROLLS);
            assert!(a.uncertain.is_empty(), "{a:?}");
        }
    }

    #[test]
    fn orbit_rules_fix_misread_inner_stickers() {
        for n in [5, 7] {
            let big = Big::new(n);
            let state = scramble(n);
            let mut scan = photos(n, &state, [0; 6]);
            // Make an orange wing sticker and a red x-centre look halfway
            // between red and orange: the counts must decide both.
            let warm = |i: &usize| matches!(state.as_bytes()[*i], b'R' | b'L');
            let x_centre = (0..6).map(|f| big.at(f, 1, 1)).find(warm).unwrap();
            let wing = (0..6).map(|f| big.at(f, 0, 1)).find(warm).unwrap();
            for i in [x_centre, wing] {
                scan[i] = [238, 68, 20];
            }
            let a = assemble_big(n, &scan, b"??????");
            assert_eq!(a.state, state, "{n}: {a:?}");
            // A clearly wrong colour is corrected, and that side is flagged.
            let mut scan = photos(n, &state, [0; 6]);
            let i = big.at(2, 1, 2);
            let truth = state.as_bytes()[i];
            let wrong = *FACES.iter().find(|&&f| f != truth && f != b'U' && f != b'D').unwrap();
            scan[i] = COLORS[FACES.iter().position(|&f| f == wrong).unwrap()];
            let a = assemble_big(n, &scan, b"??????");
            assert!(a.uncertain.contains('F'), "{n}: {a:?}");
        }
    }

    #[test]
    fn refuse_wrong_sizes() {
        assert_eq!(assemble_big(5, &[[0; 3]; 54], b"??????").alternatives, 0);
        assert_eq!(assemble_big(4, &[[0; 3]; 96], b"??????").alternatives, 0);
    }
}
