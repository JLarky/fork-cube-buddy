import { faces, type Detection, type RGB } from '../engine'
import { holds } from '../learn/box-turns'
import { tiltedGrids } from '../junctions'
import type { Look } from '../locate'
import { daylight, difference } from '../palette'
import { brightness, facing, gaps, guesses, settle, tiles, type Tile } from './box'
import { distance, project, rows, sides, type Frame, type Pixel, type Pose } from './geometry'

// All six sides are read, but a few cubes still fit them. Which one is in the
// picture? Place the whole cube from the one side the scanner found, and
// compare its other sides with each of these cubes. The second side needs no
// grid of its own: the gaps between tiles of one color can be invisible.
export type Rivals = { cubes: string[]; palette: RGB[] }
export type PairFit = {
  fits: string[]
  out: string[] // the cubes that this picture rules out
  faces: string // the sides seen, by their centers
  outline: Pixel[][]
  tiles: { x: number; y: number; rgb: RGB }[]
}
type Read = Tile & { code: number; costs: number[] }
type Placed = { score: number; cube: number; hold: number; pose: Pose; read: Read[]; frame: Pick<Required<Frame>, 'n' | 'outer' | 'camera'> }

// Focal lengths in picture widths, and how much the outer rows differ from what
// is usual. The common ones first.
const lenses = [[1.05, 0], [1.3, 0], [0.85, 0], [1.65, 0], [0.7, 0], [0.85, -0.2], [0.7, -0.2]]

const flattest = .2 // a side seen flatter than this isn't read

export class PairFitter {
  private lens = 0
  private last?: { pose: Pose; at: number; lens: number }

  constructor(readonly n: number) {}

  read(image: ImageData, full: Detection[], { area }: Look, { cubes, palette }: Rivals, at: number): PairFit | undefined {
    const { n } = this, w = image.width, count = n * n, { x, y, side } = area ?? { x: .5, y: .5, side: 1 }
    const left = (x - side / 2) * w, top = (y - side / 2) * w
    const frames = lenses.map(([focal, rim]) =>
      ({ n, outer: (n > 6 ? 1.5 : 1.2) + rim, camera: { cx: (w / 2 - left) / side, cy: (w / 2 - top) / side, focal: focal * w / side } }))
    const near = area ? full.map(d => ({ ...d, points: d.points.map(([u, v]) => [(u - left) / side, (v - top) / side] as Pixel) })) : full
    const light = brightness(image), all = cubes.map(holds)
    const most = cubes.map(() => -Infinity) // each cube at the place that suits it best
    let best: Placed | undefined

    const judge = (pose: Pose, lens: number, d?: Detection) => {
      const frame = frames[lens], box = settle(image, light, frame, pose)
      if (!box) return
      // White in front of a white wall shows no edge, but a wall has no gaps.
      const front = sides.filter(s => facing(box, s.face) >= flattest), open = front.filter(s => !bordered(image, frame, box, s.face))
      if (open.length === front.length || open.some(s => gaps(light, w, frame, box, s.face) < .5)) return
      // It must still lie on the side it came from.
      if (d) {
        const { at } = rows(frame)[2], middle = n * n >> 1, size = distance(d.points[middle], d.points[middle + 1])
        if (distance(project(box, at(0, 0), frame.camera), d.points[middle]) > .4 * size) return
      }
      const read = readings(tiles(image, frame, box, flattest), n, palette)
      for (const [cube, drawn] of all.entries()) for (let hold = 0; hold < 24; hold++) {
        const from = hold * 6 * count
        let score = 0
        for (const t of read) if (t.code >= 0) score += drawn[from + t.i] === t.code ? 1 : -2
        if (score > most[cube]) most[cube] = score
        if (!best || score > best.score) best = { score, cube, hold, pose: box, read, frame }
      }
    }
    const good = () => !!best && best.score > .93 * best.read.length
    // A cube held still is where it was. Then the lens that worked last time,
    // and the next ones: the next picture goes on with those
    // there is no time for in this one.
    const { last } = this, recent = last && at - last.at < 400
    if (recent) judge(last.pose, last.lens)
    const order = [0, 1, 2, 3].map(i => (this.lens + i) % lenses.length)
    for (const lens of order) {
      if (good()) break
      for (const d of near) if (d.points.length === count) for (const pose of guesses(d, frames[lens])) judge(pose, lens, d)
    }
    // The scanner may take four rows of a side and one of its neighbor.
    if (!best) for (const d of near)
      if (!good() && d.points.length === count)
        for (const [right, down] of [[0, 1], [0, -1], [1, 0], [-1, 0]])
          for (const pose of guesses(d, frames[order[0]], right, down)) judge(pose, order[0])
    if (!near.length && !good()) {
      let tried = 0
      for (const d of tiltedGrids(image, n)) {
        for (const lens of order.slice(0, 2)) for (const pose of guesses(d, frames[lens])) if (!good()) judge(pose, lens, d)
        if (good() || ++tried === 3) break
      }
    }
    if (!best || !sure(best, all[best.cube], n)) {
      this.lens = (order[3] + 1) % lenses.length
      return
    }
    this.lens = frames.indexOf(best.frame)
    this.last = { pose: best.pose, at, lens: this.lens }

    const { frame, pose, read, cube, hold, score } = best, drawn = all[cube], whole = ([u, v]: Pixel): Pixel => [left + u * side, top + v * side]
    const out = cubes.map((_, i) => i !== cube && most[i] <= score - 2 && ruledOut(read, drawn, hold, all[i], 6 * count))
    return {
      fits: cubes.filter((_, i) => !out[i]),
      out: cubes.filter((_, i) => out[i]),
      faces: seen(read, count).map(f => faces[drawn[hold * 6 * count + f * count + (count >> 1)]]).join(''),
      outline: sides.filter(s => facing(pose, s.face) >= flattest).map(s =>
        [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => whole(project(pose, s.at(u, v), frame.camera)))),
      tiles: read.filter(t => t.code >= 0 && drawn[hold * 6 * count + t.i] === t.code).map(({ x, y, rgb }) => {
        const [u, v] = whole([x, y])
        return { x: u, y: v, rgb }
      }),
    }
  }
}

