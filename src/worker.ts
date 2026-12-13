import { createEngine, type Detection } from './engine'

const ready = createEngine()

type Sample = { frame: ImageData; live: boolean; detail?: ImageData }

// Choose a scale by grid quality, not by whether it matches the desired
// move. Never count the same face twice or combine samples across scales.
function quality(grids: Detection[]) {
  return grids.reduce((sum, d) => sum + d.confidence * d.colors.filter((rgb) => rgb.some(Boolean)).length, 0)
}

self.onmessage = async ({ data: { frame, live, detail } }: MessageEvent<Sample>) => {
  const engine = await ready
  const full = engine.detectAll(frame, live)
  if (detail && full.length < 2) {
    const close = engine.detectAll(detail, true)
    if (quality(close) > quality(full)) {
      // Invert the centered 2x crop for the fixed, full-frame SVG.
      const offset = frame.width / 4
      for (const grid of close) {
        grid.points = grid.points.map(([x, y]) => [offset + x / 2, offset + y / 2])
      }
      return self.postMessage(close)
    }
  }
  self.postMessage(full)
}
