import { axes, camera, faces } from './cube-view.mjs'

// A picture of a stickerless cube: tiles of one color blend into each other,
// and only the holes between four of them stay dark. `area` renders a part
// of a sharper picture, as Zoom crops it. Colors come from `paints`.
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0)
export function solidPicture(state, weights, paints, { roll = 0.2, lens = 1.1, outer, span = 150, area = { x: 0.5, y: 0.5, side: 1 }, back = [80, 72, 64], hole = 0.65 } = {}) {
  const w = 480, n = Math.sqrt(state.length / 6), full = w / area.side
  outer ??= n > 5 ? 1.5 : 1
  const far = 1 + (2 * full * lens) / span
  const cam = camera(weights, roll, (full * lens) / far, far)
  const data = new Uint8ClampedArray(w * w * 4)
  for (let i = 0; i < data.length; i += 4) data.set([...back, 255], i)
  const half = (n - 2 + 2 * outer) / 2
  for (const f in weights) {
    const [z, r, d] = Object.values(axes(f)).map((v) => [dot(cam.to, v), dot(cam.x, v) / cam.scale, dot(cam.y, v) / cam.scale])
    const start = faces.indexOf(f) * n * n
    for (let y = 0; y < w; y++)
      for (let x = 0; x < w; x++) {
        const a = x + (area.x * full - w / 2) - full / 2, b = y + (area.y * full - w / 2) - full / 2
        const t = (1 - z[0]) / (-z[0] / far + a * z[1] + b * z[2])
        const [u, v] = [r, d].map((k) => k[0] + t * (-k[0] / far + a * k[1] + b * k[2]))
        if (Math.abs(u) >= 1 || Math.abs(v) >= 1) continue
        const [col, row] = [u, v].map((k) => k * half + n / 2)
        const seam = (k) => Math.abs(k - Math.max(1, Math.min(n - 1, Math.round(k))))
        const light = 1 - hole * Math.max(0, Math.min(1, 2 - 12 * (seam(col) + seam(row))))
        const tile = (k) => Math.max(0, Math.min(n - 1, Math.floor(k)))
        data.set(paints[state[start + tile(row) * n + tile(col)]].map((c) => c * light), 4 * (y * w + x))
      }
  }
  // A soft lens.
  for (const step of [4, 4 * w]) {
    const sharp = data.slice()
    for (let i = step; i < data.length - step; i++) data[i] = (sharp[i - step] + 2 * sharp[i] + sharp[i + step]) / 4
  }
  return { data, width: w, height: w }
}
