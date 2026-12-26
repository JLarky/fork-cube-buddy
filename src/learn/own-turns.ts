import { inverseOf, turnBig } from '../big-moves'
import { faces } from '../engine'
import type { Big } from '../size'
import { rotate } from '../tracker'
import { centerOf, grids, steady } from './big-visibility'
import { regrip } from './grips'

// The learner finished a line their own way. The cube before that is known, and
// people nearly always make one turn, two, a trick A B A', or a trick with one
// more turn before or after it. List all of these, and keep those that fit the
// sides we have seen. Everything is in the grip in which the middles stay.

// Where each sticker of the new cube comes from. `rank`: 1 is the most likely.
type Way = { moves: string[]; map: Uint16Array; rank: number }
type Family = { before: Way[]; after: Way[] }
const catalogs = new Map<Big, Family[]>()

const axis = (move: string) => faces.indexOf(move.match(/[URFDLB]/)![0]) % 3

function* catalog(n: Big): Generator<void, Family[]> {
  const known = catalogs.get(n)
  if (known) return known
  const labels = Array.from({ length: 6 * n * n }, (_, i) => String.fromCharCode(i)).join('')
  const index = (s: string) => Uint16Array.from(s, c => c.charCodeAt(0))
  const none: Way = { moves: [], map: index(labels), rank: 0 }
  const singles: Way[] = []
  const turns = new Map<string, { map: Uint16Array; back: Uint16Array }>()
  // A turn with the middle layer is the others turned, and a new grip.
  for (let k = 1; k <= (n + 1) / 2; k++) for (const f of faces) for (const tail of ['', "'", '2']) {
    const move = (k > 2 ? k : '') + f + (k > 1 ? 'w' : '') + tail
    if (k > n / 2 && n === 5) continue // 3Rw is hard to hold, and is Lw' and a regrip
    const map = index(turnBig(labels, move))
    turns.set(move, { map, back: index(turnBig(labels, inverseOf(move))) })
    if (k < n / 2) singles.push({ moves: [move], map, rank: 1 })
    yield
  }
  const tricks: Way[] = []
  const seen = new Set<string>()
  const grips = new Map<string, Uint16Array>()
  const top = n * n >> 1, front = 2 * n * n + top
  let work = 0
  for (const [a, { map: open, back }] of turns) for (const [b, { map: middle }] of turns) {
    if (axis(a) === axis(b)) continue
    if (++work % 8 === 0) yield
    let map = new Uint16Array(labels.length)
    for (let i = 0; i < map.length; i++) map[i] = open[middle[back[i]]]
    if (map[top] !== top || map[front] !== front) {
      const hold = map[top] + ' ' + map[front]
      let grip = grips.get(hold)
      if (!grip) grips.set(hold, grip = index(turnBig(labels, ...regrip(String.fromCharCode(...map), labels[top], labels[front]))))
      map = grip.map(i => map[i])
    }
    const key = String.fromCharCode(...map)
    if (seen.has(key)) continue
    seen.add(key)
    tricks.push({ moves: [a, b, inverseOf(a)], map, rank: 2 })
  }
  const pairs: Way[] = []
  for (const a of singles) for (const b of singles) {
    if (axis(a.moves[0]) === axis(b.moves[0]) && a.moves[0] > b.moves[0]) continue
    pairs.push({ moves: [...a.moves, ...b.moves], map: b.map.map(i => a.map[i]), rank: 3 })
  }
  yield
  const result = [
    { before: [none, ...singles], after: [none, ...singles, ...tricks] },
    { before: tricks, after: singles },
    // Any three turns. Rare, but they can look like a trick from two sides.
    { before: pairs, after: singles },
  ]
  catalogs.set(n, result)
  return result
}

const pairAge = 450 // two pictures of a side this close together confirm it
const quick = 700 // nobody turns a layer AND shows another side in less
const gap = 2500 // after this long without a side, start again
const oldest = 12000
const margin = 3 // every other way must have this many stickers more against it,
const sure = 2 // or this many if ours has none

