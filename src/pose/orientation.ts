import type { Quaternion } from 'three'
import { faces, type Engine, type RGB } from '../engine'
import { defaultPalette, hue } from '../palette'
import { project, rows, sides, type Frame, type Pose } from './geometry'
import { turns } from './outline'

// The trackers follow the cube's shape. Which of its 24 orientations that is,
// only the stickers tell. Index them in the tracker's local coordinates:
// right-multiplying by a symmetry changes the labels, but not the outline.
function layout(frame: { n: number; outer?: number }) {
  const { n } = frame,
    real = rows(frame)
  return sides.flatMap((side) =>
    Array.from({ length: n * n }, (_, i) => {
      const u = (2 * (i % n) + 1) / n - 1,
        v = (2 * Math.floor(i / n) + 1) / n - 1
      const p = side.at(u, v)
      const indices = turns.map((turn) => {
        const back = turn.clone().invert()
        const out = side.out.clone().applyQuaternion(back),
          at = p.clone().applyQuaternion(back)
        const s = sides.find((s) => s.out.dot(out) > 0.99)!
        const row = Math.round(((1 - at.dot(s.up)) * n - 1) / 2)
        const column = Math.round(((1 + at.dot(s.right)) * n - 1) / 2)
        return (s.face * n + row) * n + column
      })
      return { side, p: real[side.face].at(u, v), indices, center: i === (n * n) >> 1 }
    }),
  )
}
type Tile = ReturnType<typeof layout>[number]
type Color = number[]

function chroma([r, g, b]: Color): Color {
  const scale = Math.max(1, r, g, b)
  return [r / scale, g / scale, b / scale]
}
const apart = (a: Color, b: Color) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

// A center by its hue: URFDLB, or -1 when in doubt. A logo on the white center
// blends into a pale orange or red from afar.
function centerColor(c: Color) {
  const { h, s } = hue(c as RGB)
  if (s < 0.31) return 0
  if (s < 0.5) return -1
  if (h > 326 || h < 3) return s < 0.68 ? -1 : 1
  if (h < 32) return s < 0.68 ? -1 : 4
  return h < 78 ? 3 : h < 179 ? 2 : h < 265 ? 5 : -1
}

// The stickers we can read, with how well each of the six colors fits.
function read({ image, camera, n, palette = defaultPalette }: Frame, pose: Pose, tiles: Tile[]) {
  const { width, height, data } = image
  const refs = palette.map(chroma)
  const facing = sides.map((s) => (-s.out.clone().applyQuaternion(pose.q).dot(pose.t) - 1) / -pose.t.z)
  return tiles.flatMap(({ side, p, indices, center }) => {
    const w = facing[side.face]
    if (w < 0.14) return []
    const samples: Color[] = []
    for (const [du, dv] of [
      [0, 0],
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ]) {
      const point = p
        .clone()
        .addScaledVector(side.right, (0.39 * du) / n)
        .addScaledVector(side.up, (0.39 * dv) / n)
      const [x, y] = project(pose, point, camera).map(Math.round)
      if (x < 0 || x >= width || y < 0 || y >= height) continue
      const j = 4 * (y * width + x)
      if (Math.max(data[j], data[j + 1], data[j + 2]) > 42) samples.push([data[j], data[j + 1], data[j + 2]])
    }
    if (samples.length < 3) return []
    const c = chroma([0, 1, 2].map((k) => samples.map((v) => v[k]).sort((a, b) => a - b)[samples.length >> 1]))
    const stable = samples.filter((v) => apart(chroma(v), c) < 0.21).length
    if (stable < 3) return []
    return {
      face: side.face,
      indices,
      c,
      center: center ? centerColor(c) : undefined,
      fits: refs.map((ref) => Math.exp(-5 * apart(c, ref) ** 2)),
      w: (Math.sqrt(w) * stable) / 5,
    }
  })
}
type Sticker = ReturnType<typeof read>[number]
type Score = { k: number; score: number; center: number; behind: number }

const identity = turns.findIndex((q) => Math.abs(q.w) > 0.99)
// The lesson may not have seen the learner's last turns yet.
const single = [...faces].flatMap((f) => [f, f + "'", f + '2'])
const double = single.flatMap((a) => single.filter((b) => b[0] !== a[0]).map((b) => a + ' ' + b))
// On a big cube they are often wide ones. More than half of the layers is like
// turning the others and the whole cube.
const wideTurns = (n: number) => ['', 'w', ...(n > 6 ? ['3'] : [])].flatMap((k) => single.map((m) => (k === '3' ? '3' : '') + m[0] + (k ? 'w' : '') + m.slice(1)))
const wait = 900
const penalties = [0, 0.04, 0.09]

export class Orientation {
  private tiles: Tile[] = []
  private outer?: number
  private state?: string
  private patterns: { state: string; colors: number[]; behind: number }[] = []
  private choice = identity
  private pending = -1
  private count = 0
  private settled?: number // when the choice last fit
  private doubtful?: number // since when nothing fits
  private previous?: Quaternion
  private candidate = -1
  private seen = new Set<number>()
  private since = 0

  constructor(private engine: Engine) {}

