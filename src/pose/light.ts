import type { Frame } from './geometry'

// Estimate a white point from the brightest pixels shared by all three
// channels. A single saturated sticker or shirt shouldn't set the gains.
export function balance(frame: Frame): Frame {
  const { width, height, data } = frame.image
  const step = 4 * 17
  const bins = new Uint32Array(256)
  let count = 0
  for (let i = 0; i < data.length; i += step) {
    const low = Math.min(data[i], data[i + 1], data[i + 2])
    if (low <= 30) continue
    bins[low]++
    count++
  }
  if (count < 300) return frame
  let level = 255,
    left = count * 0.04
  while (level > 30 && (left -= bins[level]) > 0) level--
  const sum = [0, 0, 0]
  let used = 0
  for (let i = 0; i < data.length; i += step) {
    if (Math.min(data[i], data[i + 1], data[i + 2]) < level) continue
    for (let k = 0; k < 3; k++) sum[k] += data[i + k]
    used++
  }
  const [r, g, b] = sum.map((v) => v / used)
  // Only undo warm light, such as a bulb's.
  if (!(r > b * 1.22 && r > g && g > b && r < b * 2.5)) return frame
  const gains = [r, g, b].map((v) => Math.min(2.1, Math.max(180, r) / v))
  const pixels = new Uint8ClampedArray(data.length)
  for (let i = 0; i < data.length; i += 4) {
    for (let k = 0; k < 3; k++) pixels[i + k] = data[i + k] * gains[k]
    pixels[i + 3] = data[i + 3]
  }
  return { ...frame, image: { width, height, data: pixels } as ImageData }
}
