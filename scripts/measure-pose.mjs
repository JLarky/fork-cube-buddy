// node scripts/measure-pose.mjs [frames] [focal scale] [--sweep]
// OUTER=1.5 for wider outer rows.
// MODE=real|both|hands|room|plain DIST=5.7 VARIANT=0..4 SIZE=5 node scripts/measure-pose.mjs 120
// --empty removes the cube, --recover hides it briefly before a second start.
import { Euler, Quaternion, Vector3 } from 'three'
import { Pipeline, engine, load, names } from './replay-pose.mjs'
const { sides, visible, project, camera } = await load('pose/geometry')
const { Focus } = await load('pose/focus')
const { defaultPalette } = await load('palette')
const width = 480,
  focal = 528 * (Number(process.argv[3]) || 1),
  count = Number(process.argv[2] ?? 180)
const letters = 'URFDLB',
  deg = 180 / Math.PI
let seed = 173
function random() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed / 4294967296
}
const clamp = (x) => Math.max(0, Math.min(1, x))
const MODE = process.env.MODE ?? 'plain',
  DIST = Number(process.env.DIST ?? 5.7)
const realistic = MODE === 'real'
const outer = Number(process.env.OUTER ?? 1)
// From the center of a side, -1 to 1, to rows 0 to n.
function row(x, n) {
  const total = n - 2 + 2 * outer,
    a = ((1 + x) / 2) * total
  return a < outer ? a / outer : a > total - outer ? n - (total - a) / outer : a - outer + 1
}
const height = Number(process.env.HEIGHT ?? (realistic ? 26 : 0)) // percent of 4:3 image height
const jump = process.argv.includes('--jump')
const empty = process.argv.includes('--empty')
const recover = process.argv.includes('--recover')
const variant = Number(process.env.VARIANT ?? 0)
const [pitch, turn, roll, xShift, yShift, scale, hold, extra] = [
  [0, 0, 0.04, 0, 0, 1, 'UF', ''],
  [0.24, -0.24, 0.22, 0.13, 0.12, 0.87, 'DR', " Uw Fw2 Lw Bw U' R F D2"],
  [-0.2, 0.24, -0.21, -0.14, -0.12, 1.15, 'LB', " Rw2 U Dw2 Bw' R U2 L F"],
  [0.14, 0.18, -0.25, 0.14, -0.13, 1.1, 'FR', " U2 Lw Rw' B2 Uw Fw R2"],
  [-0.14, -0.22, 0.26, -0.15, 0.13, 0.91, 'BD', " Rw Dw Lw2 Bw' U Fw2 L2"],
][variant]
const { basis, normal } = await load('pose/geometry')
const up = normal[letters.indexOf(hold[0])],
  front = normal[letters.indexOf(hold[1])]
