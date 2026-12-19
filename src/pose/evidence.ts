import type { RGB } from '../engine'
import { defaultPalette, difference } from '../palette'
import { normal, project, rows, sides, type Frame, type Pose, type Pixel } from './geometry'
import { turns } from './outline'
import { read } from './edges'

export function pigment(c: RGB, palette = defaultPalette) {
  const high = Math.max(...c),
    low = Math.min(...c)
  if (high < 70 || (low > high * 0.52 && (high < 110 || low < high * 0.77))) return -1
  let best = -1,
    cost = 29
  for (let i = 0; i < 6; i++) {
    const d = difference(c, palette[i])
    if (d < cost) {
      cost = d
      best = i
    }
  }
  return best
}

// A single face can still line up with part of a cube after a large
// jump. Look for a continuation of the colored grid beyond its bounds.
function extendsOutside({ image, camera }: Frame, pose: Pose) {
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity
  for (const s of [sides[0], sides[3]])
    for (const a of [-1, 1])
      for (const b of [-1, 1]) {
        const [x, y] = project(pose, s.at(a, b), camera)
        x0 = Math.min(x0, x)
        x1 = Math.max(x1, x)
        y0 = Math.min(y0, y)
        y1 = Math.max(y1, y)
      }
  const r = -camera.focal / pose.t.z
  for (const axis of [0, 1])
    for (const sign of [-1, 1]) {
      let count = 0
      for (let j = 1; j < 12; j++)
        for (let i = 1; i <= 3; i++) {
          const d = sign * r * (0.08 + 0.14 * i)
          const x = axis ? x0 + ((x1 - x0) * j) / 12 : (sign < 0 ? x0 : x1) + d
          const y = axis ? (sign < 0 ? y0 : y1) + d : y0 + ((y1 - y0) * j) / 12
          const c = read(image, [x, y])
          if (c && Math.max(...c) > 104 && Math.min(...c) < 0.32 * Math.max(...c)) count++
        }
      if (count >= 12) return true
    }
  return false
}

// Check interior samples on both axes. Count a boundary only if its
// two sides agree with the corresponding tiles near the predicted line.
export function evidence(frame: Frame, pose: Pose) {
  const { n, image, camera, palette } = frame
  const tiles: number[] = []
  const centers: { face: number; label: number }[] = []
  let score = 0,
    area = 0,
    good = 0,
    faces = 0
  for (const s of rows(frame)) {
    const cosine = (-s.out.clone().applyQuaternion(pose.q).dot(pose.t) - 1) / -pose.t.z
    if (cosine < 0.075) continue
    area += cosine
    const labels: number[] = []
    const colors: (RGB | undefined)[] = []
    let even = 0,
      valid = 0,
      edges = 0,
      expected = 0
    const sample = (x: number, y: number) => read(image, project(pose, s.at((2 * x) / n - 1, (2 * y) / n - 1), camera))
    const similar = (c: RGB, a: RGB | undefined) =>
      a && Math.abs(c[0] - a[0]) + Math.abs(c[1] - a[1]) + Math.abs(c[2] - a[2]) < 87
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const x = i + 0.5,
          y = j + 0.5,
          c = sample(x, y)
        const label = c ? pigment(c, palette) : -1
        labels.push(label)
        colors.push(c)
        if (!c || label < 0) continue
        tiles[(s.face * n + j) * n + i] = label
        valid++
        let votes = 0
        for (const d of [-0.28, 0.28]) {
          if (similar(c, sample(x + d, y))) votes++
          if (similar(c, sample(x, y + d))) votes++
        }
        if (votes >= 3) even++
        if (i === n >> 1 && j === n >> 1 && votes >= 3 && cosine > 0.18) centers.push({ face: s.face, label })
        for (const step of [1, n]) {
          const k = j * n + i - step
          if ((step === 1 ? !i : !j) || labels[k] < 0 || labels[k] === label) continue
          expected++
          const dx = step === 1 ? 1 : 0,
            dy = step === 1 ? 0 : 1
          if (
            similar(c, sample(x - 0.34 * dx, y - 0.34 * dy)) &&
            similar(colors[k]!, sample(x - 0.66 * dx, y - 0.66 * dy))
          )
            edges++
        }
      }
    const fraction = even / (n * n)
    if (
      valid >= n * n * 0.42 &&
      fraction >= 0.34 &&
      edges >= Math.max(2, Math.floor(n * n * 0.13)) &&
      edges >= expected * 0.34
    ) {
      faces++
      good += cosine
    }
    score += cosine * (fraction + edges / (2 * n * (n - 1)))
  }
  if (faces && extendsOutside(frame, pose)) faces = 0
  return { tiles, centers, faces, quality: score / Math.max(0.01, area), coverage: good / Math.max(0.01, area) }
}

