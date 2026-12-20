import { Focus } from './focus'
import { createEngine } from '../engine'
import { Pipeline } from './pipeline'

const focus = new Focus()
const engine = createEngine()
const size = 480
const canvas = new OffscreenCanvas(size, size)
const ctx = canvas.getContext('2d', { willReadFrequently: true })!
let pipeline: Pipeline
self.onmessage = async ({ data: { bitmap, n, at, palette, selected, state, wide } }) => {
  try {
    pipeline ??= new Pipeline(await engine, selected)
    const longSide = Math.max(bitmap.width, bitmap.height)
    const { cx, cy, focal } = focus.model
    const scale = focal / 1.1 / longSide
    const w = scale * bitmap.width,
      h = scale * bitmap.height
    ctx.clearRect(0, 0, size, size)
    ctx.drawImage(bitmap, cx - w / 2, cy - h / 2, w, h)
    const image = ctx.getImageData(0, 0, size, size)
    // Optical flow needs a stable pixel coordinate system across crop changes.
    let full
    if (focal !== size * 1.1 && (!selected || selected.includes('Combined'))) {
      const w = (size * bitmap.width) / longSide,
        h = (size * bitmap.height) / longSide
      ctx.clearRect(0, 0, size, size)
      ctx.drawImage(bitmap, (size - w) / 2, (size - h) / 2, w, h)
      full = ctx.getImageData(0, 0, size, size)
    }
    const rows = pipeline.run(image, n, at, palette, focus.model, full, state, wide)
    focus.update(rows, longSide)
    self.postMessage(rows)
  } catch (error) {
    console.warn(error)
    self.postMessage([])
  } finally {
    bitmap.close()
  }
}
