import type { Detection } from './engine'

export const size = 360
const canvas = document.createElement('canvas')
canvas.width = canvas.height = size
const ctx = canvas.getContext('2d', { willReadFrequently: true })!
function crop(image: HTMLVideoElement | ImageBitmap) {
  const w = image instanceof HTMLVideoElement ? image.videoWidth : image.width
  const h = image instanceof HTMLVideoElement ? image.videoHeight : image.height
  // The live preview is object-fit:cover. For imported photos keep the full
  // image so a cube near the edge isn't sliced off by a square crop.
  const s = image instanceof HTMLVideoElement ? Math.min(w, h) : Math.max(w, h)
  ctx.fillStyle = '#171a20'
  ctx.fillRect(0, 0, size, size)
  ctx.drawImage(image, (w - s) / 2, (h - s) / 2, s, s, 0, 0, size, size)
  return ctx.getImageData(0, 0, size, size)
}

export async function photo(file: File) {
  const bitmap = await createImageBitmap(file)
  try {
    return crop(bitmap)
  } finally {
    bitmap.close()
  }
}

export class Camera {
  readonly video = document.createElement('video')
  private stream?: MediaStream
  private worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  private timer = 0
  private request = 0
  private busy = false
  private facing = localStorage.facing || 'environment'
  private device = localStorage.device || ''
  private latest: Detection[] = []
  private initialized = false

  constructor(
    private preview: (detections: Detection[], snapshot: boolean) => void,
    private devices: (inputs: MediaDeviceInfo[], current: string) => void,
    private failed: () => void,
  ) {
    this.video.playsInline = true
    this.video.muted = true
    this.worker.onerror = () => this.failed()
    this.worker.onmessage = ({ data }: MessageEvent<Detection[]>) => {
      this.busy = false
      if (!this.initialized) return
      this.latest = data
      this.preview(data, false)
    }
  }
  take() {
    this.preview(this.latest, true)
  }
  flip() {
    return this.start('', this.facing === 'environment' ? 'user' : 'environment')
  }
  async start(device = this.device, facing = this.facing) {
    this.stopVideo()
    const id = this.request
    try {
      const video = device ? { deviceId: { exact: device } } : { facingMode: { ideal: facing } }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { ...video, width: { ideal: 1280 }, height: { ideal: 960 } },
        audio: false,
      })
      if (id !== this.request) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      this.stream = stream
      this.video.srcObject = stream
      await this.video.play()
      if (id !== this.request) return
      const settings = stream.getVideoTracks()[0].getSettings()
      this.facing = localStorage.facing = settings.facingMode || facing
      this.device = localStorage.device = settings.deviceId || ''
      this.initialized = true
      this.timer = window.setInterval(() => {
        if (this.busy || this.video.readyState < 2 || !this.video.videoWidth) return
        this.busy = true
        const frame = crop(this.video)
        this.worker.postMessage(frame, [frame.data.buffer])
      }, 66)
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
      } else this.failed()
    }
  }
  private stopVideo() {
    this.request++
    this.initialized = false
    this.latest = []
    clearInterval(this.timer)
    this.stream?.getTracks().forEach((t) => t.stop())
    this.video.srcObject = null
  }
  dispose() {
    this.stopVideo()
    this.worker.terminate()
  }
}
