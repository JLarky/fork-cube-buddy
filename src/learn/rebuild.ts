import { solved, type Engine } from '../engine'

// Same cyclic sticker order as EDGES and CORNERS in the cube engine.
const edges = [[7,19],[5,10],[1,46],[3,37],[28,25],[32,16],[34,52],[30,43],[23,12],[48,14],[50,39],[21,41]]
const corners = [[8,9,20],[2,45,11],[0,36,47],[6,18,38],[29,26,15],[35,17,51],[33,53,42],[27,44,24]]
const slots = [...edges, ...corners].map(indices => ({
  indices,
  choices: (indices.length === 2 ? edges : corners).flatMap((piece, id) =>
    piece.map((_, shift) => ({
      bit: 1 << (indices.length === 2 ? id : 12 + id),
      colors: piece.map((_, i) => solved[piece[(i + shift) % piece.length]]),
    }))),
}))

// Try the most constrained pieces first. Stop on a tie or an expensive
// search: another look is cheaper and safer than guessing.
export function uniqueCube(engine: Engine, known: string) {
  for (let i = 4; i < 54; i += 9) if (known[i] !== '?' && known[i] !== solved[i]) return
  const order = slots.map(({ indices, choices }) => ({
    indices,
    choices: choices.filter(({ colors }) => indices.every((i, j) => known[i] === '?' || known[i] === colors[j])),
  })).sort((a, b) => a.choices.length - b.choices.length)
  const state = [...solved]
  let answer: string | undefined
  let budget = 3000
  function search(depth: number, used: number): boolean {
    if (--budget < 0) return false
    if (depth === order.length) {
      const cube = state.join('')
      if (!engine.valid(cube)) return true
      if (answer) return false
      answer = cube
      return true
    }
    const { indices, choices } = order[depth]
    for (const { bit, colors } of choices) {
      if (used & bit) continue
      indices.forEach((i, j) => state[i] = colors[j])
      if (!search(depth + 1, used | bit)) return false
    }
    return true
  }
  return search(0, 0) ? answer : undefined
}

export class Rebuild {
  active = false
  private votes = Array.from({ length: 54 }, () => ({ recent: '', at: -Infinity }))
  private known = '?'.repeat(54)
  private conflicts = 0
  private since?: number
  private last = -Infinity

  get stickers() { return this.known }

  get sides() {
    return Array.from({ length: 6 }, (_, i) => !this.known.slice(i * 9, i * 9 + 9).includes('?'))
  }

  prompting(at: number) {
    return this.since !== undefined && at - this.since >= 2500
  }

  read(engine: Engine, labels: string, at: number) {
    // Two adjoining centers fix the orientation independently of the
    // tracker's guess. Reject a frame with any contradictory center.
    let centers = 0
    for (let i = 4; i < 54; i += 9) {
      if (labels[i] === '?') continue
      if (labels[i] !== solved[i]) return
      centers++
    }
    if (centers < 2 || labels.replaceAll('?', '').length < 9) return
    if (at - this.last > 1500) this.since = at
    this.last = at
    let changed = 0
    for (let i = 0; i < 54; i++)
      if (labels[i] !== '?' && this.known[i] !== '?' && labels[i] !== this.known[i]) changed++
    this.conflicts = changed >= 3 ? this.conflicts + 1 : 0
    // A strip changing persistently means the hidden sides may have
    // changed too. Start a fresh scan, keeping the prompt active.
    if (this.conflicts >= 2) {
      for (const vote of this.votes) vote.recent = ''
      this.known = '?'.repeat(54)
      this.conflicts = 0
    }
    const known = this.votes.map((vote, i) => {
      if (at - vote.at > 6000) vote.recent = ''
      if (labels[i] !== '?') {
        vote.recent = (vote.recent + labels[i]).slice(-24)
        vote.at = at
      }
      // A supermajority must include the median.
      const color = [...vote.recent].sort()[vote.recent.length >> 1]
      if (!color || vote.recent.length < 4) return '?'
      return [...vote.recent].filter(c => c === color).length >= Math.max(4, vote.recent.length * 0.65) ? color : '?'
    }).join('')
    if (changed >= 3 || known === this.known) return
    this.known = known
    if (known.replaceAll('?', '').length < 30) return
    let confirmed = 0
    for (let i = 4; i < 54; i += 9) if (known[i] !== '?') confirmed++
    if (confirmed < 4) return
    return uniqueCube(engine, known)
  }
}
