//! Six scanned sides of an odd N×N cube (5x5, 7x7, ...) to one legal state.
//!
//! Its corners, middle edges and centre form a legal 3x3, so the 3x3
//! assembly settles each picture's roll and those stickers. The rest are
//! settled orbit by orbit, as the best one-to-one match of what we saw to
//! the pieces that must be there: each inner-centre orbit holds four of
//! every colour, and each wing orbit holds each of its 24 wings exactly
//! once. A wing can't flip in place, so its colours have a fixed order.
use super::assemble::{assemble, AROUND};
use super::classify::Color;
use crate::cube::{self, big::{Big, FACES}};
use serde::Serialize;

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

/// The 3x3's `Assembly`, for which more than one cube may fit because the
/// colours alone don't tell how the pictures are turned.
#[derive(Debug, Serialize)]
pub struct BigAssembly {
    pub state: String,
    pub rotations: [u8; 6],
    /// Sides with doubtful colours.
    pub uncertain: String,
    pub alternatives: usize,
    /// Sides that differ among the cubes that fit.
    pub loose: String,
    /// Two neighbours whose shared edge would rule out the most cubes.
    pub seam: String,
}

// What a cube has where, for checking many states of it.
struct Plan {
    n: usize,
    skeleton: [usize; 54],
    /// Pieces of two and three stickers, by the last side they touch.
    joints: [Vec<Vec<usize>>; 6],
    /// Inner centres and wings, as slots and the pieces that must fill them.
    centres: Vec<Vec<Vec<usize>>>,
    wings: Vec<(Vec<Vec<usize>>, Vec<Vec<usize>>)>,
}

impl Plan {
    fn new(big: &Big) -> Self {
        let nn = big.n * big.n;
        let skeleton = big.skeleton();
        let pieces = big.pieces();
        let orbits = big.orbits();
        let mut orbit_of = vec![0; big.len()];
        for (k, orbit) in orbits.iter().enumerate() {
            for &i in orbit {
                orbit_of[i] = k;
            }
        }
        let mut joints: [Vec<Vec<usize>>; 6] = Default::default();
        for p in pieces.iter().filter(|p| p.len() > 1) {
            joints[p.iter().map(|i| i / nn).max().unwrap()].push(p.clone());
        }
        let centres = orbits
            .iter()
            .filter(|o| o.len() == 24 && !skeleton.contains(&o[0]) && pieces.iter().any(|p| p.len() == 1 && p[0] == o[0]))
            .map(|o| o.iter().map(|&i| vec![i]).collect())
            .collect();
        // Each wing slot has one sticker in each of two orbits. Order them
        // by orbit, so a wing's colours line up with every slot.
        let mut groups: Vec<(usize, Vec<Vec<usize>>)> = vec![];
        for p in pieces.iter().filter(|p| p.len() == 2 && !skeleton.contains(&p[0])) {
            let slot = if orbit_of[p[0]] < orbit_of[p[1]] { vec![p[0], p[1]] } else { vec![p[1], p[0]] };
            match groups.iter_mut().find(|(k, _)| *k == orbit_of[slot[0]]) {
                Some((_, slots)) => slots.push(slot),
                None => groups.push((orbit_of[slot[0]], vec![slot])),
            }
        }
        let wings = groups
            .into_iter()
            .map(|(_, slots)| {
                let home = slots.iter().map(|s| s.iter().map(|i| i / nn).collect()).collect();
                (slots, home)
            })
            .collect();
        Plan { n: big.n, skeleton, joints, centres, wings }
    }

    /// All ways to turn six labelled pictures into a cube whose pieces exist
    /// (with `whole`, its wings too). Ways that look the same count once.
    fn rolls(&self, pictures: &[usize], up: &[u8], whole: bool) -> Vec<[u8; 6]> {
        let nn = self.n * self.n;
        let options: Vec<Vec<(u8, Vec<usize>)>> = (0..6)
            .map(|f| {
                let hint = up.get(f).and_then(|t| AROUND[f].iter().position(|n| n == t));
                let mut face = pictures[f * nn..(f + 1) * nn].to_vec();
                let mut result: Vec<(u8, Vec<usize>)> = vec![];
                for r in 0..4 {
                    if hint.is_none_or(|h| h == r) && !result.iter().any(|(_, known)| *known == face) {
                        result.push((r as u8, face.clone()));
                    }
                    face = roll(&face, self.n);
                }
                result
            })
            .collect();
        let mut found = vec![];
        self.visit(0, &options, &mut vec![0; 6 * nn], [0; 6], whole, &mut found);
        found
    }

    fn visit(&self, f: usize, options: &[Vec<(u8, Vec<usize>)>], state: &mut [usize], mut rolls: [u8; 6], whole: bool, found: &mut Vec<[u8; 6]>) {
        if f == 6 {
            if self.legal(state, whole) {
                found.push(rolls);
            }
            return;
        }
        let nn = self.n * self.n;
        for (r, face) in &options[f] {
            state[f * nn..(f + 1) * nn].copy_from_slice(face);
            rolls[f] = *r;
            // No piece has a colour twice or two opposite ones.
            let possible = self.joints[f]
                .iter()
                .filter(|p| whole || self.skeleton.contains(&p[0]))
                .all(|p| (0..p.len()).all(|i| (0..i).all(|j| state[p[i]] % 3 != state[p[j]] % 3)));
            if possible {
                self.visit(f + 1, options, state, rolls, whole, found);
            }
        }
    }

