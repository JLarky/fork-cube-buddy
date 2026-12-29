import { junctionFace, tiltedFace } from './junctions'
import { outerRow } from './big-moves'
import type { Detection, Engine } from './engine'
import type { Rivals } from './pose/pair-fit'

// A square of the picture: its middle and side, as shares of the whole.
export type Area = { x: number; y: number; side: number }

// Where in a small picture is the cube? Too coarse to read its tiles, but
// nothing else changes from one bright color to another so often.
const block = 12
// red, orange, yellow, green, blue, white; -1 for anything duller
function paint(r: number, g: number, b: number) {
  const hi = Math.max(r, g, b),
    lo = Math.min(r, g, b)
  if (hi < 60) return -1
  if (lo > 0.74 * hi) return hi > 130 ? 5 : -1
  if (lo > 0.5 * hi) return -1
  const c = hi - lo
  if (hi === r) return g < b ? (b - g < 0.4 * c ? 0 : -1) : g - b < 0.27 * c ? 0 : g - b < 0.66 * c ? 1 : 2
  return hi === g ? (r - b > 0.45 * c ? 2 : 3) : g > 0.9 * hi ? -1 : 4
}

function locate({ data, width: n }: { data: Uint8ClampedArray | Uint8Array; width: number }, stripes = false) {
  const kinds = new Int8Array(n * n)
  for (let i = 0; i < n * n; i++) kinds[i] = paint(data[4 * i], data[4 * i + 1], data[4 * i + 2])
  const cells = Math.floor(n / block)
  // Per block: changes of color across and down, and the colors there are.
  const across = new Float32Array(cells * cells),
    down = new Float32Array(cells * cells),
    colors = new Uint8Array(cells * cells)
  const gap = 8
  for (let y = 0; y < cells * block; y += 2)
    for (let x = 0; x < cells * block; x += 2) {
      const i = y * n + x,
        a = kinds[i],
        cell = Math.floor(y / block) * cells + Math.floor(x / block)
      if (a < 0) continue
      colors[cell] |= 1 << a
      const change = (b: number) => b >= 0 && a !== b && !(a < 2 && b < 2)
      if (x + gap < n && change(kinds[i + gap])) across[cell]++
      if (y + gap < n && change(kinds[i + gap * n])) down[cell]++
    }
  // A cube has many colors close together, and they change both ways:
  // stripes and shelves don't. Asked for a pair, the cube itself may be striped.
  const busy = new Float32Array(cells * cells).fill(-1)
  for (let y = 0; y < cells; y++)
    for (let x = 0; x < cells; x++) {
      let h = 0,
        v = 0,
        seen = 0
      for (let j = Math.max(0, y - 1); j <= Math.min(cells - 1, y + 1); j++)
        for (let i = Math.max(0, x - 1); i <= Math.min(cells - 1, x + 1); i++) {
          const k = j * cells + i
          h += across[k]
          v += down[k]
          seen |= colors[k]
        }
      let count = 0
      for (; seen; seen &= seen - 1) count++
      if (count >= (stripes ? 3 : 4)) busy[y * cells + x] = Math.min(3, (stripes ? (h + v) / 2 : Math.min(h, v)) / 12) - 1
    }
  // The rectangle with the largest sum.
  let best = 0,
    found: [number, number, number, number] | undefined
  for (let top = 0; top < cells; top++) {
    const sums = new Float32Array(cells)
    for (let bottom = top; bottom < cells; bottom++) {
      let run = 0,
        from = 0
      for (let x = 0; x < cells; x++) {
        sums[x] += busy[bottom * cells + x]
        if (run <= 0) {
          run = 0
          from = x
        }
        run += sums[x]
        if (run > best) {
          best = run
          found = [from, top, x + 1, bottom + 1]
        }
      }
    }
  }
  if (!found || best < 8) return
  const [x0, y0, x1, y1] = found.map((v) => (v * block) / n)
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, side: Math.max(x1 - x0, y1 - y0) } as Area
}

// A small part of the camera picture, enlarged, has soft seams.
function sharpen(image: ImageData, reach: number) {
  const { data, width: n } = image
  const out = new Uint8ClampedArray(data)
  const a = 4 * reach,
    b = 4 * n * reach
  for (let y = reach; y < n - reach; y++)
    for (let x = reach; x < n - reach; x++)
      for (let i = (y * n + x) * 4, c = 0; c < 3; c++, i++)
        out[i] = 2 * data[i] - (data[i - a] + data[i + a] + data[i - b] + data[i + b]) / 4
  return new ImageData(out, n, n)
}

