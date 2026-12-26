import { createEngine } from './engine'
import { scanBig, type Look } from './locate'

const ready = createEngine()

type Sample = { frame: ImageData; live: boolean; detail?: ImageData; corners?: boolean; big?: number; look?: Look }

self.onmessage = async ({ data: { frame, live, detail, corners, big, look } }: MessageEvent<Sample>) => {
  const engine = await ready
  if (corners) return self.postMessage({ full: engine.detectCorner(frame) })
  if (big) {
    const start = performance.now()
    const seen = scanBig(engine, frame, big, look ?? {})
    return self.postMessage({ full: seen.full, seen, scan: performance.now() - start })
  }
  const full = engine.detectAll(frame, live)
  // Even two good grids can be mostly covered or miscolored. Let Live
  // compare the actual sticker readings before choosing a scale.
  const close = detail && engine.detectAll(detail, true)
  if (close) {
    // Invert the centered 2x crop for the fixed, full-frame SVG.
    const offset = frame.width / 4
    for (const grid of close) {
      grid.points = grid.points.map(([x, y]) => [offset + x / 2, offset + y / 2])
    }
  }
  self.postMessage({ full, detail: close })
}
