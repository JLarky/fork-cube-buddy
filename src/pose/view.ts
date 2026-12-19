import { Quaternion, Vector3 } from 'three'
import type { RGB } from '../engine'
import { camera, project, sides, standard, visible, type Pose } from './geometry'
import type { Name, Reading } from './pipeline'

export function watch(
  video: HTMLVideoElement,
  n: number,
  read: (rows: Reading[]) => void,
  selected?: Name[],
  palette?: RGB[],
) {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  let stalled: number | undefined
  let busy = false,
    done = false,
    previous = -1,
    id = 0
  worker.onmessage = ({ data }) => {
    busy = false
    read(data)
    clearTimeout(stalled)
    stalled = window.setTimeout(() => read([]), 600)
  }
  worker.onerror = () => read([])
  const videoFrames = typeof video.requestVideoFrameCallback === 'function'
  function schedule() {
    id = videoFrames ? video.requestVideoFrameCallback(next) : requestAnimationFrame(next)
  }
  async function next(at: number) {
    schedule()
    if (busy || video.readyState < 2 || previous === video.currentTime) return
    previous = video.currentTime
    busy = true
    try {
      const bitmap = await createImageBitmap(video)
      if (done) bitmap.close()
      else worker.postMessage({ bitmap, n, at, selected, palette }, [bitmap])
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

export class View {
  private offset?: Quaternion
  private target?: string
  private last?: Quaternion
  constructor(private rear: boolean) {}
  lineUp(hold: string) {
    if (this.last) this.offset = standard(hold).multiply(this.last.clone().invert())
    else this.target = hold
  }
  lost() {
    this.last = undefined
  }
  rotation(q: Quaternion, raw = false) {
    this.last = q
    if (this.target) {
      this.lineUp(this.target)
      this.target = undefined
    }
    const offset = this.offset ?? new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), this.rear ? 0 : Math.PI)
    return raw ? q : q.clone().premultiply(offset)
  }
}

export function draw(ctx: CanvasRenderingContext2D, n: number, pose: Pose, colors?: RGB[], wire?: string) {
  const cam = camera(ctx.canvas.width)
  for (const s of sides) {
    if (!visible(pose, s)) continue
    const point = (x: number, y: number) => project(pose, s.at((x * 2) / n - 1, (y * 2) / n - 1), cam)
    ctx.strokeStyle = wire ?? '#242830'
    ctx.lineWidth = wire ? 2 : 3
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

export function display(
  canvas: HTMLCanvasElement,
  n: number,
  row: Reading | undefined,
  view: View,
  raw = false,
  colors = row?.colors,
) {
  canvas.style.opacity = row?.q ? '1' : '.35'
  if (!row?.q) view.lost()
  if (!row?.q && canvas.dataset.drawn) return
  if (row?.q) canvas.dataset.drawn = 'true'
  const ctx = canvas.getContext('2d')!
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  const q = row?.q ? view.rotation(new Quaternion().fromArray(row.q), raw) : standard('UF')
  draw(ctx, n, { q, t: new Vector3(0, 0, -4.4) }, colors)
}