// A wall or a hand can pass for a side of one color, but it doesn't end where
// the side should. Compare just inside with just outside, all the way round.
function bordered({ data, width: w }: ImageData, frame: Placed['frame'], pose: Pose, face: number) {
  const { n } = frame, side = rows(frame)[face], edges = [0, 0, 0, 0]
  const at = (u: number, v: number) => {
    const [x, y] = project(pose, side.at(u, v), frame.camera).map(Math.round)
    return x < 0 || y < 0 || x >= w || y >= w ? undefined : 4 * (y * w + x)
  }
  for (let e = 0; e < 4; e++) for (let i = 0; i < n; i++) {
    const along = (2 * i + 1) / n - 1, sign = e % 2 ? 1 : -1
    const [a, b] = [-.8, .9].map(d => e < 2 ? at(sign * (1 + d / n), along) : at(along, sign * (1 + d / n)))
    if (a !== undefined && b !== undefined && Math.abs(data[a] - data[b]) + Math.abs(data[a + 1] - data[b + 1]) + Math.abs(data[a + 2] - data[b + 2]) > 45) edges[e]++
  }
  return Math.min(...edges) >= .4 * n && edges.reduce((a, b) => a + b) >= 2.8 * n
}

// The box's sides in this picture, the broadest first.
const seen = (read: Read[], count: number) =>
  [...new Map(read.map(t => [Math.floor(t.i / count), t.facing]))].sort((a, b) => b[1] - a[1]).map(([f]) => f)

function readings(found: Tile[], n: number, palette: RGB[]): Read[] {
  // White plastic is never much darker than the other colors: that's a shadow.
  const bright = (t: Tile) => Math.max(...t.rgb), usual = found.map(bright).sort((a, b) => a - b)[found.length * .75 | 0]
  return Array.from({ length: 6 }, (_, f) => found.filter(t => Math.floor(t.i / (n * n)) === f)).flatMap(side => {
    const colors = daylight(side.map(t => t.rgb))
    return side.map((t, k) => {
      const costs = palette.map(p => difference(colors[k], p)), [a, b] = [...costs].sort((x, y) => x - y)
      const clear = t.stable > .6 && bright(t) >= 42 && a < 26 && b - a > 6, code = costs.indexOf(a)
      return { ...t, costs, code: clear && (code || bright(t) > .55 * usual) ? code : -1 }
    })
  })
}

// Two sides at least, and hardly a tile against it.
function sure({ read, hold }: Placed, drawn: Uint8Array, n: number) {
  const count = n * n
  const good = seen(read, count).filter(f => {
    const side = read.filter(t => Math.floor(t.i / count) === f && t.code >= 0)
    const right = side.filter(t => drawn[hold * 6 * count + t.i] === t.code).length
    return right >= .5 * count && right >= .9 * side.length
  })
  return good.length > 1
}

// However it is held, this cube differs from the best one in tiles that can be
// seen, and nearly all of those speak for the best one. Tiles that are the same
// on both say nothing, covered ones count as missing.
function ruledOut(read: Read[], best: Uint8Array, hold: number, other: Uint8Array, size: number) {
  for (let h = 0; h < 24; h++) {
    let differ = 0, pro = 0, contra = 0
    for (const { i, costs, stable } of read) {
      const a = best[hold * size + i], b = other[h * size + i]
      if (a === b) continue
      differ++
      if (stable < .6 || Math.min(costs[a], costs[b]) > 28) continue
      if (costs[b] - costs[a] > 8) pro++
      else if (costs[a] - costs[b] > 8) contra++
    }
    if (!differ || pro - 5 * contra < (differ < 4 ? differ : .5 * differ)) return false
  }
  return true
}
