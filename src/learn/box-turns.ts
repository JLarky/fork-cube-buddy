import { sizeOf, turnBig } from '../big-moves'
import { faces } from '../engine'
import { places } from '../pose/box'
import type { Big } from '../size'
import { lineTurns, steady } from './big-visibility'

// Single tiles of up to three sides, each at its place on the outline of the
// cube. Which side is which isn't known: `i` counts on from an unnamed one.
export type Seen = { i: number; c: string }

// Colors the camera mixes up: seeing one for the other says less.
const alike = ['RL', 'LR', 'UD', 'DU']
const cost = Uint8Array.from({ length: 36 }, (_, k) => {
  const a = Math.floor(k / 6), b = k % 6
  return a === b ? 0 : alike.includes(faces[a] + faces[b]) ? 1 : 2
})

const drawn = new Map<string, Uint8Array>()
// A cube in all 24 holds.
export function holds(state: string) {
  let all = drawn.get(state)
  if (!all) {
    const codes = [...state].map(c => faces.indexOf(c))
    all = Uint8Array.from(places(sizeOf(state)).flatMap(place => place.map(i => codes[i])))
    if (drawn.size > 900) drawn.clear()
    drawn.set(state, all)
  }
  return all
}

export class BoxTiles {
  readonly count: number
  private at: Int32Array
  private code: Uint8Array
  private known = new Map<string, { errors: number; hold: number }>()

  constructor(tiles: Seen[]) {
    const read = tiles.filter(t => t.c)
    this.count = read.length
    this.at = Int32Array.from(read.map(t => t.i))
    this.code = Uint8Array.from(read.map(t => 6 * faces.indexOf(t.c)))
  }

  static from(text: string) {
    return new BoxTiles([...text].flatMap((c, i) => c === '.' ? [] : { i, c }))
  }

  // How many tiles are wrong if this is the cube, held whichever way suits it
  // best. A turned cube is the same cube: so U2 needs a row that stays.
  misses(state: string) {
    return this.closest(state).errors
  }

  private closest(state: string) {
    const known = this.known.get(state)
    if (known) return known
    const all = holds(state), { at, code } = this
    let best = Infinity, hold = 0
    for (let k = 0; k < 24; k++) {
      const from = k * state.length
      let sum = 0
      for (let j = 0; j < at.length && sum < best; j++) sum += cost[code[j] + all[from + at[j]]]
      if (sum < best) {
        best = sum
        hold = k
      }
    }
    const match = { errors: best / 2, hold }
    this.known.set(state, match)
    return match
  }

  playerHolds(state: string, opposite?: boolean) {
    const n = sizeOf(state)
    if (this.count < Math.ceil(.55 * n ** 2)) return []
    const { errors, hold } = this.closest(state)
    if (errors > 1) return []
    const all = holds(state), limit = 2 * (errors + 2)
    for (let k = 0; k < 24; k++) {
      if (k === hold) continue
      let sum = 0
      for (let j = 0; j < this.at.length && sum < limit; j++) sum += cost[this.code[j] + all[k * state.length + this.at[j]]]
      if (sum < limit) return []
    }
    const place = places(n)[hold], middle = n * n >> 1
    const center = (f: string) => state[place[faces.indexOf(f) * n * n + middle]]
    // The camera looks at F in its outline. Across the table it sees our
    // back, and a forward tilt can bring our top onto F and our back onto D.
    return (opposite ? ['UB', 'FU'] : ['UF', 'FD']).map(pair => [...pair].map(center).join(''))
  }

  playerHold(state: string, opposite?: boolean) {
    const area = state.length / 6
    let top = 0, bottom = 0
    for (const i of this.at) {
      if (i < area) top++
      else if (i >= 3 * area && i < 4 * area) bottom++
    }
    // Use the two views only when the outline shows which one we have.
    const least = Math.ceil(Math.sqrt(area))
    if (top >= least && !bottom) return this.playerHolds(state, opposite)[0]
    if (bottom >= least && !top) return this.playerHolds(state, opposite)[1]
  }

  // On a near match, find the well-read tile that speaks for an extra turn.
  // The fixed centers give both states the same hold in this picture.
  extraEvidence(state: string, extras: () => string[]) {
    const { errors, hold } = this.closest(state)
    if (errors !== 1) return []
    const place = places(sizeOf(state))[hold], { at, code } = this
    const witness = at.findIndex((i, j) => cost[code[j] + faces.indexOf(state[place[i]])] === 2)
    if (witness < 0) return []
    const tile = place[at[witness]], color = faces[code[witness] / 6]
    return extras().filter(other => {
      if (other[tile] !== color) return false
      let sum = 0
      for (let j = 0; j < at.length && sum <= 2; j++) sum += cost[code[j] + faces.indexOf(other[place[at[j]]])]
      return sum <= 2
    }).map(other => state + other + tile)
  }

