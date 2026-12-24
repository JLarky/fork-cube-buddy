//! Phase 3 makes half turns of the inner layers enough for the rest: every
//! edge sticker gets onto the right kind of side, and the left and right
//! centres into a pattern that half turns can solve.
use super::pieces::{Geometry, Map, Pieces};
use super::search::{Phase, Root};
use super::table::{subsets, Classes, Mover, Rank, Table};
use super::{closure, fourth};

/// Every turn of a side, and half turns of two layers.
const TURNS: usize = 24;

#[derive(Clone, Copy)]
pub struct Node {
    wings: u32,
    middles: u16,
    centers: u16,
    /// Distance of the edges alone.
    far: u8,
}

/// With R and L limited to half turns, the 24 edge stickers fall into two
/// kinds of 12 that never mix. A wing may join the middle edge of its colours
/// either way round, as long as both end up the same way round. So the goal
/// allows a choice per edge: 1024 of them, given that a legal cube flips an
/// even number of edges and that swapping the two kinds changes nothing.
pub struct Third {
    turns: Vec<u8>,
    movers: Vec<Mover>,
    rank: Rank,
    /// Wing patterns under 16 views, with and without swapping the kinds.
    wings: Classes,
    middle_turn: Vec<u16>,
    middle_view: Vec<u16>,
    center_turn: Vec<u16>,
    center_far: Vec<u8>,
    edges: Table,
    /// One kind of edge sticker, and the slot of each edge that is of it.
    kind: u32,
    seats: [u8; 12],
    edge_of: [u8; 24],
}

// Middle edges as a mask of 24 stickers: an edge has one set bit, so eleven
// of the kind's twelve slots tell all, as the number of flips is even.
fn unpack(middles: usize, seats: &[u8; 12], partner: &[u8; 24]) -> u32 {
    let last = middles.count_ones() as usize & 1;
    let bits = middles | last << 11;
    (0..12).fold(0, |mask, e| {
        let seat = seats[e];
        mask | 1 << if bits >> e & 1 == 1 { seat } else { partner[seat as usize] }
    })
}
fn pack(mask: u32, seats: &[u8; 12]) -> u16 {
    (0..11).fold(0, |bits, e| bits | (mask >> seats[e] & 1) << e) as u16
}

/// The right colour among the x and the t centres of the right and left
/// sides. Colour swaps within either kind don't change the distance.
fn center_number([x, t]: [u8; 2]) -> usize {
    let number = |mask: u8| {
        let mask = if mask & 1 == 1 { mask } else { !mask };
        (0..mask).filter(|m| m & 1 == 1 && m.count_ones() == 4).count()
    };
    number(x) * 35 + number(t)
}

fn center_state(p: &Pieces) -> [u8; 2] {
    let read = |slots: &[u8; 24]| (0..8).fold(0, |mask, i| mask | ((slots[if i < 4 { i + 4 } else { i + 12 }] == 1) as u8) << i);
    [read(&p.x), read(&p.t)]
}

pub fn center_move(map: &Map, [x, t]: [u8; 2]) -> [u8; 2] {
    let go = |to: &[u8; 24], mask: u8| {
        (0..8).filter(|i| mask >> i & 1 == 1).fold(0, |m, i| {
            let slot = to[if i < 4 { i + 4 } else { i + 12 }];
            m | 1 << if slot < 8 { slot - 4 } else { slot - 12 }
        })
    };
    [go(&map.x, x), go(&map.t, t)]
}

