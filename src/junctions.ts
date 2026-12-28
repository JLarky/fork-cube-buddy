import { outerRow } from './big-moves'
import type { Detection, Engine, RGB } from './engine'
import { LeastSquares } from './least-squares'
import type { Area } from './locate'
import { defaultPalette, difference, hue } from './palette'
import { distance, project, sides, visible } from './pose/geometry'
import { Grid } from './pose/grid'
import { sharedEdge } from './tracker'

// The outer rows of a 7x7 are wider, but not equally on every cube.
const rims = (n: number) => n === 7 ? [outerRow(n), 1.25, 1.7] : [outerRow(n)]
const steepest = 1.3 // perspective across two tilted sides, near a wide lens

type Peak = { x: number; y: number; score: number }
type Cells = Map<number, Peak>
type Project = (u: number, v: number) => [number, number]

// On a solid stickerless face the dark gap between four rounded pieces
// often survives even when the lines separating two pieces disappear.
function holes({ width: w, data }: ImageData, deadline: number) {
  const light = new Uint8Array(w * w)
  for (let i = 0, j = 0; i < light.length; i++, j += 4) light[i] = Math.max(data[j], data[j + 1], data[j + 2])
  const peaks: Peak[] = []
  const ring = [-4, 4, -4 * w, 4 * w, 3 * w + 3, 3 * w - 3, -3 * w + 3, -3 * w - 3]
  for (let y = 5; y < w - 5; y++) {
    if (deadline !== Infinity && y % 32 === 0 && (peaks.length > 4096 || performance.now() >= deadline)) return []
    for (let x = 5, i = y * w + 5; x < w - 5; x++, i++) {
      const v = light[i]
      if (v >= light[i - 1] || v > light[i + 1] || v >= light[i - w] || v > light[i + w]) continue
      let count = 0,
        total = 0
      for (const off of ring) {
        const d = light[i + off] - v
        if (d > 12) count++
        total += Math.min(d, 140)
      }
      if (count >= 6 && total >= 144) peaks.push({ x, y, score: total / 8 })
    }
  }
  peaks.sort((a, b) => b.score - a.score)
  const keep: Peak[] = []
  for (const p of peaks) {
    if (!keep.some((a) => (p.x - a.x) ** 2 + (p.y - a.y) ** 2 < 36)) keep.push(p)
    if (keep.length === 100) break
  }
  return keep
}

// Pick two nearby lattice axes. Map other peaks to integer intersections,
// then score the densest (n-1) square, allowing a few hidden holes.
function grids(peaks: Peak[], n: number, w: number, deadline: number) {
  const m = n - 1,
    need = Math.ceil(m * m * 0.7),
    best: { cells: Cells; score: number; key: string }[] = []
  for (const o of peaks) {
    if (deadline !== Infinity && performance.now() >= deadline) return []
    const near = []
    for (const p of peaks) {
      const x = p.x - o.x,
        y = p.y - o.y,
        d = x * x + y * y
      if (d >= 9 ** 2 && d < (w / n) ** 2) near.push({ x, y, d })
    }
    near.sort((a, b) => a.d - b.d)
    if (near.length > 9) near.length = 9
    for (const a of near)
      for (const b of near) {
        const det = a.x * b.y - a.y * b.x
        if (det < 0.38 * (a.d + b.d) || a.x <= 0 || Math.abs(a.y) > a.x) continue
        const hits = []
        let minU = m,
          maxU = -m,
          minV = m,
          maxV = -m
        for (const p of peaks) {
          const x = p.x - o.x,
            y = p.y - o.y
          const u = (x * b.y - y * b.x) / det,
            v = (y * a.x - x * a.y) / det
          const i = Math.round(u),
            j = Math.round(v),
            err = (u - i) ** 2 + (v - j) ** 2
          if (Math.abs(i) >= m || Math.abs(j) >= m || err > 0.23 ** 2) continue
          hits.push({ p, i, j, err })
          minU = Math.min(minU, i)
          maxU = Math.max(maxU, i)
          minV = Math.min(minV, j)
          maxV = Math.max(maxV, j)
        }
        if (hits.length < need || maxU - minU < m - 1 || maxV - minV < m - 1) continue
        for (let l = minU; l <= maxU - m + 1; l++)
          for (let t = minV; t <= maxV - m + 1; t++) {
            let score = 0,
              edges = 0
            const cells: Cells = new Map()
            for (const hit of hits) {
              const i = hit.i - l,
                j = hit.j - t
              if (i < 0 || j < 0 || i >= m || j >= m) continue
              const k = i + j * m
              if (cells.has(k)) continue
              cells.set(k, hit.p)
              score += 1 - 6 * hit.err + 0.003 * hit.p.score
              edges |= (i === 0 ? 1 : 0) | (i === m - 1 ? 2 : 0) | (j === 0 ? 4 : 0) | (j === m - 1 ? 8 : 0)
            }
            if (cells.size < need || edges !== 15) continue
            const key = [...cells.keys()]
              .sort((a, b) => a - b)
              .map((k) => cells.get(k)!.y * w + cells.get(k)!.x)
              .join()
            if (best.some((h) => h.key === key)) continue
            best.push({ cells, score, key })
          }
      }
  }
  return best.sort((a, b) => b.score - a.score).slice(0, 40)
}