  // Quicker, for a cube we ask about only once.
  fits(state: string, most: number) {
    return places(sizeOf(state)).some(place => {
      let sum = 0
      for (let j = 0; j < this.at.length && sum <= 2 * most; j++) sum += cost[this.code[j] + faces.indexOf(state[place[this.at[j]]])]
      return sum <= 2 * most
    })
  }
}

// Any single turn. Those of an inner layer alone are hard to make by mistake.
const singles = (n: Big) => [
  ...lineTurns(n), ...[...'FRU'].flatMap(f => ['', "'", '2'].map(tail => (n + 1) / 2 + f + tail)),
].map(move => ({ move, inner: /^\d[A-Z](?!w)/.test(move) }))

// Pictures that agree, without one against them in between.
class Agreed {
  private times: number[] = []
  private what = 0

  constructor(private count: number, private span: number) {}
  reset() { this.times = [] }

  // `quiet`: this picture can't tell, but fits.
  enough(at: number, what: number, quiet: boolean) {
    if (what ? what !== this.what : !quiet) this.times = []
    if (!what) return false
    this.what = what
    this.times = [...this.times.filter(t => at - t < 2000), at]
    return this.times.length >= this.count && at - this.times[0] >= this.span
  }
}

// They made another turn than the one asked for, or one more after it.
export type Other = { move: string; after: boolean; state: string }

export type BoxRead = {
  advance?: number // as many turns are made
  slip?: number // this wrong turn is
  other?: Other // or this one, which we didn't think of
  candidate?: Other // one picture fits an otherwise unnamed turn
  tells?: 'before' | 'after' // this picture alone
  ambiguous?: true // changed tiles fit the turn, but its rivals still fit
}

// Follows a turn by single tiles, all sides in a picture together. Only tiles
// on which two cubes differ can decide between them, two at least.
export class BoxFollow {
  private rivals: string[][]
  // Cubes that differ from the asked one by an inner layer. A hand over one row
  // can hide that for long. Then time decides: nobody turns only that by mistake.
  private hidden = new Set<string>()
  private made = new Agreed(3, 160)
  private slowly = new Agreed(6, 1200)
  private wrong = new Agreed(5, 500)
  private astray = new Agreed(5, 1500)
  private others?: (Other & { inner: boolean; known: boolean })[]
  private odd: { at: number; states: string[] }[] = []
  private extras = new Map<number, string[]>()
  private evidence?: { at: number; keys: Set<string> }
  private doubtfulAt = -Infinity
  private least: number
  private n: Big

  // `states`: before the turn, after it, after the next one. `rivals`: what else
  // it could be instead of each turn. `slips`: likely wrong turns. `moves`: the
  // turn itself and the one after it. `held`: the cube as it is held after it.
  constructor(private states: string[], rivals: string[][], private slips: { state: string; others: string[] }[], private moves: string[], private held: string) {
    const n = this.n = sizeOf(states[0]) as Big
    const made = singles(n).map(t => ({ ...t, state: steady(turnBig(states[0], t.move), states[0]) }))
    this.rivals = rivals.map((group, i) => [...new Set(i ? group : [...group, ...made.map(t => t.state)])].filter(s => !states.includes(s, 1)))
    if (!/^\d[A-Z](?!w)/.test(moves[0])) {
      for (const t of made) if (t.inner) this.hidden.add(t.state)
      // The same cube may take a likelier turn.
      for (const t of made) if (!t.inner) this.hidden.delete(t.state)
      for (const s of slips) this.hidden.delete(s.state)
    }
    this.least = Math.ceil(.55 * n ** 2)
  }

  reset() {
    for (const votes of [this.made, this.slowly, this.wrong, this.astray]) votes.reset()
    this.odd = []
    this.evidence = undefined
    this.doubtfulAt = -Infinity
  }