impl Third {
    /// `known`: how far the table of the edges reaches.
    pub fn new(g: &Geometry, known: u8) -> Self {
        let later = super::turns(fourth);
        let turns: Vec<u8> = (0..36).filter(|t| *t < 18 || t % 3 == 1).collect();
        // Follow one sticker around, without quarter turns of R and L.
        let mut kind = 1u32;
        for _ in 0..8 {
            for &t in turns.iter().filter(|&&t| t < 18 && (t % 9 / 3 != 1 || t % 3 == 1)) {
                kind |= Mover::new(&g.turns[t as usize].m).go(kind);
            }
        }
        let mut seats = [0; 12];
        let mut edge_of = [0; 24];
        for (e, i) in (0..24).filter(|i| kind >> i & 1 == 1).enumerate() {
            seats[e] = i as u8;
            edge_of[i] = e as u8;
            edge_of[g.partner[i] as usize] = e as u8;
        }
        let rank = Rank::new();
        let maps: Vec<&Map> = turns.iter().map(|&t| &g.turns[t as usize]).collect();
        let codes: Vec<usize> = (0..g.syms.len()).filter(|&s| g.syms[s].faces[1] % 3 == 1).collect();
        let place = |s: usize| codes.iter().position(|&c| c == s).unwrap() as u8;
        // View 16 + s is view s with the two kinds swapped.
        let inverse: Vec<u8> = (0..32).map(|v| place(g.syms[codes[v % 16]].inverse as usize) + v as u8 / 16 * 16).collect();
        let swap = |mask: u32, v: usize| if v >= 16 { !mask & 0xff_ffff } else { mask };
        let patterns: Vec<u32> = subsets(12).collect();
        let views: Vec<Mover> = codes.iter().map(|&s| Mover::new(&g.syms[s].slots.w)).collect();
        let wings = Classes::new(patterns.len(), &inverse, |i, v| rank.of(swap(views[v % 16].go(patterns[i]), v)));
        let middles: Vec<u32> = (0..2048).map(|i| unpack(i, &seats, &g.partner)).collect();
        let list: Vec<Mover> = maps.iter().map(|m| Mover::new(&m.m)).collect();
        let middle_turn = middles.iter().flat_map(|&m| list.iter().map(move |t| pack(t.go(m), &seats))).collect::<Vec<_>>();
        let list: Vec<Mover> = codes.iter().map(|&s| Mover::new(&g.syms[s].slots.m)).collect();
        // In a mirror a wing leads with its other sticker, a middle edge
        // doesn't: the kinds swap for one of them.
        let view = |m: u32, v: usize| pack(swap(list[v % 16].go(m), if codes[v % 16] % 2 == 1 { v ^ 16 } else { v }), &seats);
        let middle_view = middles.iter().flat_map(|&m| (0..32).map(move |v| (m, v))).map(|(m, v)| view(m, v)).collect();

        let mut states = vec![[0; 2]; 35 * 35];
        let odd: Vec<u8> = (0..=255u8).filter(|m| m & 1 == 1 && m.count_ones() == 4).collect();
        for &x in &odd {
            for &t in &odd {
                states[center_number([x, t])] = [x, t];
            }
        }
        let center_turn: Vec<u16> =
            states.iter().flat_map(|&s| maps.iter().map(move |m| center_number(center_move(m, s)) as u16)).collect();
        let mut goals: Vec<usize> =
            closure([0xf, 0xf], |s| later.iter().map(|&t| center_move(&g.turns[t as usize], s)).collect())
                .into_iter()
                .map(center_number)
                .collect();
        goals.sort();
        goals.dedup();
        let mut center_far = vec![u8::MAX; 35 * 35 << 11];
        let mut queue: Vec<u32> = Vec::with_capacity(center_far.len());
        queue.extend(goals.iter().flat_map(|&c| [c << 11, c << 11 | 2047]).map(|i| i as u32));
        for &i in &queue {
            center_far[i as usize] = 0;
        }
        let mut i = 0;
        while let Some(&state) = queue.get(i) {
            i += 1;
            let (c, m) = (state as usize >> 11, state as usize & 2047);
            for k in 0..TURNS {
                let next = (center_turn[c * TURNS + k] as usize) << 11 | middle_turn[m * TURNS + k] as usize;
                if center_far[next] == u8::MAX {
                    center_far[next] = center_far[state as usize] + 1;
                    queue.push(next as u32);
                }
            }
        }
        drop(queue);
        let movers: Vec<Mover> = maps.iter().map(|m| Mover::new(&m.w)).collect();
        let mut third = Third {
            turns,
            movers,
            rank,
            wings,
            middle_turn,
            middle_view,
            center_turn,
            center_far,
            edges: Table::new(0, 0, &[], |_, _| {}),
            kind,
            seats,
            edge_of,
        };
        let goals: Vec<usize> = [(kind, 2047), (!kind & 0xff_ffff, 0)].iter().map(|&(w, m)| third.index(w, m)).collect();
        third.edges = Table::new(third.wings.len() << 11, known, &goals, |i, each| third.around(i, &patterns, each));
        third
    }