// A side close to the lens and tilted has no single pair of axes: its
// steps shrink on the way. Follow them from hole to hole instead. The
// wider rows at the edge of the cube stop this from crossing to a neighbor.
function* grown(peaks: Peak[], n: number, w: number) {
  const m = n - 1, tried = new Set<Peak>()
  for (const o of peaks) {
    if (tried.has(o)) continue
    const near = peaks
      .map((p) => ({ x: p.x - o.x, y: p.y - o.y, d: Math.hypot(p.x - o.x, p.y - o.y) }))
      .filter((p) => p.d >= 9 && p.d < w / n)
      .sort((a, b) => a.d - b.d)
      .slice(0, 6)
    for (const a of near)
      for (const b of near) {
        if (a.x <= 0 || Math.abs(a.y) > a.x || a.x * b.y - a.y * b.x < 0.5 * a.d * b.d || Math.max(a.d, b.d) > 2 * Math.min(a.d, b.d)) continue
        const at = new Map([['0,0', { i: 0, j: 0, p: o, a, b }]])
        const used = new Set([o])
        for (const { i, j, p, a, b } of at.values())
          for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const key = `${i + di},${j + dj}`
            if (at.has(key) || Math.abs(i + di) >= m || Math.abs(j + dj) >= m) continue
            const step = di ? a : b, sign = di + dj
            const x = p.x + sign * step.x, y = p.y + sign * step.y
            let best = 0.22 * Math.hypot(step.x, step.y), next: Peak | undefined
            for (const q of peaks) {
              const d = Math.hypot(q.x - x, q.y - y)
              if (d < best && !used.has(q)) {
                best = d
                next = q
              }
            }
            if (!next) continue
            used.add(next)
            const seen = { ...step, x: sign * (next.x - p.x), y: sign * (next.y - p.y) }
            at.set(key, { i: i + di, j: j + dj, p: next, a: di ? seen : a, b: di ? b : seen })
          }
        const found = [...at.values()]
        const left = Math.min(...found.map((c) => c.i)), top = Math.min(...found.map((c) => c.j))
        // More than one way to place the square is no evidence for any.
        if (Math.max(...found.map((c) => c.i)) - left !== m - 1 || Math.max(...found.map((c) => c.j)) - top !== m - 1) continue
        if (found.length < m * m * 0.8) continue
        used.forEach((p) => tried.add(p))
        yield new Map(found.map((c) => [c.i - left + (c.j - top) * m, c.p])) as Cells
      }
  }
}

