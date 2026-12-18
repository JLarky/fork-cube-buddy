//! The depth-first search all phases share.

pub trait Phase {
    type Node: Copy;
    fn turns(&self) -> &[u8];
    /// The state after turn number `k`, if it may be `left` turns from the
    /// goal; otherwise how many turns too far it is at least.
    fn step(&self, node: &Self::Node, k: usize, left: u8) -> Result<Self::Node, u8>;
}

/// Where a phase starts: a state and its least possible distance.
pub struct Root<N> {
    pub node: N,
    pub far: u8,
}

/// Can `turn` follow `last`? Turns about one axis commute, so allow them in
/// a single order only.
#[inline]
pub fn follows(last: Option<u8>, turn: u8) -> bool {
    match last {
        Some(last) => last / 3 % 3 != turn / 3 % 3 || last / 3 < turn / 3,
        None => true,
    }
}

pub struct Search<'a> {
    pub path: Vec<u8>,
    /// States looked at so far, and when to stop looking for more results.
    /// The limit doesn't count until there is one.
    pub nodes: u64,
    pub limit: u64,
    pub any: bool,
    /// Gets each way to the goal. Says if there are any results, and if
    /// there are enough.
    pub found: &'a mut dyn FnMut(&[u8]) -> (bool, bool),
}

impl Search<'_> {
    /// Try every way to the goal in exactly `left` turns. True if stopped.
    pub fn run<P: Phase>(&mut self, phase: &P, node: &P::Node, left: u8) -> bool {
        if left == 0 {
            let (more, stop) = (self.found)(&self.path);
            self.any |= more;
            return stop;
        }
        let turns = phase.turns();
        let last = self.path.last().copied();
        let mut k = 0;
        while k < turns.len() {
            let turn = turns[k];
            k += 1;
            if !follows(last, turn) {
                continue;
            }
            self.nodes += 1;
            match phase.step(node, k - 1, left - 1) {
                Ok(next) => {
                    self.path.push(turn);
                    if self.run(phase, &next, left - 1) {
                        return true;
                    }
                    self.path.pop();
                }
                // More or less of the same turn is one turn away from here.
                Err(2..) => {
                    while k < turns.len() && turns[k] / 3 == turn / 3 {
                        k += 1;
                    }
                }
                Err(_) => {}
            }
        }
        self.any && self.nodes > self.limit
    }
}