// One side of the resting cube, from several pictures. `votes` counts colors.
class Look {
  private votes: Map<string, number>[]
  cells: string[]
  private odd: { at: number; cells: string[] }[] = [] // pictures that differ
  last: number

  constructor(readonly face: number, at: number, a: string[], b: string[], public fixed: boolean, readonly since = at) {
    this.last = at
    this.votes = a.map(() => new Map())
    this.cells = a
    this.count(a)
    this.count(likest(a, b))
  }

  private count(cells: string[]) {
    this.votes.forEach((v, i) => cells[i] && v.set(cells[i], (v.get(cells[i]) ?? 0) + 1))
    this.cells = this.votes.map(v => {
      const [first, second] = [...v].sort((a, b) => b[1] - a[1])
      return first && first[1] >= 2 && first[1] > 2 * (second?.[1] ?? 0) ? first[0] : ''
    })
  }

  // The same side again: true. Another pattern: the pictures that show it. One
  // alone may be a bad picture: undefined.
  see(at: number, cells: string[], fixed: boolean): boolean | [string[], string[]] | undefined {
    const free = !fixed || !this.fixed
    const turned = free ? grids(cells) : [cells]
    const wrong = turned.map(g => clashes(this.cells, g))
    const least = Math.min(...wrong)
    this.odd = this.odd.filter(o => at - o.at <= 1000)
    if (least > 1) {
      const again = this.odd.find(o => at - o.at >= 60 && clashes(o.cells, cells) <= 1 + cells.length * .06 &&
        cells.filter((c, i) => c && c === o.cells[i] && this.cells[i] && this.cells[i] !== c).length >= 2) ??
        // This side's own roll may be unknown: compare in every one.
        (free ? this.odd.find(o => at - o.at >= 60 && grids(cells).some(g => clashes(o.cells, g) === 0)) : undefined)
      this.odd.push({ at, cells })
      if (again) return [cells, again.cells]
      // A few bad stickers. The good ones still count.
      if (least <= 1 + cells.length * .06 && !this.odd.some(o => o.at < at && at - o.at <= 200)) this.count(turned[wrong.indexOf(least)])
      return
    }
    this.last = at
    const k = wrong.indexOf(least)
    // The first picture with a known roll settles it for all before.
    if (fixed && !this.fixed) {
      this.votes = rotate(this.votes, (4 - k) % 4)
      this.fixed = true
      this.count(cells)
    } else this.count(turned[k])
    return true
  }
}

const likest = (a: string[], b: string[]) => grids(b).reduce((best, g) => clashes(a, g) < clashes(a, best) ? g : best, b)

const clashes = (a: string[], b: string[]) => {
  let sum = 0
  for (let i = 0; i < a.length; i++) if (a[i] && b[i] && a[i] !== b[i]) sum++
  return sum
}

// The stickers of a side in each roll it may have, scattered, so that a wrong
// way shows after a few.
type Test = { at: Uint16Array; want: Uint8Array }[]
function tests({ face, fixed }: { face: number; fixed: boolean }, cells: string[]): Test {
  const count = cells.length, seen = new Set<string>()
  const order = Array.from({ length: count }, (_, i) => i * 11 % count).filter(i => i !== count >> 1)
  return (fixed ? [cells] : grids(cells)).flatMap(g => {
    if (seen.has(g.join())) return []
    seen.add(g.join())
    const known = order.filter(i => g[i])
    return { at: Uint16Array.from(known, i => face * count + i), want: Uint8Array.from(known, i => g[i].charCodeAt(0)) }
  })
}

function errors(cube: Uint8Array, map: Uint16Array, test: Test, limit: number) {
  let best = limit
  for (const { at, want } of test) {
    let wrong = 0
    for (let j = 0; j < at.length; j++) if (cube[map[at[j]]] !== want[j] && ++wrong >= best) break
    best = wrong
    if (!best) break
  }
  return best
}