// Least squares homography, coordinates in inner tile widths relative
// to the face center. Four points alone give a noisy perspective estimate.
function fit(cells: Cells, n: number, w: number, steepest = 0.65) {
  const m = n - 1,
    ls = new LeastSquares(8)
  for (const [k, p] of cells) {
    const u = (k % m) - (m - 1) / 2,
      v = Math.floor(k / m) - (m - 1) / 2,
      x = p.x / w,
      y = p.y / w
    ls.add([u, v, 1, 0, 0, 0, -u * x, -v * x], x)
    ls.add([0, 0, 0, u, v, 1, -u * y, -v * y], y)
  }
  const [a, b, c, d, e, f, g, h] = ls.solve()
  if ((Math.abs(g) + Math.abs(h)) * n > steepest) return
  const at: Project = (u, v) => [
    (w * (a * u + b * v + c)) / (1 + g * u + h * v),
    (w * (d * u + e * v + f)) / (1 + g * u + h * v),
  ]
  let error = 0
  for (const [k, p] of cells) {
    const [x, y] = at((k % m) - (m - 1) / 2, Math.floor(k / m) - (m - 1) / 2)
    error += (x - p.x) ** 2 + (y - p.y) ** 2
  }
  if (error > cells.size * 2.25) return
  return at
}

function sample(image: ImageData, n: number, at: Project, outer = outerRow(n)): Detection | undefined {
  const { width: w, data } = image,
    half = (n - 2) / 2 + outer
  const mid = Array.from({ length: n }, (_, i) =>
    i === 0 ? -half + outer / 2 : i === n - 1 ? half - outer / 2 : i - (n - 1) / 2,
  )
  function pixel(u: number, v: number): RGB | undefined {
    const [x, y] = at(u, v).map(Math.round)
    if (x < 0 || y < 0 || x >= w || y >= w) return
    const i = 4 * (y * w + x)
    return [data[i], data[i + 1], data[i + 2]]
  }
  const colors = [],
    points = []
  for (const v of mid)
    for (const u of mid) {
      const values = [
        [0, 0],
        [0.18, 0.18],
        [-0.18, 0.18],
        [0.18, -0.18],
        [-0.18, -0.18],
      ]
        .map(([x, y]) => pixel(u + x, v + y))
        .filter((c): c is RGB => !!c)
      if (values.length !== 5) return
      const c = [0, 1, 2].map((i) => values.map((v) => v[i]).sort((a, b) => a - b)[2]) as RGB
      if (values.some((v) => difference(v, c) >= 14)) return
      // A reflection can turn blue plastic almost gray. Neither saturated
      // plastic nor a neutral sticker should be in this ambiguous band.
      const { s } = hue(c)
      if (s > 0.22 && s < 0.45) return
      if (Math.max(...c) <= 60 || !defaultPalette.some((p) => difference(p, c) < 27)) return
      colors.push(c)
      points.push(at(u, v))
    }
  // Reject sub-grids and accidental squares by looking for the outside edge.
  let border = 0
  const sides = [0, 0, 0, 0]
  for (const side of [-half, half])
    for (const along of mid)
      for (const swap of [true, false]) {
        // A seam inside the cube can be just as dark as its silhouette.
        // Compare the material either side of the outline, skipping the seam.
        const read = (d: number) => swap ? pixel(d, along) : pixel(along, d)
        const a = read(side - 0.32), b = read(side + 0.32)
        if (a && b && a.some((v, i) => Math.abs(v - b[i]) > 27)) {
          border++
          sides[(side < 0 ? 0 : 2) + Number(swap)]++
        }
      }
  if (border < 3 * n || Math.min(...sides) < Math.floor(n / 2)) return
  return { colors, points, outer, confidence: 0.8, junction: true }
}

