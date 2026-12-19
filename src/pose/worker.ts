import { createEngine } from '../engine'
import { Pipeline } from './pipeline'

const engine = createEngine()
const size = 480
const canvas = new OffscreenCanvas(size, size)
const ctx = canvas.getContext('2d', { willReadFrequently: true })!
let pipeline: Pipeline
self.onmessage = async ({ data: { bitmap, n, at, palette, selected } }) => {
  try {
    pipeline ??= new Pipeline(await engine, selected)
    const scale = size / Math.max(bitmap.width, bitmap.height)
    const w = scale * bitmap.width,
      h = scale * bitmap.height
    ctx.clearRect(0, 0, size, size)
    ctx.drawImage(bitmap, (size - w) / 2, (size - h) / 2, w, h)
    self.postMessage(pipeline.run(ctx.getImageData(0, 0, size, size), n, at, palette))
  } catch (error) {
    console.warn(error)
    self.postMessage([])
  } finally {
    bitmap.close()
  }
}