    fn legal(&self, state: &[usize], whole: bool) -> bool {
        let outline: String = self.skeleton.iter().map(|&i| FACES[state[i]] as char).collect();
        cube::valid(&outline)
            && (!whole
                || self.wings.iter().all(|(slots, wings)| {
                    let mut have: Vec<Vec<usize>> = slots.iter().map(|s| s.iter().map(|&i| state[i]).collect()).collect();
                    let mut want = wings.clone();
                    have.sort_unstable();
                    want.sort_unstable();
                    have == want
                })
                    && self.centres.iter().all(|slots| {
                        let mut count = [0; 6];
                        slots.iter().for_each(|s| count[state[s[0]]] += 1);
                        count == [4; 6]
                    }))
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

/// `samples`: six faces of n×n colours, row-major in URFDLB centre order.
/// `up` names the neighbour above each picture, or '?', as for the 3x3.
/// The rotations and alternatives mean the same as there.
pub fn assemble_big(n: usize, samples: &[[u8; 3]], up: &[u8]) -> BigAssembly {
    let big = Big::new(n.clamp(3, 9));
    if n % 2 == 0 || !(3..=9).contains(&n) || samples.len() != big.len() {
        return BigAssembly {
            state: big.solved(),
            rotations: [0; 6],
            uncertain: letters(63),
            alternatives: 0,
            loose: String::new(),
            seam: String::new(),
        };
    }
    let nn = n * n;
    let plan = Plan::new(&big);
    let small: Vec<[u8; 3]> = plan.skeleton.iter().map(|&i| samples[i]).collect();
    let outline = assemble(&small, up);
    let face = |b: u8| FACES.iter().position(|&f| f == b).unwrap();
    // Name every tile as it lies in its picture: those of the outline as the
    // 3x3 step did, the rest by the nearest colour.
    let colors: Vec<Color> = samples.iter().map(|&rgb| Color::new(rgb)).collect();
    let mut small = vec![];
    for (f, side) in outline.state.as_bytes().chunks(9).enumerate() {
        let mut side = side.to_vec();
        for _ in 0..(4 - outline.rotations[f]) % 4 {
            side = roll(&side, 3);
        }
        small.extend(side.into_iter().map(face));
    }
    let known: Vec<(usize, usize)> = plan.skeleton.iter().copied().zip(small.iter().copied()).collect();
    let references = palette(&colors, &known);
    let costs: Vec<[f32; 6]> = colors.iter().map(|c| references.map(|r| c.cost(r))).collect();
    let nearest = |i: usize| (0..6).min_by(|&a, &b| costs[i][a].total_cmp(&costs[i][b])).unwrap();
    let mut pictures: Vec<usize> = (0..big.len()).map(nearest).collect();
    for &(i, l) in &known {
        pictures[i] = l;
    }
    // With the pictures turned, match each orbit's slots (one or two tiles
    // each) to the pieces that must fill it. Returns the labels, the sides
    // in doubt, and how much worse than the nearest colours these are.
    let settle = |rolls: [u8; 6]| {
        let mut from: Vec<usize> = (0..big.len()).collect();
        for f in 0..6 {
            let mut side = from[f * nn..(f + 1) * nn].to_vec();
            for _ in 0..rolls[f] {
                side = roll(&side, n);
            }
            from[f * nn..(f + 1) * nn].copy_from_slice(&side);
        }
        let mut labels: Vec<usize> = from.iter().map(|&i| pictures[i]).collect();
        let (mut unsure, mut excess) = (0u8, 0f32);
        let fours: Vec<Vec<usize>> = (0..24).map(|j| vec![j / 4]).collect();
        let orbits = plan.centres.iter().map(|slots| (slots, &fours)).chain(plan.wings.iter().map(|(s, w)| (s, w)));
        for (slots, pieces) in orbits {
            let fit = |s: &[usize], p: &[usize]| s.iter().zip(p).map(|(&i, &c)| costs[from[i]][c]).sum::<f32>();
            let matrix: Vec<Vec<f32>> = slots.iter().map(|s| pieces.iter().map(|p| fit(s, p)).collect()).collect();
            let chosen = hungarian(&matrix);
            let wishes: Vec<Vec<usize>> = slots.iter().map(|s| s.iter().map(|&i| nearest(from[i])).collect()).collect();
            for (k, slot) in slots.iter().enumerate() {
                let piece = &pieces[chosen[k]];
                for (&i, &c) in slot.iter().zip(piece) {
                    labels[i] = c;
                    if costs[from[i]][c] > CREDIBLE {
                        unsure |= 1 << (i / nn);
                    }
                }
                let extra = fit(slot, piece) - fit(slot, &wishes[k]);
                excess += extra;
                // A forced choice: some other slot showing what this one seems
                // to show may be the misread one instead. Flag them all.
                if extra > FORCED {
                    for (j, other) in slots.iter().enumerate() {
                        if j == k || pieces[chosen[j]] == wishes[k] {
                            for &i in other {
                                unsure |= 1 << (i / nn);
                            }
                        }
                    }
                }
            }
        }
        (labels, unsure, excess)
    };
    let mut rotations = outline.rotations;
    let mut alternatives = outline.alternatives;
    let mut uncertain = 0;
    let mut ways = vec![];
    let doubtful = outline.alternatives > 1
        && outline.alternatives > Plan::new(&Big::new(3)).rolls(&small, up, false).len();
    if outline.alternatives == 0 || doubtful {
        // Without a settled 3x3 outline the rest is only a draft.
        for c in outline.uncertain.bytes() {
            uncertain |= 1 << face(c);
        }
    } else {
        // The outline alone may fit in more ways than the whole cube does,
        // or in fewer: its sides can look the same turned when these don't.
        ways = plan.rolls(&pictures, up, true);
        if ways.is_empty() {
            // Some tile was misread. Which ways explain the colours best?
            ways = plan.rolls(&pictures, up, false);
            if ways.len() <= 64 {
                let excess: Vec<f32> = ways.iter().map(|&w| settle(w).2).collect();
                let least = excess.iter().copied().fold(f32::INFINITY, f32::min);
                let mut k = 0;
                ways.retain(|_| {
                    k += 1;
                    excess[k - 1] <= least + FORCED
                });
            }
        }
        if !ways.contains(&rotations) {
            rotations = ways.first().copied().unwrap_or(rotations);
        }
        alternatives = ways.len().max(1);
    }
    let (labels, unsure, _) = settle(rotations);
    let loose = (0..6).filter(|&f| ways.iter().any(|w| w[f] != rotations[f])).fold(0, |m, f| m | 1 << f);
    BigAssembly {
        state: labels.iter().map(|&l| FACES[l] as char).collect(),
        rotations,
        uncertain: letters(uncertain | unsure),
        alternatives,
        loose: letters(loose),
        seam: if ways.len() > 1 { best_seam(&ways) } else { String::new() },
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

    // A real 7x7 with stripes. Its sides look alike turned, but not their
    // inner rows: many whole cubes fit, more than the 3x3 outline tells.
    #[test]
    fn a_striped_cube_needs_its_edges() {
        let side = |rows: &str| rows.split(' ').map(|r| (0..7).map(|i| r.as_bytes()[i % 2] as char).collect::<String>()).collect::<String>();
        let seen = [
            "RW GW RW GW RW GW RW",
            "YR BR YR BR YR GO YR",
            "GO WB GO YG GO YG GO",
            "OY BY OY BY OY BY OY",
            "WO BR WO GO WO GO WO",
            "BR WB BR WB BR YG BR",
        ];
        let turns = [1, 2, 0, 2, 0, 2];
        let mut pictures = vec![];
        let mut truth = String::new();
        for (rows, turns) in seen.iter().zip(turns) {
            let mut face: Vec<char> = side(rows).chars().map(|c| "URFDLB".as_bytes()["WRGYOB".find(c).unwrap()] as char).collect();
            pictures.extend(face.iter().map(|&c| COLORS["URFDLB".find(c).unwrap()]));
            for _ in 0..turns {
                face = roll(&face, 7);
            }
            truth.extend(face);
        }
        assert!(crate::cube::big::problems(&truth).is_empty());
        let a = assemble_big(7, &pictures, b"??????");
        assert!(a.alternatives > 10, "{a:?}");
        assert!(a.uncertain.is_empty() && a.loose.len() > 2 && a.seam.len() == 2, "{a:?}");
        // Settle the edge it asks for until one cube is left: the right one.
        let mut up = *b"??????";
        let mut asked = vec![];
        let mut a = a;
        while a.alternatives > 1 {
            assert!(!asked.contains(&a.seam), "{asked:?} {a:?}");
            asked.push(a.seam.clone());
            for f in a.seam.bytes().map(|b| FACES.iter().position(|&f| f == b).unwrap()) {
                up[f] = AROUND[f][turns[f]];
            }
            let next = assemble_big(7, &pictures, &up);
            assert!(next.alternatives < a.alternatives);
            a = next;
        }
        eprintln!("{asked:?}");
        assert_eq!(a.state, truth);
        // A tile hard to read must not hide that several cubes fit.
        let red = pictures.iter().position(|&c| c == COLORS[1]).unwrap() + 2;
        pictures[red] = [238, 68, 20];
        assert!(assemble_big(7, &pictures, b"??????").alternatives > 1);
    }

    #[test]
    fn refuse_wrong_sizes() {
        assert_eq!(assemble_big(5, &[[0; 3]; 54], b"??????").alternatives, 0);
        assert_eq!(assemble_big(4, &[[0; 3]; 96], b"??????").alternatives, 0);
    }
}
