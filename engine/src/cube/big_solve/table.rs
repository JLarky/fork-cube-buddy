//! Building blocks for the search tables: subsets and permutations as
//! numbers, states grouped by symmetry, and distances in two bits each.

/// Subsets of 24 slots as bits. Turns and ranks work on three bytes at once.
pub struct Mover([[u32; 256]; 3]);

impl Mover {
    pub fn new(to: &[u8; 24]) -> Self {
        Mover(std::array::from_fn(|k| {
            std::array::from_fn(|byte| {
                (0..8).filter(|b| byte >> b & 1 == 1).fold(0, |mask, b| mask | 1 << to[8 * k + b])
            })
        }))
    }

    #[inline]
    pub fn go(&self, mask: u32) -> u32 {
        let [a, b, c] = &self.0;
        a[mask as usize & 255] | b[mask as usize >> 8 & 255] | c[mask as usize >> 16 & 255]
    }
}

pub fn choose(n: usize, k: usize) -> u32 {
    (0..k).fold(1u64, |r, i| if n < k { 0 } else { r * (n - i) as u64 / (i as u64 + 1) }) as u32
}

/// Numbers all ways to pick a fixed count of the 24 slots.
pub struct Rank(Vec<[[u32; 256]; 3]>);

impl Rank {
    pub fn new() -> Self {
        Rank(
            (0..=12)
                .map(|before| {
                    std::array::from_fn(|k| {
                        std::array::from_fn(|byte| {
                            let bits = (0..8).filter(|b| byte >> b & 1 == 1);
                            bits.enumerate().map(|(i, b)| choose(8 * k + b, before + i + 1)).sum()
                        })
                    })
                })
                .collect(),
        )
    }

    #[inline]
    pub fn of(&self, mask: u32) -> usize {
        let before = |bits: u32| (mask & bits).count_ones() as usize;
        (self.0[0][0][mask as usize & 255]
            + self.0[before(0xff)][1][mask as usize >> 8 & 255]
            + self.0[before(0xffff)][2][mask as usize >> 16 & 255]) as usize
    }
}

/// All subsets of 24 slots with `k` members, in the order of their rank.
pub fn subsets(k: u32) -> impl Iterator<Item = u32> {
    let mut next = (1u32 << k) - 1;
    std::iter::from_fn(move || {
        let mask = next;
        let low = mask & mask.wrapping_neg();
        let ripple = mask + low;
        next = ripple | ((mask ^ ripple) >> 2) / low;
        (mask < 1 << 24).then_some(mask)
    })
}

pub fn rank_perm(p: &[u8]) -> usize {
    (0..p.len()).fold(0, |r, i| r * (p.len() - i) + p[i + 1..].iter().filter(|&&x| x < p[i]).count())
}

pub fn perm<const N: usize>(mut rank: usize) -> [u8; N] {
    let mut digits = [0; N];
    for i in (0..N).rev() {
        digits[i] = rank % (N - i);
        rank /= N - i;
    }
    let mut left: Vec<u8> = (0..N as u8).collect();
    digits.map(|d| left.remove(d))
}

/// States that look the same from another side share a class.
pub struct Classes {
    /// For each state: class << 5 | the symmetry that turns it into the
    /// class's chosen state.
    pub of: Vec<u32>,
    pub chosen: Vec<u32>,
    /// Symmetries that leave the chosen state as it is, as bits.
    still: Vec<u32>,
}

impl Classes {
    pub fn new(states: usize, inverse: &[u8], view: impl Fn(usize, usize) -> usize) -> Self {
        let mut c = Classes { of: vec![u32::MAX; states], chosen: vec![], still: vec![] };
        for i in 0..states {
            if c.of[i] != u32::MAX {
                continue;
            }
            let mut still = 0;
            for s in 0..inverse.len() {
                let j = view(i, s);
                still |= ((j == i) as u32) << s;
                c.of[j] = (c.chosen.len() as u32) << 5 | inverse[s] as u32;
            }
            // Identity is symmetry 0 everywhere.
            c.of[i] = (c.chosen.len() as u32) << 5;
            c.chosen.push(i as u32);
            c.still.push(still);
        }
        c
    }

    pub fn len(&self) -> usize {
        self.chosen.len()
    }

    /// A pair of a class and a second coordinate has one number per view
    /// that leaves the class alone. Report them all.
    #[inline]
    pub fn twins(&self, class: usize, view: impl Fn(usize) -> usize, mut each: impl FnMut(usize)) {
        each(view(0));
        let mut rest = self.still[class] & !1;
        while rest != 0 {
            each(view(rest.trailing_zeros() as usize));
            rest &= rest - 1;
        }
    }
}