// Scan a big cube near and far. The detector reads 480 pixels, and a tile
// needs about 15 of them. A camera has more: so find the cube in the whole
// picture, then read that part of it as sharp as the camera sees it.
export type Look = { area?: Area; sharp?: boolean; pair?: boolean; rivals?: Rivals }
export type Seen = { full: Detection[]; area?: Area; tile: number }
const whole: Area = { x: 0.5, y: 0.5, side: 1 }
const closest = 320 // enlarging fewer camera pixels shows nothing new
const smallest = 16 // camera pixels per tile: near that, seams get lost

export class Zoom {
  look: Look = {}
  // The cube's tiles in camera pixels, 0 without a cube.
  private pixels = 0
  private lastSeen = -Infinity
  constructor(
    private n: number,
    private now = () => performance.now(),
    private live = false,
  ) {}

  // What to look at next, for a camera picture with sides of `size` pixels.
  update({ full, area, tile }: Seen, size: number) {
    const last = this.look
    const at = last.area ?? whole
    // The area around a cube is a little too large.
    const guess = area ? ((area.side - 0.05) * size) / (this.n - 2 + 2 * outerRow(this.n)) : 0
    const pixels = tile ? tile * at.side * size : guess
    if (pixels) {
      // A measured tile counts more than a guess from the cube's size.
      if (tile || !last.area) this.pixels = pixels
      this.lastSeen = this.now()
    }
    // Live already reads a full frame when its tiles span about 15 px.
    // Only retry a small, located cube. A failed retry goes straight back.
    if (this.live && !full.length) {
      this.look = !last.area && area && guess * 480 / size < 15 ? this.frame(area, size) : {}
      return
    }
    if (full.length) {
      // A complete grid of junctions is already readable. Keep its scale
      // for the confirmation instead of zooming in on the next frame.
      if (full[0].junction) return
      const points = full.flatMap((d) => d.points).map((p) => p.map((v) => v / 480))
      const [x, y] = [0, 1].map((k) => points.map((p) => p[k]))
      const box = [x, y].map((v) => [Math.min(...v), Math.max(...v)])
      const side = Math.max(...box.map(([a, b]) => b - a))
      const around = { x: (box[0][0] + box[0][1]) / 2, y: (box[1][0] + box[1][1]) / 2, side: 1.6 * side }
      // Near enough: the whole picture will do.
      this.look = (this.live ? side * 480 / (this.n - 1) >= 15 : side > 0.33) ? {} : { ...this.frame(around, size), sharp: last.sharp }
    } else if (!last.area) this.look = area ? this.frame(area, size) : {}
    else this.look = !last.sharp && last.area.side * size < 420 ? { ...last, sharp: true } : {}
  }
  // While a pair is asked for. A crop around the first side may cut off its
  // neighbor: go back to the whole picture instead of repeating that crop.
  updatePair(seen: Seen, fits: boolean, size: number) {
    if (!this.look.area) this.update(seen, size)
    else if (!fits && seen.full.length < 2) this.look = {}
    else if (seen.full.length) this.update(seen, size)
  }
  // With room for a cube that moves on.
  private frame(area: Area, size: number): Look {
    const side = Math.max(closest / size, 1.6 * area.side)
    if (side > 0.8) return {}
    const inside = (v: number) => Math.min(1 - side / 2, Math.max(side / 2, v))
    return { area: { x: inside(area.x), y: inside(area.y), side } }
  }
  // Is there a cube, and is it too far away?
  get cube(): 'far' | 'near' | undefined {
    if (this.now() - this.lastSeen > 1000 || !this.pixels) return
    return this.pixels < smallest ? 'far' : 'near'
  }
}

export function scanBig(engine: Engine, image: ImageData, n: number, { area, sharp, pair }: Look, junctionUntil = Infinity): Seen {
  const full = engine.detectBig(sharp ? sharpen(image, 2) : image, n)
  if (!full.length && performance.now() < junctionUntil) {
    const face = junctionFace(image, n, junctionUntil)
    if (face) full.push(face)
  }
  if (pair && !full.length) {
    const face = tiltedFace(image, n)
    if (face) full.push(face)
  }
  if (area) {
    const { x, y, side } = area
    for (const d of full)
      d.points = d.points.map(([u, v]) => [(x - side / 2) * 480 + u * side, (y - side / 2) * 480 + v * side])
  }
  const found = area || full.length ? undefined : locate(image, pair)
  // Only a closer look shows small tiles.
  const tile = full.length || found ? 0 : engine.tileSize(image)
  return { full, area: found, tile }
}

// One per camera worker. Let the usual zoom retry first.
// Stay on the fallback while it is working so Live can confirm a reading
// on consecutive frames. A normal detection resets the streak.
export class LiveScan {
  private misses = 0
  read(engine: Engine, image: ImageData, n: number, { area, sharp }: Look, start: number) {
    const seen = scanBig(engine, image, n, { area, sharp }, this.misses >= 2 ? start + 80 : 0)
    this.misses = seen.full.length && !seen.full[0].junction ? 0 : this.misses + 1
    return seen
  }
}
