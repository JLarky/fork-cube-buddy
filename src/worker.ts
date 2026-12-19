import { createEngine } from './engine'

const ready = createEngine()

type Sample = { frame: ImageData; live: boolean; detail?: ImageData; corners?: boolean; big?: number }

self.onmessage = async ({ data: { frame, live, detail, corners, big } }: MessageEvent<Sample>) => {
  const engine = await ready
  if (corners) return self.postMessage({ full: engine.detectCorner(frame) })
  if (big) {
    const full = engine.detectBig(frame, big)
    return self.postMessage({ full, tile: full.length ? undefined : engine.tileSize(frame) })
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