/// Distances to a goal, two bits each: the distance modulo 3, or 3 when it is
/// more than `known`. Neighbours differ by at most one turn, so a search that
/// knows the exact distance of one state learns that of the next. Stopping
/// early costs little: far-away states only need a bound, yet they are most
/// of the table and nearly all the work of building it.
pub struct Table {
    cells: Vec<u8>,
    /// Where each page of cells starts, in a table with so few distances that
    /// most pages are empty. Those all share the first one.
    pages: Vec<u32>,
    pub known: u8,
}

const PAGE: usize = 64;
/// A table that reaches this far at most has few distances.
const FEW: u8 = 6;

impl Table {
    pub fn new(size: usize, known: u8, goals: &[usize], next: impl Fn(usize, &mut dyn FnMut(usize))) -> Self {
        let sparse = known <= FEW;
        let mut t = Table {
            cells: vec![255; if sparse { PAGE } else { size.div_ceil(4) }],
            pages: if sparse { vec![0; size.div_ceil(4 * PAGE)] } else { vec![] },
            known,
        };
        let mut now: Vec<u32> = vec![];
        for &i in goals {
            t.claim(i, 0);
            now.push(i as u32);
        }
        for depth in 1..=known {
            let mut after = vec![];
            for &i in &now {
                next(i as usize, &mut |j| {
                    if t.claim(j, depth) && depth < known {
                        after.push(j as u32);
                    }
                });
            }
            now = after;
        }
        t
    }

    #[inline]
    fn claim(&mut self, i: usize, depth: u8) -> bool {
        let free = self.remainder(i) == 3;
        if free {
            if self.pages.get(i / 4 / PAGE) == Some(&0) {
                self.pages[i / 4 / PAGE] = self.cells.len() as u32;
                self.cells.resize(self.cells.len() + PAGE, 255);
            }
            let cell = self.cell(i);
            self.cells[cell] ^= (3 - depth % 3) << ((i & 3) * 2);
        }
        free
    }

    #[inline(always)]
    fn cell(&self, i: usize) -> usize {
        let cell = i >> 2;
        if self.pages.is_empty() { cell } else { self.pages[cell / PAGE] as usize + cell % PAGE }
    }

    /// Distance modulo 3, or 3 if unknown.
    #[inline(always)]
    pub fn remainder(&self, i: usize) -> u8 {
        self.cells[self.cell(i)] >> ((i & 3) * 2) & 3
    }

    /// Distance of state `i`, a neighbour of one at distance `near`.
    /// `known` + 1 stands for anything farther than `known`.
    #[inline(always)]
    pub fn step(&self, i: usize, near: u8) -> u8 {
        match self.remainder(i) {
            3 => self.known + 1,
            // near - 1, near or near + 1, whichever leaves this remainder.
            code => near + (code + 4 - near % 3) % 3 - 1,
        }
    }

    /// Distance of any state, by walking downhill.
    pub fn far(&self, mut i: usize, next: impl Fn(usize, &mut dyn FnMut(usize))) -> u8 {
        let mut code = self.remainder(i);
        if code == 3 {
            return self.known + 1;
        }
        let mut steps = 0;
        loop {
            let want = (code + 2) % 3;
            let mut down = None;
            next(i, &mut |j| {
                if down.is_none() && self.remainder(j) == want {
                    down = Some(j);
                }
            });
            let Some(j) = down else { return steps };
            (i, code) = (j, want);
            steps += 1;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numbers_and_back() {
        let rank = Rank::new();
        for k in [8, 12] {
            let mut count = 0;
            for (i, mask) in subsets(k).enumerate().step_by(7) {
                assert_eq!(rank.of(mask), i);
                count = i + 1;
            }
            assert!(choose(24, k as usize) as usize - count < 7);
        }
        for i in 0..5040 {
            assert_eq!(rank_perm(&perm::<7>(i)), i);
        }
    }

    #[test]
    fn distances_survive_two_bits() {
        // Numbers on a circle of 40, stepping one or three at a time.
        let next = |i: usize, f: &mut dyn FnMut(usize)| [1, 3, 37, 39].iter().for_each(|d| f((i + d) % 40));
        let all = Table::new(40, 20, &[0], next);
        let near = Table::new(40, 4, &[0], next);
        for i in 0..40usize {
            let away = i.min(40 - i);
            let exact = (away / 3 + away % 3) as u8;
            let exact = if away % 3 == 2 { exact.min(away as u8 / 3 + 2) } else { exact };
            assert_eq!(all.far(i, next), exact, "{i}");
            assert_eq!(near.far(i, next), exact.min(5), "{i}");
            next(i, &mut |j| {
                assert_eq!(all.step(j, all.far(i, next)), all.far(j, next));
                assert_eq!(near.step(j, near.far(i, next)), near.far(j, next));
            });
        }
    }
}
