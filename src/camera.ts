import type { Corner, Detection, Engine, RGB } from './engine'
import { scanBig, Zoom, type Area, type Seen } from './locate'
import type { BoxView } from './pose/box-reader'
import { PairFitter, type PairFit, type Rivals } from './pose/pair-fit'

export const size = 360
export const liveSize = 480
const maxLiveAge = 300
const large = { width: { ideal: 1920 }, height: { ideal: 1440 } }
const compact = { width: { ideal: 960 }, height: { ideal: 720 } }
const canvas = document.createElement('canvas')
const ctx = canvas.getContext('2d', { willReadFrequently: true })!
const sizeOf = (image: HTMLVideoElement | ImageBitmap) =>
  image instanceof HTMLVideoElement ? [image.videoWidth, image.videoHeight] : [image.width, image.height]
function crop(image: HTMLVideoElement | ImageBitmap, contain = false, side = size, area: Area = { x: 0.5, y: 0.5, side: 1 }) {
  if (canvas.width !== side) canvas.width = canvas.height = side
  const [w, h] = sizeOf(image)
  // Match object-fit:cover in the scanner and big Live (same square as Zoom), contain elsewhere.
  const all = contain ? Math.max(w, h) : Math.min(w, h)
  const s = all * area.side
  ctx.fillStyle = '#171a20'
  ctx.fillRect(0, 0, side, side)
  ctx.drawImage(image, (w - s) / 2 + (area.x - 0.5) * all, (h - s) / 2 + (area.y - 0.5) * all, s, s, 0, 0, side, side)
  return ctx.getImageData(0, 0, side, side)
}

export async function photo(file: File, side = size) {
  const bitmap = await createImageBitmap(file)
  try {
    return crop(bitmap, true, side)
  } finally {
    bitmap.close()
  }
}

// A photo of a big cube: first whole, then closer to the cube.
export async function bigPhoto(file: File, engine: Engine, n: number, pair = false, rivals?: Rivals) {
  const bitmap = await createImageBitmap(file)
  try {
    const zoom = new Zoom(n)
    for (let i = 0; i < 3; i++) {
      const look = { ...zoom.look, pair, rivals }, image = crop(bitmap, true, liveSize, look.area)
      const seen = scanBig(engine, image, n, look)
      if (seen.full.length) {
        // Not every lens is tried at once.
        const fitter = new PairFitter(n), read = () => rivals && fitter.read(image, seen.full, look, rivals, 0)
        return { full: seen.full, fit: read() ?? read() }
      }
      zoom.update(seen, Math.max(...sizeOf(bitmap)))
      if (!zoom.look.area) break
    }
    return { full: [] }
  } finally {
    bitmap.close()
  }
}

// Facing mode is optional, especially for built-in laptop cameras and when
// selecting a device by ID. Don't inherit the previous camera's facing.
function cameraFacing(label: string, fallback: string) {
  if (/\b(front|selfie|facetime|macbook|integrated camera)/i.test(label)) return 'user'
  if (/\b(back|rear|environment|rückkamera)/i.test(label)) return 'environment'
  return fallback
}

// Is this camera on the back of a phone? Laptops often don't say.
export function isRear(track?: MediaStreamTrack) {
  const fallback = /Android|iPhone|iPad/.test(navigator.userAgent) ? localStorage.facing : 'user'
  return (track?.getSettings().facingMode || cameraFacing(track?.label ?? '', fallback)) === 'environment'
}

// Milliseconds on the capture clock. Wait includes worker dispatch and return.
export type ScanTiming = {
  at: number; crop: number; wait: number; scan: number; age: number
  dropped?: 'screen' | 'camera'; facingMode: string; width: number; height: number; zoom: boolean
}

// A 2x2 is read one corner at a time (Corner) instead of whole sides.
export class Camera<T extends Detection | Corner = Detection> {
  private video = document.createElement('video')
  private mirrorButton?: HTMLButtonElement
  private mirrorKey?: string
  stream?: MediaStream
  private worker?: Worker
  private cancelFrames?: () => void
  private request = 0
  private facing = localStorage.facing || 'environment'
  private device = localStorage.device || ''
  private latest: T[] = []
  private latestAt = 0
  zoom?: Zoom
  pair = false
  rivals?: Rivals // the cubes that fit, to compare with the picture
  timing?: (sample: ScanTiming) => void
  tiles?: () => number // milliseconds to look for single tiles, 0 for none
  palette?: RGB[]

