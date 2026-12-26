import { Quaternion, Vector3 } from 'three'
import type { RGB } from '../engine'
import { camera, project, rows, standard, visible, type Pose } from './geometry'
import { Eyes } from './eyes'
import type { Name, Reading } from './pipeline'

export function watch(
  video: HTMLVideoElement,
  n: number,
  read: (rows: Reading[], capturedAt?: number) => void,
  selected?: Name[],
  palette?: RGB[],
  lesson?: () => { state?: string; wide: boolean } | undefined,
  gentle?: () => boolean, // leave half of the time to others
  interval?: () => number,
) {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  // One bitmap in flight. Keep its capture clock separate from media time,
  // which the tracker uses for motion in prerecorded video too.
  let capturedAt: number
  let stalled: number | undefined
  let sent = 0,
    rest = 0
  let busy = false,
    done = false,
    previous = -1,
    id = 0
  worker.onmessage = ({ data }) => {
    busy = false
    rest = performance.now() + (gentle?.() ? performance.now() - sent : 0)
    read(data, capturedAt)
    clearTimeout(stalled)
    stalled = window.setTimeout(() => read([]), 600)
  }
  worker.onerror = () => read([])
  const videoFrames = typeof video.requestVideoFrameCallback === 'function'
  function schedule() {
    id = videoFrames ? video.requestVideoFrameCallback(next) : requestAnimationFrame(next)
  }
  async function next(at: number, metadata?: VideoFrameCallbackMetadata) {
    schedule()
    if (busy || performance.now() < rest || video.readyState < 2 || previous === video.currentTime) return
    if (interval && performance.now() - sent < interval()) return
    previous = video.currentTime
    busy = true
    sent = performance.now()
    capturedAt = metadata?.captureTime ?? metadata?.presentationTime ?? at
    try {
      const bitmap = await createImageBitmap(video)
      if (done) bitmap.close()
      else
        worker.postMessage(
          { bitmap, n, at: metadata ? metadata.mediaTime * 1000 : at, selected, palette, ...lesson?.() },
          [bitmap],
        )
    } catch {
      busy = false
      read([])
    }
  }
  schedule()
  return () => {
    done = true
    clearTimeout(stalled)
    if (videoFrames) video.cancelVideoFrameCallback(id)
    else cancelAnimationFrame(id)
    worker.terminate()
  }
}

const opposite = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI)

// The cube as the learner sees it, and from the far side.
export class View {
  private eyes: Eyes
  private target?: [hold: string, pose?: Quaternion]
  private last?: Quaternion

  constructor(readonly rear: boolean) {
    this.eyes = new Eyes(rear)
  }
  // `pose` is what they see, if we know better than to expect the picture.
  lineUp(hold: string, pose?: Quaternion) {
    if (this.last) this.eyes.confirm(hold, this.last, pose)
    else this.target = [hold]
  }
  lost() {
    this.last = undefined
  }
  pair(q: Quaternion, trusted = true, at = performance.now()) {
    if (trusted) {
      this.last = q
      if (this.target) {
        this.lineUp(...this.target)
        this.target = undefined
      }
      this.eyes.update(q, at)
    }
    const near = q.clone()
    if (this.eyes.turn) near.premultiply(this.eyes.turn)
    else if (!this.rear) near.premultiply(opposite)
    return [near, this.eyes.opposite(near)]
  }
}

export function draw(
  ctx: CanvasRenderingContext2D,
  n: number,
  pose: Pose,
  colors?: RGB[],
  wire?: string,
  outer?: number,
) {
  const cam = camera(ctx.canvas.width)
  for (const s of rows({ n, outer })) {
    if (!visible(pose, s)) continue
    const point = (x: number, y: number) => project(pose, s.at((x * 2) / n - 1, (y * 2) / n - 1), cam)
    ctx.strokeStyle = wire ?? '#242830'
    ctx.lineWidth = wire ? 2 : ctx.canvas.width / 120
    ctx.lineJoin = 'round'
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        ctx.beginPath()
        ctx.moveTo(...point(x, y))
        ctx.lineTo(...point(x + 1, y))
        ctx.lineTo(...point(x + 1, y + 1))
        ctx.lineTo(...point(x, y + 1))
        ctx.closePath()
        if (!wire) {
          const rgb = colors?.[(s.face * n + y) * n + x]
          ctx.fillStyle = rgb ? 'rgb(' + rgb.join(',') + ')' : '#9399a1'
          ctx.fill()
        }
        ctx.stroke()
      }
  }
}

const badge = `<svg role="img" aria-label="Camera side" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 7h5l2-3h6l2 3h5v13H2z"/><circle cx="12" cy="13" r="4"/></svg>`

export const pairMarkup = `<div class="pose-pair">${['Your side', 'Far side']
  .map((label) => `<div><canvas width="360" height="360"></canvas><span>${label}${badge}</span></div>`)
  .join('')}</div>`

// Draws something around the cube on "Your side": first what is behind it.
type Around = (
  near: Quaternion,
) => ((ctx: CanvasRenderingContext2D, distance: number, front: boolean) => void) | undefined

export function display(
  pair: HTMLElement,
  n: number,
  row: Reading | undefined,
  view: View,
  colors = row?.colors,
  around?: Around,
) {
  pair.dataset.camera = view.rear ? 'near' : 'far'
  pair.classList.toggle('lost', !row?.q || !!row.dim)
  if (!row?.q || row.dim) view.lost()
  if (!row?.q && pair.dataset.drawn) return
  if (row?.q) pair.dataset.drawn = 'true'
  const near = standard('UF')
  const rotations = row?.q
    ? view.pair(new Quaternion().fromArray(row.q), !row.dim)
    : [near, near.clone().premultiply(opposite)]
  const extra = row?.q && !row.dim ? around?.(rotations[0]) : undefined
  pair.querySelectorAll('canvas').forEach((canvas, i) => {
    const distance = around ? 5.8 : 4.4
    const ctx = canvas.getContext('2d')!
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    if (!i) extra?.(ctx, distance, false)
    draw(ctx, n, { q: rotations[i], t: new Vector3(0, 0, -distance) }, colors, undefined, row?.outer)
    if (!i) extra?.(ctx, distance, true)
  })
}
