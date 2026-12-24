//! Turns of a seven as bytes: the 36 codes of a five, then three layers, the
//! second alone and the third alone. Turns that are parallel can share work.
use super::name;

pub const TURNS: u8 = 90;
/// The second and the third layer alone.
pub const SECOND: std::ops::Range<u8> = 54..72;
pub const THIRD: std::ops::Range<u8> = 72..90;

pub fn notation(t: u8) -> String {
    match t / 18 {
        0 | 1 => name(t),
        2 => format!("3{}", name(t - 18)),
        3 => format!("2{}", name(t % 18)),
        _ => format!("3{}", name(t % 18)),
    }
}

pub fn axis(t: u8) -> u8 {
    t / 3 % 3
}
pub fn face(t: u8) -> u8 {
    t / 3 % 6
}

/// Quarter turns of the first, second and third layer of a side.
pub type Quarters = [u8; 3];

fn quarters(t: u8) -> Quarters {
    let q = t % 3 + 1;
    [[q, 0, 0], [q, q, 0], [q, q, q], [0, q, 0], [0, 0, q]][t as usize / 18]
}
fn both(a: Quarters, b: Quarters) -> Quarters {
    std::array::from_fn(|i| (a[i] + b[i]) % 4)
}

/// The fewest turns that turn the layers of a side like this.
pub fn fewest(face: u8, [a, b, c]: Quarters) -> Vec<u8> {
    // One turn with all three layers, one with two and one for each layer.
    let ways = (0..16).map(|k| (k / 4, k % 4)).map(|(three, two)| {
        let left = |q: u8, had: u8| (q + 8 - had) % 4;
        let turns = [left(a, three + two), two, three, left(b, three + two), left(c, three)];
        let turns = turns.into_iter().enumerate().filter(|(_, q)| *q > 0);
        turns.map(|(kind, q)| kind as u8 * 18 + face * 3 + q - 1).collect::<Vec<_>>()
    });
    ways.min_by_key(Vec::len).unwrap()
}

/// What the parallel turns at the end of a route do to the layers of a side.
pub fn ending(route: &[u8], side: u8) -> Quarters {
    let parallel = route.iter().rev().take_while(|&&t| axis(t) == side % 3);
    parallel.filter(|&&t| face(t) == side).fold([0; 3], |q, &t| both(q, quarters(t)))
}

/// Append turns, each joined with those it is parallel to.
pub fn extend(route: &mut Vec<u8>, turns: &[u8]) {
    for &t in turns {
        let had = ending(route, face(t));
        if had == [0; 3] {
            route.push(t);
            continue;
        }
        let joined = fewest(face(t), both(had, quarters(t)));
        let start = route.iter().rposition(|&u| axis(u) != axis(t)).map_or(0, |i| i + 1);
        let others = route.split_off(start).into_iter().filter(|&u| face(u) != face(t));
        route.extend(others.chain(joined));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cube::big::Big;

    #[test]
    fn joined_turns_do_the_same() {
        let big = Big::new(7);
        let after = |route: &[u8]| {
            let moves: Vec<String> = route.iter().map(|&t| notation(t)).collect();
            big.apply(&big.solved(), &moves.join(" ")).unwrap()
        };
        let mut s = 1u32;
        let mut saved = 0;
        for _ in 0..200 {
            let turns: Vec<u8> = (0..12)
                .map(|_| {
                    s = s.wrapping_mul(48271) % 0x7fff_ffff;
                    // Mostly R and L, to have many that are parallel.
                    let t = (s >> 8) as u8 % TURNS;
                    if s % 5 == 0 { t } else { t / 18 * 18 + 3 + t % 2 * 9 + t % 3 }
                })
                .collect();
            let mut route = vec![];
            extend(&mut route, &turns);
            assert_eq!(after(&route), after(&turns), "{turns:?}");
            assert!(route.len() <= turns.len());
            saved += turns.len() - route.len();
        }
        assert!(saved > 200);
        for (q, count) in [([0; 3], 0), ([1; 3], 1), ([2, 2, 0], 1), ([0, 3, 0], 1), ([1, 2, 2], 2), ([1, 2, 3], 3)] {
            assert_eq!(fewest(0, q).len(), count, "{q:?}");
        }
    }
}