// Only try the strongest single-face fits. Never extend across a hinge.
export function junctionFace(image: ImageData, n: number, until: number) {
  if ((n !== 5 && n !== 7) || image.width !== image.height) return
  // Use at most 12 ms of the time left before Live's next 80 ms
  // camera tick. Setup has no turn in progress and can finish the search.
  const deadline = until === Infinity ? Infinity : Math.min(until, performance.now() + 12)
  const peaks = holes(image, deadline)
  for (const { cells } of grids(peaks, n, image.width, deadline)) {
    if (deadline !== Infinity && performance.now() >= deadline) return
    const at = fit(cells, n, image.width)
    if (!at) continue
    const face = sample(image, n, at)
    if (face) return face
  }
}

// Asked for two sides at once, both are tilted. Not for Live or a flat side.
export function tiltedFace(image: ImageData, n: number) {
  if ((n !== 5 && n !== 7) || image.width !== image.height) return
  for (const cells of grown(holes(image, Infinity), n, image.width)) {
    const at = fit(cells, n, image.width, steepest)
    for (const rim of at ? rims(n) : []) {
      const face = sample(image, n, at!, rim)
      if (face) return face
    }
  }
}

// Use a projection only to choose which holes belong to this side.
// Refit the plane to those measured positions, independently of the
// first side. A prediction without its own lattice is never a reading.
function nearby(peaks: Peak[], at: Project, n: number) {
  const m = n - 1, cells: Cells = new Map()
  const used = new Set<Peak>()
  let edges = 0
  for (let j = 0; j < m; j++)
    for (let i = 0; i < m; i++) {
      const u = i + 1 - n / 2, v = j + 1 - n / 2
      const p = at(u, v)
      let best = 0.4 * Math.min(distance(p, at(u + 1, v)), distance(p, at(u, v + 1)))
      let found
      for (const peak of peaks) {
        const d = Math.hypot(peak.x - p[0], peak.y - p[1])
        if (d < best) {
          best = d
          found = peak
        }
      }
      if (!found || used.has(found)) continue
      used.add(found)
      cells.set(j * m + i, found)
      edges |= (i === 0 ? 1 : 0) | (i === m - 1 ? 2 : 0) | (j === 0 ? 4 : 0) | (j === m - 1 ? 8 : 0)
    }
  if (cells.size >= m * m * 0.65 && edges === 15) return cells
}

export function neighborFace(engine: Engine, image: ImageData, n: number, base: Detection, area?: Area) {
  const w = image.width, outer = base.outer ?? outerRow(n), half = (n - 2) / 2 + outer
  if (base.confidence < 0.7 || (n !== 5 && n !== 7)) return
  const peaks = holes(image, Infinity)
  if (peaks.length < (n - 1) ** 2 * 0.65) return
  // The optical center belongs to the full image, even after Zoom
  // enlarged an off-center square. Focal length scales with that zoom.
  const span = w / (area?.side ?? 1)
  const cx = w / 2 + (0.5 - (area?.x ?? 0.5)) * span
  const cy = w / 2 + (0.5 - (area?.y ?? 0.5)) * span
  // The camera doesn't tell its focal length. Try common ones first.
  for (const scale of [1.1, 0.85, 1.4, 1.75, 0.7]) {
    const camera = { cx, cy, focal: span * scale }
    const pose = new Grid(engine).update({ image, n, outer, at: 0, camera }, [base])
    if (!pose) continue
    const anchor = sides.find(s => visible(pose, s) && distance(project(pose, s.out, camera), base.points[n * n >> 1]) < w * 0.04)
    if (!anchor) continue
    for (const side of sides) {
      if (!visible(pose, side) || side.out.dot(anchor.out) !== 0) continue
      for (const rim of rims(n)) {
        const adjust = (rim - outer) / half
        const at: Project = (u, v) => project(pose, side.at(u / half, v / half)
          .addScaledVector(side.out, adjust).addScaledVector(anchor.out, -adjust), camera)
        const cells = nearby(peaks, at, n)
        const measured = cells && fit(cells, n, w, steepest)
        const face = measured && sample(image, n, measured, rim)
        const edge = face && sharedEdge(base, face)
        if (face && edge && edge.best < 0.095) return { ...face, neighbor: true }
      }
    }
  }
}