export type Candidate = { moves: string[]; state: string }
// `show`: the center color of the side that settles most. `beside`: only
// together with this one. `unknown`: none of the usual ways.
export type Recovery = { own?: Candidate; show?: string; beside?: string; unknown?: boolean }

type Found = { base: number; family: number; before: number; after: number; errors: number }

// Feed it every picture. One instance per lesson screen.
export class OwnTurns {
  private n: Big
  private count: number
  private looks = new Map<number, Look>()
  private loose: { at: number; cells: string[]; fixed: boolean; face: number }[] = []
  private broken = -Infinity // a turn may have been made just before this
  private lastSeen = -Infinity
  private now: { at: number; views: { face: number; cells: string[]; fixed: boolean }[]; odd: boolean } | undefined
  private settled = -Infinity // when the sides last told us something new
  private first?: number // the side the pool was found with
  private pool?: Found[]
  private scan?: Generator<void, Found[]>
  private stale = true
  private choices: (Candidate & { rank: number; errors: number })[] = []
  private asked?: string
  private lostSince?: number
  private middles: string

  // `states`: the cube before the turns. More than one if we aren't sure.
  constructor(private states: string[]) {
    this.count = states[0].length / 6
    this.n = Math.sqrt(this.count) as Big
    this.middles = [...faces].map(f => centerOf(states[0], f)).join('')
    this.states = states.map(s => steady(s, states[0]))
  }

  reset() {
    this.looks.clear()
    this.loose = []
    this.now = undefined
    this.forget()
  }

  private forget() {
    this.first = this.pool = this.scan = undefined
    this.stale = true
  }

  // How many sides we go by.
  get sides() { return this.looks.size }

  // `views`: each side as read. `aligned`: those with a neighbor in the same
  // picture, which tells how each is rolled.
  observe(at: number, views: string[][], aligned: string[][] = [], slow = false) {
    this.now = undefined
    for (const [face, look] of this.looks) if (at - look.last > oldest) this.drop(face)
    if (at < this.lastSeen || at - this.lastSeen > gap) this.reset()
    if (!views.length) return
    if (at - this.lastSeen > quick) this.broken = at
    this.lastSeen = at
    this.loose = this.loose.filter(p => at - p.at <= (slow ? 1200 : pairAge))
    const now = { at, odd: false, views: views.flatMap(cells => {
      const middle = cells[this.count >> 1], face = this.middles.indexOf(middle)
      if (!middle || face < 0) return []
      const roll = aligned.find(g => g[this.count >> 1] === middle)
      return { face, cells: roll ?? cells, fixed: !!roll }
    }) }
    // The same middle twice: one of them is read wrong.
    now.views = now.views.filter(v => now.views.every(w => w === v || w.face !== v.face))
    for (const view of now.views) {
      const look = this.looks.get(view.face)
      if (look) {
        const known = look.cells.filter(Boolean).length, fixed = look.fixed
        const same = look.see(at, view.cells, view.fixed)
        if (same === true) {
          if (look.fixed !== fixed || look.cells.filter(Boolean).length > known) this.stale = true
        } else now.odd = true
        // Something turned. All we saw before was another cube.
        if (Array.isArray(same)) {
          this.reset()
          this.broken = at
          this.add(new Look(view.face, at, ...same, false))
        }
        continue
      }
      for (const p of this.loose) {
        if (p.face !== view.face || at - p.at < 60) continue
        const both = p.fixed && view.fixed
        const wrong = (both ? [p.cells] : grids(p.cells)).map(g => clashes(view.cells, g))
        const least = Math.min(...wrong)
        if (least > this.count * .16 || view.cells.filter(Boolean).length - least < .75 * this.count) continue
        this.add(new Look(view.face, at, view.cells, p.cells, view.fixed))
        break
      }
      this.loose.push({ at, ...view })
    }
    this.now = now
  }

  private add(look: Look) {
    this.looks.set(look.face, look)
    this.stale = true
    this.settled = look.since
  }

