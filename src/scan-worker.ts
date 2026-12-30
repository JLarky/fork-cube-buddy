import { createEngine, type RGB } from './engine'
import { LiveScan, scanBig, type Look } from './locate'
import { BoxReader } from './pose/box-reader'
import { PairFitter } from './pose/pair-fit'

const ready = createEngine()
const liveScan = new LiveScan()
let reader: BoxReader | undefined
let fitter: PairFitter | undefined

let surface: OffscreenCanvasRenderingContext2D | undefined
function crop(source: VideoFrame, { area = { x: .5, y: .5, side: 1 } }: Look = {}) {
  surface ??= new OffscreenCanvas(480, 480).getContext('2d', { willReadFrequently: true })!
  const w = source.displayWidth, h = source.displayHeight
  const span = Math.min(w, h), size = span * area.side
  surface.drawImage(source, (w - size) / 2 + (area.x - .5) * span, (h - size) / 2 + (area.y - .5) * span,
    size, size, 0, 0, 480, 480)
  return surface.getImageData(0, 0, 480, 480)
}

type Sample = { source?: VideoFrame; frame?: ImageData; live: boolean; detail?: ImageData; corners?: boolean; big?: number; look?: Look; tiles?: number; palette?: RGB[] }

self.onmessage = async ({ data: { frame, source, live, detail, corners, big, look, tiles, palette } }: MessageEvent<Sample>) => {
  let elapsed = 0
  if (source) {
    const start = performance.now()
    try {
      frame = crop(source, look)
      elapsed = performance.now() - start
    } catch {
      return self.postMessage({ fallback: true })
    } finally {
      source.close()
    }
  }
  if (!frame) return
  const engine = await ready
  if (corners) return self.postMessage({ full: engine.detectCorner(frame) })
  if (big) {
    const start = performance.now()
    const seen = live && !look?.pair
      ? liveScan.read(engine, frame, big, look ?? {}, start - elapsed)
      : scanBig(engine, frame, big, look ?? {})
    // Live also follows the whole cube, from the same picture.
    let box
    if (tiles) {
      if (reader?.n !== big) reader = new BoxReader(big)
      box = reader.read(frame, seen.full, look ?? {}, start, tiles, palette)
    }
    // The scan asks which of a few cubes this is.
    let fit
    if (look?.rivals) {
      if (fitter?.n !== big) fitter = new PairFitter(big)
      fit = fitter.read(frame, seen.full, look, look.rivals, start)
    }
    return self.postMessage({ full: seen.full, seen, box, fit, crop: elapsed, scan: performance.now() - start })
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