    pub fn known(&self) -> u8 {
        self.edges.known
    }

    #[inline(always)]
    fn index(&self, wings: u32, middles: usize) -> usize {
        let class = self.wings.of[self.rank.of(wings)] as usize;
        (class >> 5) << 11 | self.middle_view[middles << 5 | class & 31] as usize
    }

    fn around(&self, i: usize, patterns: &[u32], each: &mut dyn FnMut(usize)) {
        let (wings, middles) = (patterns[self.wings.chosen[i >> 11] as usize], i & 2047);
        for k in 0..TURNS {
            let next = self.index(self.movers[k].go(wings), self.middle_turn[middles * TURNS + k] as usize);
            let middles = next & 2047;
            self.wings.twins(next >> 11, |v| self.middle_view[middles << 5 | v] as usize, |m| each(next >> 11 << 11 | m));
        }
    }

    /// Distance of a state found by the search, the same way `Table::far`
    /// does it, but without a list of all wing patterns.
    fn measure(&self, node: &Node) -> u8 {
        let mut n = *node;
        let mut steps = 0;
        n.far = self.edges.remainder(self.index(n.wings, n.middles as usize));
        if n.far == 3 {
            return self.known() + 1;
        }
        loop {
            let want = (n.far + 2) % 3;
            let down = (0..TURNS).find_map(|k| {
                let (wings, middles) = (self.movers[k].go(n.wings), self.middle_turn[n.middles as usize * TURNS + k]);
                (self.edges.remainder(self.index(wings, middles as usize)) == want).then_some((wings, middles))
            });
            let Some((wings, middles)) = down else { return steps };
            n = Node { wings, middles, far: want, ..n };
            steps += 1;
        }
    }

    /// One start for each choice of which way round the edges go together,
    /// unless it is hopelessly far.
    pub fn roots(&self, p: &Pieces, most: u8) -> Vec<Root<Node>> {
        let centers = center_number(center_state(p)) as u16;
        // Bits that change when edge `e` goes together the other way round.
        let mut flip = [(0u32, 0u32); 12];
        let (mut wings, mut middles) = (0, 0);
        for i in 0..24 {
            flip[self.edge_of[p.w[i] as usize] as usize].0 |= 1 << i;
            flip[self.edge_of[p.m[i] as usize] as usize].1 |= 1 << i;
            wings |= (self.kind >> p.w[i] & 1) << i;
            middles |= (self.kind >> p.m[i] & 1) << i;
        }
        let mut roots = vec![];
        for step in 0..1024u32 {
            // A Gray code changes one edge at a time; edge 10 keeps the
            // number of changes even and edge 11 never changes.
            if step > 0 {
                for e in [step.trailing_zeros() as usize, 10] {
                    wings ^= flip[e].0;
                    middles ^= flip[e].1;
                }
            }
            let node = Node { wings, middles: pack(middles, &self.seats), centers, far: 0 };
            let near = self.center_far[(centers as usize) << 11 | node.middles as usize];
            if near > most {
                continue;
            }
            let far = self.measure(&node);
            if far <= most {
                roots.push(Root { far: far.max(near), node: Node { far, ..node } });
            }
        }
        roots
    }
}

impl Phase for Third {
    type Node = Node;

    fn turns(&self) -> &[u8] {
        &self.turns
    }

    #[inline(always)]
    fn step(&self, node: &Node, k: usize, left: u8) -> Result<Node, u8> {
        let centers = self.center_turn[node.centers as usize * TURNS + k];
        let middles = self.middle_turn[node.middles as usize * TURNS + k];
        let far = self.center_far[(centers as usize) << 11 | middles as usize];
        if far > left {
            return Err(far - left);
        }
        let wings = self.movers[k].go(node.wings);
        let far = self.edges.step(self.index(wings, middles as usize), node.far);
        if far > left { Err(far - left) } else { Ok(Node { wings, middles, centers, far }) }
    }
}