const grip = basis(up.clone().cross(front), up).invert()
function absent(i) {
  return empty || (recover && i >= count / 4 && i < count / 3)
}
let depth = DIST / scale
function truth(i) {
  const shifted = jump && i >= count / 2
  const k = (i * 180) / count
  const tilt = 0.45 * (1 - clamp((k - 55) / 25)) + 0.36 * clamp((k - 125) / 25)
  const yaw =
    -0.56 + 0.61 * clamp((k - 30) / 36) - 0.56 * clamp((k - 95) / 30) + 0.055 * Math.sin(Math.max(0, k - 152) * 0.2)
  return {
    q: new Quaternion()
      .setFromEuler(
        new Euler(
          tilt + pitch,
          yaw + turn + (shifted ? -0.9 : 0) - (process.argv.includes('--sweep') ? Math.PI * clamp((k - 30) / 120) : 0),
          roll,
        ),
      )
      .multiply(grip),
    t: new Vector3(
      (realistic ? 2.5 + 2.1 * Math.sin(0.041 * k) : 0) + 0.17 * Math.sin(Math.max(0, k - 30) * 0.045),
      0,
      -depth,
    ).add(new Vector3(xShift * 2.7 + (shifted ? 0.77 : 0), yShift * 2.7, 0)),
  }
}
const cam = camera(width)
const corners = [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => new Vector3(x, y, z))))
function span(pose, axis) {
  const list = corners.map((p) => project(pose, p, { cx: 240, cy: 240, focal })[axis])
  return Math.max(...list) - Math.min(...list)
}
if (height) for (let i = 0; i < 6; i++) depth *= span(truth(0), 1) / (height * 3.6)
const boxes = [
  [20, 30, 70, 150, [150, 60, 50]],
  [100, 20, 60, 120, [60, 90, 150]],
  [180, 10, 30, 90, [200, 180, 90]],
  [370, 20, 90, 170, [205, 205, 200]],
  [385, 40, 60, 60, [90, 130, 90]],
  [0, 200, 90, 40, [110, 80, 55]],
]
function back(x, y, i) {
  if (MODE === 'hands' || MODE === 'plain') return [51, 55, 62]
  // person: head and striped shirt
  if (((x - 250) / 62) ** 2 + ((y - 85) / 80) ** 2 < 1) return y < 45 ? [60, 42, 32] : [205, 160, 135]
  if (y > 165 + Math.abs(x - 250) * 0.25 && Math.abs(x - 250) < 190)
    return realistic ? [219, 139, 46] : Math.floor(y / 22) % 2 ? [70, 85, 120] : [225, 225, 225]
  for (const [a, b, w, h, c] of boxes) if (x >= a && x < a + w && y >= b && y < b + h) return c
  return [165 - x * 0.08, 158 - x * 0.07, 148 - y * 0.05]
}
// two hands that move with the cube: palms at the sides, fingers over the edges
function hand(x, y, p) {
  if (MODE === 'room' || MODE === 'plain') return
  const r = focal / -p.t.z,
    c = 240 + p.t.x * r
  const u = (x - c) / r,
    v = (y - 240) / r + p.t.y
  if (realistic) {
    if (((u - 0.52) / 0.43) ** 2 + ((v + 1.26) / 0.57) ** 2 < 1) return [202, 146, 119]
    if (u < 0) return
  }
  for (const s of [-1, 1]) {
    const a = u * s
    if (((a - 1.95) / 0.62) ** 2 + ((v - 0.5) / 0.95) ** 2 < 1) return [196, 146, 120]
    for (const fy of [-0.25, 0.15, 0.55])
      if (a > 0.95 && a < 1.9 && Math.abs(v - fy - 0.1 * a) < 0.15) return [214 - fy * 30, 164 - fy * 25, 138]
  }
}
// Ray-plane intersections, no borders between adjacent tiles.
function render(n, colors, i, model) {
  const zoom = model.focal / cam.focal
  const pose = truth(i),
    k = (i * 180) / count
  const data = new Uint8ClampedArray(width * width * 4)
  const planes = absent(i)
    ? []
    : sides
        .filter((s) => visible(pose, s))
        .map((s) => {
          const [out, right, up] = [s.out, s.right, s.up].map((v) => v.clone().applyQuaternion(pose.q))
          return { out, right, up, d: 1 + pose.t.dot(out), face: s.face }
        })
  const gain = realistic ? 0.91 + 0.11 * Math.cos(k * 0.063) : k < 60 ? 1 : k < 120 ? 0.76 : 1.06
  for (let y = 0, j = 0; y < width; y++)
    for (let x = 0; x < width; x++, j += 4) {
      const sx = 240 + (x - model.cx) / zoom,
        sy = 240 + (y - model.cy) / zoom
      if (height && (sy < 60 || sy >= 420 || sx < 0 || sx >= 480)) continue
      let rgb = back(sx, sy, i)
      const a = (sx + 0.5 / zoom - 240) / focal,
        b = (240 - 0.5 / zoom - sy) / focal
      for (const { out, right, up, d, face } of planes) {
        const z = d / (a * out.x + b * out.y - out.z)
        const X = a * z - pose.t.x,
          Y = b * z - pose.t.y,
          Z = -z - pose.t.z
        const column = row(X * right.x + Y * right.y + Z * right.z, n),
          line = row(-X * up.x - Y * up.y - Z * up.z, n)
        const u = Math.floor(column),
          v = Math.floor(line)
        if (u >= 0 && v >= 0 && u < n && v < n) {
          rgb = colors[face * n * n + v * n + u]
          if (realistic) {
            const dx = Math.abs(column - u - 0.5)
            const dy = Math.abs(line - v - 0.5)
            const inset = Math.hypot(Math.max(0, dx - 0.36), Math.max(0, dy - 0.36))
            if (inset > 0.107) rgb = rgb.map((c) => c * Math.max(0.18, 1 - 16 * (inset - 0.107)))
            if (face === 0 && u === n >> 1 && v === n >> 1 && dx < 0.15 && dy < 0.13) rgb = [35, 115, 126]
          }
          break
        }
      }
      rgb = hand(sx, sy, pose) ?? rgb
      if (k > 108 && k < 123 && ((sx - 145) / 56) ** 2 + ((sy - 290) / 72) ** 2 < 1) rgb = [179, 115, 95]
      for (let c = 0; c < 3; c++)
        data[j + c] =
          rgb[c] *
            gain *
            (realistic ? 1 + (0.5 - c) * 0.09 * (1 + Math.sin(k * 0.082)) : 1) *
            (0.93 + (0.12 * sx) / width) +
          (random() - 0.5) * 10
      data[j + 3] = 255
    }
  if ((k >= 35 && k < 75) || (realistic && k >= 103 && k < 120)) {
    const src = data.slice()
    for (let j = 8; j < data.length - 8; j++) data[j] = (src[j - 8] + src[j - 4] + src[j] + src[j + 4] + src[j + 8]) / 5
  }
  return { width, height: width, data }
}
const quantile = (a, p) => a.sort((a, b) => a - b)[Math.floor(a.length * p)]?.toFixed(2) ?? '-'
for (const n of process.env.SIZE ? [Number(process.env.SIZE)] : [3, 5, 7]) {
  const solved = [...letters].map((c) => c.repeat(n * n)).join('')
  const moves = "F R U B2 L' D F2 R' U2 L B D' R U F'"
  const state =
    n === 3
      ? engine.apply(solved, moves + extra.replaceAll('w', ''))
      : engine.bigApply(
          solved,
          (n === 7 ? "3Rw 3Uw 3Fw' 3Lw 3Dw 3Rw2 3Bw " : '') +
            "Rw U Fw Lw' Dw2 Rw Uw' Fw Bw2 Rw' Fw Uw Lw Dw Rw2 " +
            moves +
            extra,
        )
  const palette = realistic
    ? [
        [195, 184, 175],
        [183, 20, 39],
        [20, 141, 55],
        [197, 185, 44],
        [232, 78, 45],
        [7, 62, 108],
      ]
    : defaultPalette
  const colors = [...state].map((c) => palette[letters.indexOf(c)])
  const selected = process.env.ONLY ? [process.env.ONLY] : names
  const pipeline = new Pipeline(engine, selected)
  const focus = new Focus()
  const readings = selected.map(() => [])
  for (let i = 0; i < Number(process.env.LIMIT ?? count); i++) {
    const frame = render(n, colors, i, focus.model)
    const savedSeed = seed
    const full =
      focus.model.focal === cam.focal || !selected.includes('Combined') ? undefined : render(n, colors, i, cam)
    seed = savedSeed
    const rows = pipeline.run(frame, n, (i * 1000) / 30, undefined, focus.model, full)
    if (height) focus.update(rows, Number(process.env.WIDTH ?? 1280))
    rows.forEach((row, j) => readings[j].push({ ...row, q: row.q && new Quaternion().fromArray(row.q) }))
    if (process.env.DEBUG_POSE)
      console.log(
        n,
        i,
        ...rows.map((r) => (r.q ? (new Quaternion().fromArray(r.q).angleTo(truth(i).q) * deg).toFixed(1) : '-')),
      )
  }
  readings.forEach((rows, j) => {
    const errors = [],
      still = [],
      delay = []
    const start = rows.findIndex((r) => r.q)
    const again = recover ? rows.findIndex((r, i) => i >= count / 3 && r.q) : undefined
    const falseLocks = rows.filter((r, i) => absent(i) && r.q).length
    const after = rows.filter((r, i) => i >= start && start >= 0 && !absent(i))
    let off = 0
    let prev,
      jumps = 0
    rows.forEach(({ q, t }, i) => {
      if (!q || absent(i)) return
      const target = truth(i).q
      errors.push(deg * q.angleTo(target))
      const [x, y] = project({ q, t: new Vector3(...t) }, new Vector3(), cam)
      const [u, v0] = project(truth(i), new Vector3(), { cx: 240, cy: 240, focal })
      if (errors.at(-1) > 10 || Math.hypot(x - u, y - v0) > 0.15 * span(truth(i), 0)) off++
      if (prev && prev.angleTo(q) > 0.785) jumps++
      prev = q
      if ((i * 180) / count < 30 && rows[i - 1]?.q) still.push(deg * rows[i - 1].q.angleTo(q))
      const step = target.clone().multiply(truth(i - 1).q.invert())
      const delta = target.clone().multiply(q.clone().invert())
      if (step.w < 0) step.set(-step.x, -step.y, -step.z, -step.w)
      if (delta.w < 0) delta.set(-delta.x, -delta.y, -delta.z, -delta.w)
      const v = new Vector3(step.x, step.y, step.z)
      if (v.length() > 0.006) delay.push(((1000 / 30) * v.dot(new Vector3(delta.x, delta.y, delta.z))) / v.lengthSq())
    })
    const stats = {
      n,
      width: Number(process.env.WIDTH ?? 1280),
      name: selected[j],
      variant,
      MODE,
      height,
      DIST,
      off,
      offPercent: (100 * off) / rows.length,
      start,
      again,
      falseLocks,
      afterLost: after.filter((r) => !r.q).length,
      startMs: quantile(
        rows.slice(0, start + 1).map((r) => r.ms),
        0.5,
      ),
      median: quantile(errors, 0.5),
      p95: quantile(errors, 0.95),
      jitter: quantile(still, 0.5),
      delay: quantile(delay, 0.5),
      lost: rows.filter((r) => !r.q).length,
      jumps,
      wrong: errors.filter((e) => e > 45).length,
      ms: quantile(
        rows.map((r) => r.ms),
        0.5,
      ),
    }
    console.log(JSON.stringify(stats))
    if (empty && falseLocks) process.exitCode = 1
  })
}