  private drop(face: number) {
    this.looks.delete(face)
    if (face === this.first) this.forget()
    this.stale = true
  }

  // All ways that fit one side, a few at a time.
  private *search(test: Test): Generator<void, Found[]> {
    const families = yield* catalog(this.n)
    const found: Found[] = [], limit = margin + 2
    let work = 0
    for (const [base, state] of this.states.entries()) for (const [family, { before, after }] of families.entries()) {
      for (let b = 0; b < before.length; b++) {
        const cube = Uint8Array.from(before[b].map, i => state.charCodeAt(i))
        for (let a = 0; a < after.length; a++) {
          if (++work % 256 === 0) yield
          const wrong = errors(cube, after[a].map, test, limit)
          if (wrong < limit) found.push({ base, family, before: b, after: a, errors: 0 })
        }
      }
    }
    return found
  }

  // Bad stickers that stay bad in every picture. Two sides must be perfect, or
  // three inner layers out of place could pass for them.
  private budget(sides: number) { return Math.max(0, sides - 2) }

  // Which ways fit all sides, the best first and each cube once.
  private *match(): Generator<void, void> {
    const looks = [...this.looks.values()]
    if (!this.pool) {
      this.first ??= looks[0].face
      const look = this.looks.get(this.first)!
      this.pool = yield* this.search(tests(look, look.cells))
    }
    const all = looks.map(l => tests(l, l.cells))
    const families = catalogs.get(this.n)!
    const limit = this.budget(looks.length) + margin + 1
    let work = 0, best = Infinity
    let from = '', cube = new Uint8Array(0)
    for (const f of this.pool) {
      if (++work % 256 === 0) yield
      const key = f.base + ' ' + f.family + ' ' + f.before
      if (key !== from) {
        from = key
        cube = Uint8Array.from(families[f.family].before[f.before].map, i => this.states[f.base].charCodeAt(i))
      }
      f.errors = 0
      for (const test of all) {
        f.errors += errors(cube, families[f.family].after[f.after].map, test, limit - f.errors)
        if (f.errors >= limit) break
      }
      best = Math.min(best, f.errors)
    }
    const close = this.pool.filter(f => f.errors < limit && f.errors < best + (best ? margin : sure))
    const way = (f: Found) => [families[f.family].before[f.before], families[f.family].after[f.after]]
    const rank = (f: Found) => way(f).reduce((sum, w) => sum + w.rank, 0)
    close.sort((a, b) => a.errors - b.errors || rank(a) - rank(b))
    const seen = new Set<string>()
    this.choices = []
    for (const f of close) {
      const [a, b] = way(f)
      const state = this.states[f.base]
      let cells = ''
      for (const i of b.map) cells += state[a.map[i]]
      if (++work % 64 === 0) yield
      if (seen.has(cells)) continue
      seen.add(cells)
      this.choices.push({ moves: [...a.moves, ...b.moves], state: cells, rank: rank(f), errors: f.errors })
      if (this.choices.length === 60) break
    }
  }

  get busy() { return !!this.scan }

  // `time`: how long we may think, in ms. Without any, only what we know already.
  ask(time = 0): Recovery | undefined {
    if (!this.looks.size) return
    if (this.stale && !this.scan) {
      this.stale = false
      this.scan = this.match() as Generator<void, never>
    }
    const until = performance.now() + time
    while (time && this.scan) {
      if (this.scan.next().done) {
        this.scan = undefined
        if (this.stale) {
          this.stale = false
          this.scan = this.match() as Generator<void, never>
        }
      } else if (performance.now() >= until) break
    }
    if (this.scan) return
    return this.answer()
  }

  // A side in view for this long that fits none of these cubes.
  odd(states: string[], at: number, time: number) {
    return [...this.looks.values()].some(l => at - l.last < 500 && at - l.since >= time && states.every(s => this.off(l, s)))
  }

