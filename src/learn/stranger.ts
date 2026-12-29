import { turnBig } from '../big-moves'
import { side } from '../engine'
import type { Big } from '../size'
import { grids, lineTurns } from './big-visibility'
import { BoxTiles, type Seen } from './box-turns'

const needed = 5, span = 3000, memory = 15000

// Two different cubes can have the same six sides, joined another way. Then a
// scan may give us the wrong one, and no turn ever comes out right. Notice it
// by two sides seen together: each is a side of our cube, but they never sit
// like this beside each other. An outline that is off, or a turn half made,
// doesn't match any side, so it says nothing.
export class Stranger {
  private odd: { at: number; tiles: BoxTiles }[] = []
  private states: string[] = []
  private sides: string[][] = []
  private search?: Iterator<boolean>
  seen = false

  // `states`: our cube before this turn, after it and after the next ones.
  read(at: number, text: string, states: string[]) {
    if (states.join() !== this.states.join()) {
      // What was odd before a turn may be right after it.
      this.odd = []
      this.search = undefined
      this.seen = false
      this.states = states
      this.sides = [...new Set(states.flatMap(s => [...'URFDLB'].flatMap(f => grids([...side(s, f)]).map(g => g.join('')))))].map(s => [...s])
    }
    const tiles = this.known(text)
    if (!tiles) return this.seen
    const errors = Math.min(...states.map(s => tiles.misses(s)))
    if (errors <= 1) {
      this.odd = []
      this.search = undefined
      return this.seen = false
    }
    if (errors < 4 || this.seen) return this.seen
    this.odd = this.odd.filter(o => at - o.at < memory)
    // A few apart say more than many of the same moment.
    if (!(at - this.odd.at(-1)?.at! < 500)) this.odd.push({ at, tiles })
    if (!this.search && (this.odd.length < needed || at - this.odd[0].at < span)) return false
    this.search ??= this.others()
    for (const end = performance.now() + 12; performance.now() < end;) {
      const { value, done } = this.search.next()
      if (done) return this.seen = true
      if (!value) continue
      // Their own turns, then. Look again only with new pictures.
      this.odd = []
      this.search = undefined
      break
    }
    return false
  }

  // The tiles of the sides that are a side of our cube, if there are two.
  private known(text: string) {
    const count = text.length / 6, found: Seen[] = []
    let sides = 0
    for (let from = 0; from < text.length; from += count) {
      const tiles = [...text.slice(from, from + count)].flatMap((c, i) => c === '.' ? [] : { i, c })
      if (tiles.length < .36 * count || !this.sides.some(s => tiles.every(({ i, c }) => s[i] === c))) continue
      sides++
      found.push(...tiles.map(({ i, c }) => ({ i: from + i, c })))
    }
    return sides > 1 ? new BoxTiles(found) : undefined
  }

  // One or two turns of their own could look like this too. There are thousands:
  // look through them a little with each picture. Those after the turn asked
  // for are among them.
  private *others() {
    const [state] = this.states, n = Math.sqrt(state.length / 6) as Big, k = (n + 1) / 2
    const turns = [...lineTurns(n), ...[...'FRU'].flatMap(f => ['', "'", '2'].map(tail => k + f + tail))]
    const axis = (move: string) => 'FBRLUD'.indexOf(move.match(/[A-Z]/)![0]) >> 1
    const last = this.odd.slice(-needed)
    for (const [i, a] of turns.entries()) {
      const once = turnBig(state, a)
      for (const b of ['', ...turns.filter((b, j) => axis(b) !== axis(a) || j > i)]) {
        const cube = b ? turnBig(once, b) : once
        yield last.filter(o => o.tiles.fits(cube, 1)).length * 2 > needed
      }
    }
  }
}
