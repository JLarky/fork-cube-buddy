import { sizeOf, turnBig } from '../big-moves'
import { faces } from '../engine'
import { places } from '../pose/box'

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
    if (drawn.size > 400) drawn.clear()
    drawn.set(state, all)
  }
  return all
}

export class BoxTiles {
  readonly count: number
  private at: Int32Array
  private code: Uint8Array
  private known = new Map<string, number>()

  constructor(tiles: Seen[]) {
    const read = tiles.filter(t => t.c)
    this.count = read.length
    this.at = Int32Array.from(read.map(t => t.i))
    this.code = Uint8Array.from(read.map(t => 6 * faces.indexOf(t.c)))
  }

  // How many tiles are wrong if this is the cube, held whichever way suits it
  // best. A turned cube is the same cube: so U2 needs a row that stays.
  misses(state: string) {
    const known = this.known.get(state)
    if (known !== undefined) return known
    const all = holds(state), { at, code } = this
    let best = Infinity
    for (let k = 0; k < 24; k++) {
      const from = k * state.length
      let sum = 0
      for (let j = 0; j < at.length && sum < best; j++) sum += cost[code[j] + all[from + at[j]]]
      if (sum < best) best = sum
    }
    this.known.set(state, best /= 2)
    return best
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

// Turns of a middle layer alone, which no plan asks for but hands can make.
const middles = (state: string) => {
  const k = (sizeOf(state) + 1) / 2
  return [...'FRU'].flatMap(f => ['', "'", '2'].map(tail => turnBig(state, k + f + tail)))
}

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

export type BoxRead = {
  advance?: number // as many turns are made
  slip?: number // this wrong turn is
  tells?: 'before' | 'after' // this picture alone
}

// Follows a turn by single tiles, all sides in a picture together. Only tiles
// on which two cubes differ can decide between them, two at least.
export class BoxFollow {
  private rivals: string[][]
  private made = new Agreed(3, 160)
  private wrong = new Agreed(5, 500)
  private least: number

  // `states`: before the turn, after it, after the next one. `rivals`: what else
  // it could be instead of each turn. `slips`: likely wrong turns.
  constructor(private states: string[], rivals: string[][], private slips: { state: string; others: string[] }[]) {
    this.rivals = rivals.map((group, i) => [...new Set(i ? group : [...group, ...middles(states[0])])].filter(s => !states.includes(s, 1)))
    this.least = Math.ceil(.55 * sizeOf(states[0]) ** 2)
  }

  reset() {
    this.made.reset()
    this.wrong.reset()
  }

  // `text`: a letter for each tile of the outline, '.' for one we can't read.
  read(at: number, text: string): BoxRead {
    const tiles = new BoxTiles([...text].flatMap((c, i) => c === '.' ? [] : { i, c }))
    if (tiles.count < this.least) return {}
    const errors = this.states.map(s => tiles.misses(s))
    const clear = (state: string, others: string[]) => {
      const most = tiles.misses(state)
      return most <= 1 && others.every(s => tiles.misses(s) >= most + 2)
    }
    let turns = 0
    for (let i = 1; i < errors.length && !turns; i++)
      if (errors.slice(1, i).every(e => e > 1) && errors[0] > 1 &&
        clear(this.states[i], [this.states[0], ...this.rivals.slice(0, i).flat()])) turns = i
    const slip = turns ? -1 : this.slips.findIndex(({ state, others }) => clear(state, [this.states[0], ...others]))
    const advance = this.made.enough(at, turns, errors[1] <= 1) ? turns : undefined
    const wrong = this.wrong.enough(at, slip + 1, false) ? slip : undefined
    return { advance, slip: wrong, tells: turns ? 'after' : errors[0] <= 1 && errors.slice(1).every(e => e >= errors[0] + 2) ? 'before' : undefined }
  }
}
