import type { RGB } from '../engine'
import { project, sides, visible, type Frame, type Pose } from './geometry'

// A turn must be visible in this frame alone. Sample the sticker interiors
// with the unsmoothed pose and take medians to suppress glare and seams.
export function stickers({ width, height, data }: ImageData, camera: Frame['camera'], pose: Pose) {
  const samples: [number, RGB][] = []
  const direction = pose.t.clone().normalize()
  const offsets = [-0.12, 0, 0.12]
  for (const side of sides) {
    if (!visible(pose, side) || -side.out.clone().applyQuaternion(pose.q).dot(direction) < 0.25) continue
    for (let i = 0; i < 9; i++) {
      const u = (2 * (i % 3) + 1) / 3 - 1
      const v = (2 * Math.floor(i / 3) + 1) / 3 - 1
      const pixels: number[] = []
      for (const dx of offsets) for (const dy of offsets) {
        const [x, y] = project(pose, side.at(u + dx, v + dy), camera).map(Math.round)
        if (x >= 0 && y >= 0 && x < width && y < height) pixels.push(4 * (y * width + x))
      }
      if (pixels.length < 5) continue
      const median = (channel: number) =>
        pixels.map(p => data[p + channel]).sort((a, b) => a - b)[pixels.length >> 1]
      samples.push([9 * side.face + i, [median(0), median(1), median(2)]])
    }
  }
  return samples
}
