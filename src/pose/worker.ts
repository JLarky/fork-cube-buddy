import { Focus } from './focus'
import { createEngine } from '../engine'
import { Pipeline } from './pipeline'

const focus = new Focus()
const engine = createEngine()
const size = 480
const canvas = new OffscreenCanvas(size, size)
const ctx = canvas.getContext('2d', { willReadFrequently: true })!
let pipeline: Pipeline
self.onmessage = async ({ data: { bitmap, n, at, palette, selected } }) => {
  try {
    pipeline ??= new Pipeline(await engine, selected)
    const longSide = Math.max(bitmap.width, bitmap.height)
    const { cx, cy, focal } = focus.model
    const scale = focal / 1.1 / longSide
    const w = scale * bitmap.width,
      h = scale * bitmap.height
    ctx.clearRect(0, 0, size, size)
    ctx.drawImage(bitmap, cx - w / 2, cy - h / 2, w, h)
    const rows = pipeline.run(ctx.getImageData(0, 0, size, size), n, at, palette, focus.model)
    focus.update(rows, longSide)
    self.postMessage(rows)
  } catch (error) {
    console.warn(error)
    self.postMessage([])
  } finally {
    bitmap.close()
  }
}
