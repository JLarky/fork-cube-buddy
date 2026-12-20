import { distance, fit, project, rows, visible, type Estimate, type Frame, type Match, type Pixel } from './geometry'

type Level = { data: Float32Array; w: number }
export function pyramid(image: ImageData) {
  let w = image.width,
    data = new Float32Array(w * w)
  for (let i = 0, j = 0; i < data.length; i++, j += 4)
    data[i] = 0.32 * image.data[j] + 0.54 * image.data[j + 1] + 0.14 * image.data[j + 2]
  const levels = [{ data, w }]
  for (let k = 0; k < 2; k++) {
    const down = new Float32Array((w * w) / 4)
    for (let y = 0, i = 0; y < w; y += 2)
      for (let x = 0, j = y * w; x < w; x += 2, j += 2)
        down[i++] = (data[j] + data[j + 1] + data[j + w] + data[j + w + 1]) / 4
    w /= 2
    data = down
    levels.unshift({ data, w })
  }
  return levels
}

function sample({ data, w }: Level, x: number, y: number) {
  const i = Math.floor(x),
    j = Math.floor(y),
    k = i + w * j
  const a = x - i,
    b = y - j
  return (1 - b) * ((1 - a) * data[k] + a * data[k + 1]) + b * ((1 - a) * data[k + w] + a * data[k + w + 1])
}

// Inverse compositional Lucas-Kanade. Reuse the template gradient
// and structure tensor for every refinement of the same patch.
export function follow(from: Level[], to: Level[], pixel: Pixel, patch: Float32Array): Pixel | undefined {
  let u = 0,
    v = 0
  for (let level = 0; level < 3; level++) {
    const a = from[level],
      b = to[level],
      scale = 2 ** (2 - level)
    const x = (pixel[0] + 0.5) / scale - 0.5,
      y = (pixel[1] + 0.5) / scale - 0.5
    u *= 2
    v *= 2
    if (Math.min(x, y, a.w - x, a.w - y) < 6) return
    let xx = 0,
      xy = 0,
      yy = 0,
      k = 0
    for (let j = y - 3; j <= y + 3.01; j++)
      for (let i = x - 3; i <= x + 3.01; i++) {
        const gx = (sample(a, i + 1, j) - sample(a, i - 1, j)) / 2
        const gy = (sample(a, i, j + 1) - sample(a, i, j - 1)) / 2
        xx += gx * gx
        xy += gx * gy
        yy += gy * gy
        patch[k++] = sample(a, i, j)
        patch[k++] = gx
        patch[k++] = gy
      }
    const det = xx * yy - xy * xy
    if (det < 120 * (xx + yy + 1)) {
      if (level === 2) return
      continue
    }
    for (let iter = 0; iter < 6; iter++) {
      if (Math.min(x + u, y + v, a.w - x - u, a.w - y - v) < 5) return
      let ax = 0,
        ay = 0,
        err = 0
      k = 0
      for (let j = -3; j <= 3; j++)
        for (let i = -3; i <= 3; i++) {
          const d = patch[k++] - sample(b, x + i + u, y + j + v)
          ax += d * patch[k++]
          ay += d * patch[k++]
          err += Math.abs(d)
        }
      if (level === 2 && iter > 1 && err > 49 * 32) return
      const dx = (yy * ax - xy * ay) / det,
        dy = (xx * ay - xy * ax) / det
      u += dx
      v += dy
      if (dx * dx + dy * dy < 0.003) break
    }
  }
  if (Math.hypot(u, v) < 30) return [pixel[0] + u, pixel[1] + v]
}

export class Flow {
  private previous?: Level[]
  private pose?: Estimate
  private patch = new Float32Array(147)
  update(frame: Frame, anchor?: Estimate) {
    const { image, n, camera } = frame
    const before = this.previous,
      current = (this.previous = pyramid(image))
    const old = this.pose
    if (!before || !old) return (this.pose = anchor)
    const matches: Match[] = []
    for (const s of rows(frame)) {
      if (!visible(old, s)) continue
      for (let y = 0; y <= n; y++)
        for (let x = 0; x <= n; x++) {
          const p = s.at((2 * x) / n - 1, (2 * y) / n - 1)
          const pixel = follow(before, current, project(old, p, camera), this.patch)
          if (pixel) matches.push({ p, pixel })
        }
    }
    const rough = fit(old, matches, camera, 4, 3)
    const inliers = matches.filter((m) => distance(project(rough, m.p, camera), m.pixel) < 2.2)
    if (inliers.length < 6 || inliers.length < matches.length * 0.48) return (this.pose = anchor)
    const pose = fit(rough, inliers, camera, 2, 1.5)
    if (pose.q.angleTo(old.q) > 0.27 || pose.t.distanceTo(old.t) > 0.7) return (this.pose = anchor)
    if (anchor && pose.q.angleTo(anchor.q) < 0.35) {
      const amount = anchor.confidence * 0.23
      pose.q.slerp(anchor.q, amount)
      pose.t.lerp(anchor.t, amount)
    }
    return (this.pose = { ...pose, confidence: inliers.length / matches.length })
  }
}
