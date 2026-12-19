import type { Reading } from './pipeline'
import { camera } from './geometry'

// A fixed-size detector window in the original image. The principal
// point moves with the crop. Poses remain in full camera coordinates.
export class Focus {
  model = camera(480)
  update(rows: Reading[], longSide: number) {
    const t = rows.find((r) => r.name === 'Edges')?.t
    const full = camera(480)
    if (!t || -t[2] < 8 || longSide <= 480) {
      this.model = full
      return
    }
    const [x, y, z] = t
    const { cx, cy, focal } = this.model
    const u = cx - (x * focal) / z,
      v = cy + (y * focal) / z
    if (focal > full.focal && Math.max(Math.abs(u - 240), Math.abs(v - 240)) < 75) return
    const scale = Math.min(longSide / 480, -z / 6.5)
    if (scale < 1.4 && longSide > 700) return
    if (-z < 9.5) return
    const f = full.focal * scale
    this.model = { cx: 240 + (x * f) / z, cy: 240 - (y * f) / z, focal: f }
  }
}