  // Every cube one turn from the one before, or from the one asked for.
  private get further() {
    if (this.others) return this.others
    const [before] = this.states, layers = this.moves.map(m => m.replace(/['2]$/, ''))
    const seen = new Set(this.states)
    this.others = [false, true].flatMap(late => singles(this.n).sort((a, b) => +a.inner - +b.inner).flatMap(({ move, inner }) => {
      const state = steady(turnBig(late ? this.held : before, move), before)
      if (seen.has(state)) return []
      seen.add(state)
      // Half of a half turn is on the way, and the likely wrong turns have a name.
      const known = layers[+late] === move.replace(/['2]$/, '') || this.slips.some(s => s.state === state)
      return [{ move, after: late, state, inner, known }]
    }))
    return this.others
  }

  // Lately another cube, one turn away, fitted clearly better than this one.
  denies(at: number, possible: (state: string) => boolean) {
    return at - this.doubtfulAt < 1200 || this.odd.filter(o => at - o.at < 1200 && o.states.some(possible)).length > 1
  }

  private after(turn: number) {
    let states = this.extras.get(turn)
    if (!states) {
      const state = this.states[turn]
      states = [...new Set(singles(this.n).map(({ move }) => steady(turnBig(state, move), state)))]
        .filter(s => !this.states.includes(s))
      this.extras.set(turn, states)
    }
    return states
  }

  private extra(at: number, tiles: BoxTiles, errors: number[]) {
    const keys = errors[0] > 1 && Math.min(...errors) === 1
      ? errors.flatMap((error, i) => error === 1 ? tiles.extraEvidence(this.states[i], () => this.after(i)) : [])
      : []
    const previous = this.evidence
    const repeated = !!previous && at > previous.at && at - previous.at < 1200 && keys.some(key => previous.keys.has(key))
    this.evidence = keys.length ? { at, keys: new Set(keys) } : undefined
    this.doubtfulAt = repeated ? at : -Infinity
    return repeated
  }

  read(at: number, tiles: BoxTiles): BoxRead {
    if (tiles.count < this.least) return {}
    const errors = this.states.map(s => tiles.misses(s))
    const doubtful = this.extra(at, tiles, errors)
    const clear = (state: string, others: string[]) => {
      const most = tiles.misses(state)
      return most <= 1 && others.every(s => tiles.misses(s) >= most + 2)
    }
    let turns = 0
    for (let i = 1; i < errors.length && !turns; i++)
      if (errors.slice(1, i).every(e => e > 1) && errors[0] > 1 &&
        clear(this.states[i], [this.states[0], ...this.rivals.slice(0, i).flat()])) turns = i
    // Only a layer inside could still be otherwise, and doesn't fit better.
    const nearly = turns === 1 || !turns && clear(this.states[1], [this.states[0], ...this.rivals[0].filter(s => !this.hidden.has(s))]) &&
      [...this.hidden].every(s => tiles.misses(s) >= errors[1])
    const slip = turns || nearly ? -1 : this.slips.findIndex(({ state, others }) => clear(state, [this.states[0], ...others]))
    // Not where it should be: another turn may explain it.
    let other = 0
    if (errors.every(e => e > 1)) {
      const fits = this.further.filter(o => tiles.fits(o.state, 4))
      const better = (state: string) => {
        const most = tiles.misses(state)
        return errors.every((e, i) => e >= Math.max(2 * most, most + (i === 1 ? 1.5 : 2)))
      }
      const alternatives = fits.filter(o => better(o.state)).map(o => o.state)
      if (alternatives.length) this.odd = [...this.odd.slice(-9), { at, states: alternatives }]
      const likely = fits.filter(o => tiles.misses(o.state) <= 2).filter((o, _, all) => !o.inner || all.every(p => p.inner))
      if (slip < 0 && errors.every(e => e >= 2) && likely.length === 1 && !likely[0].known && tiles.misses(likely[0].state) <= 1) other = 1 + this.further.indexOf(likely[0])
    } else if (errors[1] <= 1) this.odd = []
    const advance = this.made.enough(at, doubtful ? 0 : turns, !doubtful && errors[1] <= 1) ||
      this.slowly.enough(at, !doubtful && nearly ? 1 : 0, false) ? turns || 1 : undefined
    const wrong = this.wrong.enough(at, slip + 1, false) ? slip : undefined
    const found = this.astray.enough(at, other, false) ? this.further[other - 1] : undefined
    return {
      advance, slip: wrong, other: found, candidate: other ? this.further[other - 1] : undefined,
      ...(!turns && !doubtful && errors[0] >= 4 && errors[1] <= 1 ? { ambiguous: true } : {}),
      tells: turns && !doubtful ? 'after' : errors[0] <= 1 && errors.slice(1).every(e => e >= errors[0] + 2) ? 'before' : undefined,
    }
  }
}
