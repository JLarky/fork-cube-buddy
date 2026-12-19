// node scripts/measure-pose.mjs [frames] [focal scale] [--sweep]
import { Euler, Quaternion, Vector3 } from 'three'
import { Pipeline, engine, load, names } from './replay-pose.mjs'
const { sides, visible } = await load('pose/geometry')
const { defaultPalette } = await load('palette')
const width = 480,
  focal = 528 * Number(process.argv[3] ?? 1),
  count = Number(process.argv[2] ?? 180)
const letters = 'URFDLB',
  deg = 180 / Math.PI
let seed = 173
function random() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed / 4294967296
}
const clamp = (x) => Math.max(0, Math.min(1, x))
function truth(i) {
  const k = (i * 180) / count
  const tilt = 0.45 * (1 - clamp((k - 55) / 25)) + 0.36 * clamp((k - 125) / 25)
  const yaw =
    -0.56 + 0.61 * clamp((k - 30) / 36) - 0.56 * clamp((k - 95) / 30) + 0.055 * Math.sin(Math.max(0, k - 152) * 0.2)
  return {
    q: new Quaternion().setFromEuler(
      new Euler(tilt, yaw - (process.argv.includes('--sweep') ? Math.PI * clamp((k - 30) / 120) : 0), 0.04),
    ),
    t: new Vector3(0.17 * Math.sin(Math.max(0, k - 30) * 0.045), 0, -5.7),
  }
}
// Ray-plane intersections, no borders between adjacent tiles.
function render(n, colors, i) {
  const pose = truth(i),
    k = (i * 180) / count
  const data = new Uint8ClampedArray(width * width * 4)
  const planes = sides
    .filter((s) => visible(pose, s))
    .map((s) => {
      const [out, right, up] = [s.out, s.right, s.up].map((v) => v.clone().applyQuaternion(pose.q))
      return { out, right, up, d: 1 + pose.t.dot(out), face: s.face }
    })
  const gain = k < 60 ? 1 : k < 120 ? 0.76 : 1.06
  for (let y = 0, j = 0; y < width; y++)
    for (let x = 0; x < width; x++, j += 4) {
      let rgb = [51, 55, 62]
      const a = (x + 0.5 - 240) / focal,
        b = (239.5 - y) / focal
      for (const { out, right, up, d, face } of planes) {
        const z = d / (a * out.x + b * out.y - out.z)
        const X = a * z - pose.t.x,
          Y = b * z - pose.t.y,
          Z = -z - pose.t.z
        const u = Math.floor((n / 2) * (1 + X * right.x + Y * right.y + Z * right.z))
        const v = Math.floor((n / 2) * (1 - X * up.x - Y * up.y - Z * up.z))
        if (u >= 0 && v >= 0 && u < n && v < n) {
          rgb = colors[face * n * n + v * n + u]
          break
        }
      }
      if (k > 108 && k < 123 && ((x - 145) / 56) ** 2 + ((y - 290) / 72) ** 2 < 1) rgb = [179, 115, 95]
      for (let c = 0; c < 3; c++) data[j + c] = rgb[c] * gain * (0.93 + (0.12 * x) / width) + (random() - 0.5) * 10
      data[j + 3] = 255
    }
  if (k >= 35 && k < 75) {
    const src = data.slice()
    for (let j = 8; j < data.length - 8; j++) data[j] = (src[j - 8] + src[j - 4] + src[j] + src[j + 4] + src[j + 8]) / 5
  }
  return { width, height: width, data }
}
const quantile = (a, p) => a.sort((a, b) => a - b)[Math.floor(a.length * p)]?.toFixed(2) ?? '-'
for (const n of [3, 5, 7]) {
  const solved = [...letters].map((c) => c.repeat(n * n)).join('')
  const moves = "F R U B2 L' D F2 R' U2 L B D' R U F'"
  const state =
    n === 3
      ? engine.apply(solved, moves)
      : engine.bigApply(
          solved,
          (n === 7 ? "3Rw 3Uw 3Fw' 3Lw 3Dw 3Rw2 3Bw " : '') +
            "Rw U Fw Lw' Dw2 Rw Uw' Fw Bw2 Rw' Fw Uw Lw Dw Rw2 " +
            moves,
        )
  const colors = [...state].map((c) => defaultPalette[letters.indexOf(c)])
  const pipeline = new Pipeline(engine)
  const readings = names.map(() => [])
  for (let i = 0; i < count; i++) {
    const frame = render(n, colors, i)
    const rows = pipeline.run(frame, n, (i * 1000) / 30)
    rows.forEach((row, j) => readings[j].push({ ...row, q: row.q && new Quaternion().fromArray(row.q) }))
    if (process.env.DEBUG_POSE && !(i % 5))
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
    let prev,
      jumps = 0
    rows.forEach(({ q }, i) => {
      if (!q) return
      const target = truth(i).q
      errors.push(deg * q.angleTo(target))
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
    console.log(n, names[j], {
      median: quantile(errors, 0.5),
      p95: quantile(errors, 0.95),
      jitter: quantile(still, 0.5),
      delay: quantile(delay, 0.5),
      lost: count - errors.length,
      jumps,
      wrong: errors.filter((e) => e > 45).length,
      ms: quantile(
        rows.map((r) => r.ms),
        0.5,
      ),
    })
  })
}