  // The turned pose, and whether to dim it. `astray` means that the tracker
  // itself must have it wrong, and should start over.
  update(frame: Frame, pose: Pose, state?: string) {
    const { at, n } = frame
    if (!this.tiles.length || this.outer !== frame.outer) this.tiles = layout(frame)
    this.outer = frame.outer
    if (state !== this.state) {
      // A turn doesn't change how the cube is held, but another cube may.
      const related = this.patterns.some((p) => p.state === state)
      this.learn(n, state)
      if (!related) this.unsettle()
      else if (this.settled !== undefined) this.settled = at
    }
    if (this.previous && this.previous.angleTo(pose.q) > 0.85) {
      this.unsettle()
      this.choice = identity
    }
    this.previous = pose.q.clone()

    const stickers = read(frame, pose, this.tiles)
    const weight = stickers.reduce((sum, s) => sum + s.w, 0)
    const scores = (state ? this.compare(stickers, weight) : this.centers(stickers, n)).sort(
      (a, b) => b.score - a.score,
    )
    const [best, second] = scores
    const margin = best.score - second.score
    // One side fits almost any cube that may be two turns away.
    const perFace = sides.map(({ face }) => stickers.filter((s) => s.face === face).length)
    const broad = perFace.filter((count) => count >= n).length > 1
    const exact = this.settled === undefined && !best.behind && best.center > 0 && best.score > 0.9 && margin > 0.03
    const clear = state
      ? weight >= 4 && (exact || (broad && best.score > 0.59 && margin > 0.065))
      : this.agree(best.k, stickers, n, at)
    if (clear) {
      if (this.pending !== best.k) {
        this.pending = best.k
        this.count = 0
      }
      this.count++
      // A cube we don't know may resemble ours after two turns for a moment.
      const needed = broad || !state ? [3, 3, 7][best.behind] : 6
      const striking = !!state && broad && !best.behind && margin > 0.18 && best.score > 0.72
      if (
        (best.k === this.choice && this.settled !== undefined) ||
        this.count >= needed ||
        (this.settled === undefined && striking)
      ) {
        this.choice = best.k
        this.settled = at
      }
    } else this.count = 0

    const unlike = !!state && weight >= 4 && best.score < 0.5
    if (!unlike || this.settled !== undefined) this.doubtful = undefined
    else this.doubtful ??= at
    // Once settled, few readable stickers (a finger, one side straight on) are
    // no reason for doubt. Another orientation fitting better is.
    const doubt = best.k !== this.choice || unlike
    const dim = this.settled === undefined || (clear && best.k !== this.choice) || (doubt && at - this.settled > 300)
    const astray = this.doubtful !== undefined && at - this.doubtful > 350
    if (astray) this.unsettle()
    return { q: pose.q.clone().multiply(turns[this.choice]), choice: this.choice, dim, astray }
  }

  private unsettle() {
    this.count = 0
    this.seen.clear()
    this.settled = this.doubtful = undefined
  }

  private learn(n: number, state?: string) {
    this.state = state
    this.patterns = []
    if (!state) return
    const turn = (moves: string) => (n === 3 ? this.engine.apply(state, moves) : this.engine.bigApply(state, moves))
    const add = (state: string, behind: number) =>
      this.patterns.push({ state, colors: [...state].map((c) => faces.indexOf(c)), behind })
    add(state, 0)
    for (const moves of n === 3 ? single : wideTurns(n)) add(turn(moves) ?? state, 1)
    if (n === 3) for (const moves of double) add(turn(moves) ?? state, 2)
  }

  // Without a known state, a badly placed grid may still show two neighboring
  // centers. Wait for a third one, or for a while. Nothing may contradict it.
  private agree(k: number, stickers: Sticker[], n: number, at: number) {
    const centers = stickers.filter((s) => s.center !== undefined && s.center >= 0)
    const right = centers.filter((s) => s.center === Math.floor(s.indices[k] / (n * n)))
    if (k !== this.candidate || right.length < centers.length) this.seen.clear()
    this.candidate = k
    if (!this.seen.size) {
      if (right.length < 2) return false
      this.since = at
    }
    for (const s of right) this.seen.add(s.center!)
    return right.length > 0 && (this.seen.size > 2 || at - this.since > wait)
  }

  // Without a known state, only the centers tell.
  private centers(stickers: Sticker[], n: number): Score[] {
    const centers = stickers.filter((s) => s.center !== undefined)
    return turns.map((_, k) => {
      const center = centers.filter((s) => s.center === Math.floor(s.indices[k] / (n * n))).length
      // One center fits four ways. Then stay with what we had.
      return { k, score: center + (k === this.candidate ? 0.5 : 0), center, behind: 0 }
    })
  }

  private compare(stickers: Sticker[], weight: number): Score[] {
    // Compare the grouping into colors as well as absolute pigment. A shared
    // white-balance shift preserves most of these within-frame relationships.
    const pairs = stickers.flatMap((a, i) =>
      stickers.slice(0, i).map((b) => ({ a, b, w: a.w * b.w * (2 * Math.exp(-15 * apart(a.c, b.c) ** 2) - 1) })),
    )
    return turns.map((_, k) => {
      const perFace = this.patterns[0].colors.length / 6
      const center = stickers.filter((s) => s.center === Math.floor(s.indices[k] / perFace)).length
      let score = 0,
        behind = 0
      for (const pattern of this.patterns) {
        const { colors } = pattern
        let color = 0
        for (const s of stickers) color += s.w * s.fits[colors[s.indices[k]]]
        color = color / weight - penalties[pattern.behind]
        if (color + 0.22 < Math.max(0.44, score)) continue
        let same = 0
        for (const { a, b, w } of pairs) if (colors[a.indices[k]] === colors[b.indices[k]]) same += w
        const value = color + 0.22 * Math.max(-1, Math.min(1, (12 * same) / weight ** 2))
        if (value > score) {
          score = value
          behind = pattern.behind
        }
      }
      return { k, score: score + 0.035 * center, center, behind }
    })
  }
}