export function oriented(pose: Pose, e: ReturnType<typeof evidence>) {
  if (e.centers.length < 2 || e.faces < 2 || e.quality < 1.23 || e.coverage < 0.65) return
  const r = turns.find((r) =>
    e.centers.every(({ face, label }) => normal[label].clone().applyQuaternion(r).dot(normal[face]) > 0.99),
  )
  if (r) return { q: pose.q.clone().multiply(r), t: pose.t, confidence: Math.min(1, e.quality * 0.65) }
}

// A jump can leave the old lattice over a different part of the cube.
// Require continuity of sticker identity, allowing one moving layer.
export function supported(e: ReturnType<typeof evidence>, previous?: number[]) {
  let same = 0,
    seen = 0
  if (previous)
    e.tiles.forEach((value, i) => {
      if (previous[i] === undefined) return
      seen++
      if (previous[i] === value) same++
    })
  return (
    e.quality > 0.62 &&
    e.coverage > 0.45 &&
    e.faces > 0 &&
    (!e.centers.length || e.centers.some((c) => c.face === c.label)) &&
    (seen < 5 || same >= seen * 0.5)
  )
}

// Gather adjoining vivid patches. Neutral surfaces and skin cannot
// extend this envelope. Only the interior checks can accept a pose.
export function cluster({ image: { width: w, data } }: Frame) {
  const stride = w / 2,
    mask = new Uint8Array(stride * stride)
  const queue = new Int32Array(mask.length)
  // Estimate the bright end of the plastic colors from saturated samples.
  const peaks = new Uint32Array(256)
  let total = 0
  for (let i = 0; i < data.length; i += 16) {
    const hi = Math.max(data[i], data[i + 1], data[i + 2])
    if (Math.min(data[i], data[i + 1], data[i + 2]) < 0.3 * hi) {
      peaks[hi]++
      total++
    }
  }
  let top = 255,
    remaining = total * 0.2
  while (top > 120 && remaining > peaks[top]) remaining -= peaks[top--]
  for (let y = 1; y < stride - 1; y++)
    for (let x = 1; x < stride - 1; x++) {
      const j = 4 * ((2 * y + 1) * w + 2 * x + 1)
      const r = data[j],
        g = data[j + 1],
        b = data[j + 2],
        hi = Math.max(r, g, b)
      const lo = Math.min(r, g, b)
      if (hi > top * 0.63 && lo < 0.35 * hi) mask[y * stride + x] = 1
      if (hi > top * 0.92 && lo > hi * 0.91) mask[y * stride + x] = 2
    }
  // Suppress large neutral components (wall, shirt) before allowing white
  // tiles to connect colored patches across gaps.
  const offsets = [-1, 1, -stride, stride, 1 - stride, 1 + stride, -1 - stride, -1 + stride]
  function flood(start: number, from: number, to: number) {
    queue[0] = start
    mask[start] = to
    let count = 1
    for (let i = 0; i < count; i++) {
      const j = queue[i]
      for (const step of offsets) {
        const k = j + step
        if (mask[k] !== from) continue
        mask[k] = to
        queue[count++] = k
      }
    }
    return count
  }
  for (let j = 0; j < mask.length; j++) {
    if (mask[j] !== 2) continue
    const count = flood(j, 2, 0)
    if (count > stride * stride * 0.055) continue
    let x0 = w,
      x1 = 0,
      y0 = w,
      y1 = 0
    for (let i = 0; i < count; i++) {
      const x = queue[i] % stride,
        y = Math.floor(queue[i] / stride)
      x0 = Math.min(x, x0)
      x1 = Math.max(x, x1)
      y0 = Math.min(y, y0)
      y1 = Math.max(y, y1)
    }
    if (
      Math.max(x1 - x0, y1 - y0) < stride * 0.19 &&
      Math.max(x1 - x0, y1 - y0) < 5 * Math.min(x1 - x0 + 1, y1 - y0 + 1)
    )
      for (let i = 0; i < count; i++) mask[queue[i]] = 1
  }
  let ends: Pixel[] = [],
    largest = 250
  for (let start = 0; start < mask.length; start++) {
    if (mask[start] !== 1) continue
    const count = flood(start, 1, 0)
    if (count <= largest) continue
    largest = count
    const min = new Int32Array(stride).fill(w),
      max = new Int32Array(stride)
    for (let i = 0; i < count; i++) {
      const j = queue[i],
        y = Math.floor(j / stride),
        x = j % stride
      min[y] = Math.min(min[y], x)
      max[y] = Math.max(max[y], x)
    }
    ends = []
    for (let y = 0; y < stride; y++) if (max[y]) ends.push([2 * min[y] + 1, 2 * y + 1], [2 * max[y] + 1, 2 * y + 1])
  }
  return ends
}
