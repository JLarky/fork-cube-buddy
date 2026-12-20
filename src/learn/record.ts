import type { Screen } from './follow-camera'

const longest = 5 * 60 * 1000
const types = ['video/webm', 'video/mp4']
export const canRecord = () => !!window.MediaRecorder

export function download(data: Blob, name: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(data)
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}

type Place = { address: string; screen: Screen }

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
  ) {
    this.here = from
    const now = new Date()
    const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000)
    this.name = 'cross-' + local.toISOString().slice(0, 19).replaceAll(':', '-')
    const mimeType = types.find((type) => MediaRecorder.isTypeSupported(type))
    this.recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 8_000_000 })
    this.recorder.ondataavailable = ({ data }) => this.chunks.push(data)
    // This also comes when the camera goes away.
    this.recorder.onstop = () => this.save()
    this.recorder.start(1000)
    this.clock = window.setInterval(this.count, 250)
    this.count()
    this.screen(from)
  }

  private time = () => Math.round(performance.now() - this.began) / 1000
  private count = () => {
    const seconds = Math.floor(this.time())
    this.tick(`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`)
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
    download(new Blob(this.chunks, { type }), this.name + (type.includes('mp4') ? '.mp4' : '.webm'))
    download(new Blob([JSON.stringify(notes)], { type: 'application/json' }), this.name + '.json')
    this.tick()
  }
}
