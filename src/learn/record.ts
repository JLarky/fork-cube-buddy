import type { Screen } from './follow-camera'

const longest = 5 * 60 * 1000
const types = ['video/webm', 'video/mp4']
export const videoType = () => types.find((type) => MediaRecorder.isTypeSupported(type))
export const ending = (type: string) => (type.includes('mp4') ? '.mp4' : '.webm')
export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`
// The local time, fit for a file name.
export function nameTime() {
  const now = new Date()
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000)
  return local.toISOString().slice(0, 19).replaceAll(':', '-')
}
export const canRecord = () => !!window.MediaRecorder

export function download(data: Blob, name: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(data)
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}

type Place = { address: string; screen: Screen }

// Keep a separate low-rate copy for big Live. Never change the camera
// track used by the scanner, even when the camera upgrades for a far cube.
function copy(video: HTMLVideoElement) {
  const canvas = document.createElement('canvas')
  if (!canvas.captureStream || !video.videoWidth) return
  const scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight), 720 / Math.min(video.videoWidth, video.videoHeight))
  canvas.width = 2 * Math.round(video.videoWidth * scale / 2)
  canvas.height = 2 * Math.round(video.videoHeight * scale / 2)
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const stream = canvas.captureStream(10)
  const draw = () => {
    if (video.readyState >= 2) ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
  }
  draw()
  const timer = window.setInterval(draw, 100)
  return { stream, close() {
    clearInterval(timer)
    stream.getTracks().forEach(t => t.stop())
  } }
}

// The camera's own picture, and next to it what the lesson showed and saw.
// `log` is asked for at the end, with the time the video began.
export class Recording {
  readonly began = performance.now()
  private recorder: MediaRecorder
  private chunks: Blob[] = []
  private events: object[] = []
  private last = ''
  private here: Place
  private clock: number
  private name: string

  constructor(
    stream: MediaStream,
    private from: Place,
    private tick: (time?: string) => void, // without a time it's over
    private log: (since: number) => object,
    private earlier: object,
    prefix = 'cross',
    video?: HTMLVideoElement,
  ) {
    this.here = from
    this.name = prefix + '-' + nameTime()
    const mp4 = 'video/mp4;codecs=avc1.42E01F'
    let small: ReturnType<typeof copy>
    try {
      small = video && copy(video)
      const mimeType = video && MediaRecorder.isTypeSupported(mp4) ? mp4 : videoType()
      this.recorder = new MediaRecorder(small?.stream ?? stream, { mimeType, videoBitsPerSecond: video ? 2_000_000 : 8_000_000 })
      this.recorder.start(1000)
    } catch (error) {
      small?.close()
      small = undefined
      if (!video) throw error
      this.recorder = new MediaRecorder(stream, { mimeType: videoType(), videoBitsPerSecond: 2_000_000 })
      this.recorder.start(1000)
    }
    this.recorder.ondataavailable = ({ data }) => this.chunks.push(data)
    // This also comes when the camera goes away.
    const ended = () => this.stop()
    if (small) stream.addEventListener('inactive', ended)
    this.recorder.onstop = () => {
      if (small) stream.removeEventListener('inactive', ended)
      small?.close()
      this.save()
    }
    this.clock = window.setInterval(this.count, 250)
    this.count()
    this.screen(from)
  }

  private time = () => Math.round(performance.now() - this.began) / 1000
  private count = () => {
    const seconds = Math.floor(this.time())
    this.tick(clock(seconds))
    if (seconds * 1000 >= longest) this.stop()
  }

  add(event: object) {
    this.events.push({ time: this.time(), ...event })
  }
  screen(place: Place) {
    const { address, screen } = (this.here = place)
    const { phase, hold, target, move, nextMoves, state } = screen
    const event = { address, phase, hold, target, move, nextMoves, state }
    const key = JSON.stringify(event)
    if (key !== this.last) this.add({ screen: event })
    this.last = key
  }
  stop() {
    if (this.recorder.state !== 'inactive') this.recorder.stop()
  }

  private save() {
    clearInterval(this.clock)
    const { address, screen } = this.from
    const type = this.recorder.mimeType
    const notes = {
      state: screen.state,
      hold: screen.hold,
      start: address,
      end: this.here.address,
      seconds: this.time(),
      events: this.events,
      earlier: this.earlier,
      log: this.log(this.began),
    }
    download(new Blob(this.chunks, { type }), this.name + ending(type))
    download(new Blob([JSON.stringify(notes)], { type: 'application/json' }), this.name + '.json')
    this.tick()
  }
}