  // Stickers against each of these cubes, on sides seen well. A turn may still
  // be going on, so not at once.
  doubts(states: string[], at: number) {
    const looks = [...this.looks.values()].filter(l => at - l.since >= 400)
    return states.every(s => looks.reduce((sum, l) => sum + this.against(l, s), 0) >= 2)
  }

  private against(l: Look, state: string) {
    return Math.min(...(l.fixed ? [l.cells] : grids(l.cells)).map(g => clashes(g, this.side(state, l.face))))
  }

  private off(l: Look, state: string) { return this.against(l, state) > 1 }

  // The sides seen lately don't belong to this cube.
  contradicts(state: string) {
    return [...this.looks.values()].some(l => l.last >= this.broken && this.off(l, state))
  }

  private answer(): Recovery | undefined {
    const looks = [...this.looks.values()], at = this.lastSeen
    const current = looks.filter(l => l.last >= this.broken)
    const [best, next] = this.choices
    if (!best || best.errors > this.budget(looks.length)) {
      this.lostSince ??= at
      // Maybe a layer turned out of sight. Then what we saw last counts.
      const old = looks.length > 1 && looks.find(l => l.last < this.broken)
      if (old) this.drop(old.face)
      // One bad sticker: another side can still settle it.
      else if (best && best.errors <= this.budget(looks.length + 1)) return { show: this.question() ?? this.beside(looks.at(-1)!.face, true) }
      else if (at - this.lostSince > 2500 && looks.length > 1) {
        this.reset()
        return { unknown: true }
      }
      return
    }
    this.lostSince = undefined
    if (looks.length < 2 || next) {
      const show = this.question()
      return show ? { show } : undefined
    }
    // Two sides at once, or right after each other, are one resting cube. After
    // a pause, a layer may have turned that the last side doesn't show.
    if (current.length < 2) {
      const beside = current[0]?.face ?? looks.at(-1)!.face
      return { show: this.beside(beside), beside: this.middles[beside] }
    }
    // Look once more, now that we know what to expect.
    const fits = this.now && this.now.at - this.settled >= 60 && !this.now.odd && this.now.views.length && this.now.views.every(v =>
      Math.min(...(v.fixed ? [v.cells] : grids(v.cells)).map(g => clashes(g, this.side(best.state, v.face)))) <= 1 + this.count * .04)
    if (fits) return { own: { moves: best.moves, state: best.state } }
  }

  // A neighbor that is easy to show: one we have seen before, or a new one.
  private beside(face: number, fresh = false) {
    const near = [...'FRLBDU'].map(f => faces.indexOf(f)).filter(f => f % 3 !== face % 3)
    return this.middles[near.find(f => fresh ? !this.looks.has(f) : f && this.looks.has(f)) ?? near[0]]
  }

  private side(state: string, face: number) {
    return [...state.slice(face * this.count, (face + 1) * this.count)]
  }

  // Which side tells most of the ways apart. The top comes last: the hands hold
  // the cube upright.
  private question() {
    const weight = this.choices.map(c => 1 / c.rank ** 2 || 2)
    const value = (face: number) => {
      const looks = this.choices.map(c => grids(this.side(c.state, face)).map(g => g.join('')).sort()[0])
      let sum = 0
      for (let i = 0; i < looks.length; i++) for (let j = 0; j < i; j++) if (looks[i] !== looks[j]) sum += weight[i] * weight[j]
      return sum
    }
    const values = [...'FRLBDU'].flatMap(f => {
      const face = faces.indexOf(f)
      return this.looks.has(face) ? [] : { f, show: this.middles[face], value: value(face) * (f === 'B' ? .8 : f === 'D' ? .5 : 1) }
    }).filter(v => v.value > 0)
    const easy = values.filter(v => v.f !== 'U')
    const list = easy.length ? easy : values
    // Don't change the question while they turn the cube.
    const kept = list.find(v => v.show === this.asked)
    return this.asked = (kept ?? list.sort((a, b) => b.value - a.value)[0])?.show
  }
}