  constructor(
    private preview: (
      detections: T[],
      snapshot: boolean,
      capturedAt: number,
      detail?: T[],
      box?: BoxView,
      fit?: PairFit,
    ) => void,
    private devices: (inputs: MediaDeviceInfo[], current: string) => void,
    private failed: () => void,
    // A Live turn supplies a unique token. Outside a turn only show video.
    private liveTurn?: () => object | undefined,
    private corners = false,
    // A big cube (5x5, 7x7) is read side by side like a 3x3. Its tiles are
    // small: take the larger crop, and zoom in on a cube further away.
    private big = 0,
    // Only film, with sound if there is a microphone. Nothing is read.
    private film = false,
  ) {
    if (big) this.zoom = new Zoom(big, undefined, !!liveTurn)
    this.video.playsInline = true
    this.video.muted = true
  }
  // Live mode replaces its controls between turns but keeps the same stream.
  // Mirror the display only: the detector must see the cube's real handedness.
  attach(feed: Element, button: HTMLButtonElement) {
    feed.prepend(this.video)
    this.mirrorButton = button
    button.onclick = () => {
      if (!this.mirrorKey) return
      const mirrored = !feed.classList.contains('mirrored')
      localStorage.setItem(this.mirrorKey, String(mirrored))
      this.updateMirror()
    }
    this.updateMirror()
  }
  private updateMirror() {
    const button = this.mirrorButton
    if (!button) return
    button.disabled = !this.mirrorKey
    const preference = this.mirrorKey && localStorage.getItem(this.mirrorKey)
    const mirrored = preference == null ? this.facing === 'user' : preference === 'true'
    this.video.parentElement?.classList.toggle('mirrored', mirrored)
    button.setAttribute('aria-pressed', String(mirrored))
  }
  take() {
    this.preview(this.latest, true, this.latestAt)
  }
  flip() {
    return this.start('', this.facing === 'environment' ? 'user' : 'environment')
  }
  async start(device = this.device, facing = this.facing) {
    this.stopVideo()
    const id = this.request
    const fail = () => {
      if (id !== this.request) return
      this.stopVideo()
      this.failed()
    }
    try {
      const video = device ? { deviceId: { exact: device } } : { facingMode: { ideal: facing } }
      // A 7x7 across a third of a 720px square still has 30px inner tiles.
      const phone = this.liveTurn && /Android|iPhone|iPad/.test(navigator.userAgent)
      const sharpest = this.film ? { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } }
        : this.big ? phone ? compact : large : { width: { ideal: 1280 }, height: { ideal: 960 } }
      const open = (audio: boolean) => navigator.mediaDevices.getUserMedia({ video: { ...video, ...sharpest }, audio })
      const stream = await open(this.film).catch((e) => {
        // The microphone is missing or refused: the picture alone will do.
        if (!this.film || id !== this.request || e?.name === 'OverconstrainedError') throw e
        return open(false)
      })
      if (id !== this.request) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      this.stream = stream
      const track = stream.getVideoTracks()[0]
      if (track.readyState === 'ended') return fail()
      track.onended = fail
      stream.addEventListener('inactive', fail)
      this.video.srcObject = stream
      await this.video.play()
      if (id !== this.request) return
      const settings = track.getSettings()
      const fallback = device && device !== this.device ? 'environment' : facing
      this.facing = localStorage.facing = settings.facingMode || cameraFacing(track.label, fallback)
      this.device = localStorage.device = settings.deviceId || device
      this.mirrorKey = `mirror:${this.device || this.facing}`
      this.updateMirror()
      if (!this.film) this.capture(id, fail, sharpest === compact ? track : undefined)
      const devices = await navigator.mediaDevices.enumerateDevices().catch(() => [])
      if (id === this.request)
        this.devices(
          devices.filter((d) => d.kind === 'videoinput'),
          this.device,
        )
    } catch (e) {
      if (id !== this.request) return
      if (device && e instanceof DOMException && e.name === 'OverconstrainedError') {
        void this.start('', facing)
      } else fail()
    }
  }
  private capture(id: number, fail: () => void, compactTrack?: MediaStreamTrack) {
    let distant = 0
    const video = this.video
    const worker = new Worker(new URL('./scan-worker.ts', import.meta.url), { type: 'module' })
    this.worker = worker
    const live = !!this.liveTurn
    let turn: object | undefined
    let busy = false
    let capturedAt = -Infinity
    let lastFrame = -1, cropped = 0
    let transferVideo = live && !!this.big && typeof VideoFrame !== 'undefined' && typeof OffscreenCanvas !== 'undefined'
    worker.onerror = fail
    worker.onmessage = ({ data }: MessageEvent<{ full: T[]; detail?: T[]; seen?: Seen; box?: BoxView; fit?: PairFit; scan?: number; crop?: number; fallback?: boolean }>) => {
      busy = false
      if (data.fallback) {
        transferVideo = false
        return
      }
      cropped += data.crop ?? 0
      // A seek or preview can replace the turn while the worker is busy.
      const dropped = id !== this.request ? 'camera' : turn !== this.liveTurn?.() ? 'screen' : undefined
      const age = performance.now() - capturedAt, scan = data.scan ?? 0
      this.timing?.({ at: capturedAt, crop: cropped, wait: Math.max(0, age - cropped - scan), scan, age, dropped,
        facingMode: this.facing, width: video.videoWidth, height: video.videoHeight, zoom: !!this.zoom?.look.area })
      if (dropped || live && !this.big && age > maxLiveAge) return
      // Looking near and far in turn, keep a side for Capture a little longer.
      if (data.full.length || !this.zoom || capturedAt - this.latestAt > 400) {
        this.latest = data.full
        this.latestAt = capturedAt
      }
      if (data.seen && this.zoom) {
        // A crop around the first face may cut off its neighbor. Go
        // back to the whole picture instead of repeating that crop.
        if (this.pair && this.zoom.look.area && data.full.length < 2 && !data.fit) this.zoom.look = {}
        else this.zoom.update(data.seen, Math.min(video.videoWidth, video.videoHeight))
      }
      if (compactTrack && this.zoom) {
        distant = this.zoom.cube === 'far' ? distant + 1 : 0
        if (distant >= 3) {
          // Upgrade once per stream. Reconfiguring repeatedly stalls capture.
          void compactTrack.applyConstraints?.(large).catch(() => {})
          compactTrack = undefined
        }
      }
      this.preview(data.full, false, capturedAt, data.detail, data.box, data.fit)
    }
    const sample = (frameId = video.currentTime) => {
      if (id !== this.request || busy || video.readyState < 2 || !video.videoWidth) return
      const now = performance.now()
      turn = this.liveTurn?.()
      if (this.pair && frameId === lastFrame) return
      if (live && (!turn || frameId === lastFrame || now - capturedAt < 80)) return
      busy = true
      capturedAt = now
      lastFrame = frameId
      try {
        const { corners, big, palette } = this
        const look = this.pair ? { ...this.zoom?.look, pair: true, rivals: this.rivals } : this.zoom?.look
        const tiles = big ? this.tiles?.() : undefined
        if (transferVideo) {
          let source: VideoFrame | undefined
          try {
            source = new VideoFrame(video)
            cropped = performance.now() - capturedAt
            worker.postMessage({ source, live, big, look, tiles, palette }, [source])
            return
          } catch {
            source?.close()
            transferVideo = false
          }
        }
        const frame = crop(video, live && !big, live || corners || big ? liveSize : size, look?.area)
        // For small cubes, also sample the middle half at camera resolution.
        // Both views come from one frame and leave the video element alone.
        const detail = live && !corners && !big ? crop(video, true, liveSize, { x: 0.5, y: 0.5, side: 0.5 }) : undefined
        const transfer = [frame.data.buffer]
        if (detail) transfer.push(detail.data.buffer)
        cropped = performance.now() - capturedAt
        worker.postMessage({ frame, live, detail, corners, big, look, tiles, palette }, transfer)
      } catch {
        fail()
      }
    }
    if (live && typeof video.requestVideoFrameCallback === 'function') {
      const next: VideoFrameRequestCallback = (now, frame) => {
        if (id !== this.request) return
        handle = video.requestVideoFrameCallback(next)
        if (now - frame.presentationTime > maxLiveAge) return
        // WebKit can report mediaTime = 0 for every MediaStream frame.
        sample(frame.presentedFrames)
      }
      let handle = video.requestVideoFrameCallback(next)
      this.cancelFrames = () => video.cancelVideoFrameCallback(handle)
    } else {
      const timer = window.setInterval(
        () => {
          if (live || this.pair) sample(video.getVideoPlaybackQuality?.().totalVideoFrames || video.currentTime)
          else sample()
        },
        live ? 90 : 66,
      )
      this.cancelFrames = () => clearInterval(timer)
    }
  }
  private stopVideo() {
    this.request++
    this.latest = []
    this.latestAt = 0
    this.cancelFrames?.()
    this.cancelFrames = undefined
    this.worker?.terminate()
    this.worker = undefined
    this.stream?.getTracks().forEach((t) => t.stop())
    this.stream = undefined
    this.video.srcObject = null
    this.mirrorKey = undefined
    this.updateMirror()
  }
  dispose() {
    this.stopVideo()
  }
}
