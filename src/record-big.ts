import { keepAwake } from './awake'
import { Camera } from './camera'
import { canRecord, clock, download, ending, nameTime, videoType } from './learn/record'
import { $, back, btn, icon, mirrorTool, next, t, tool } from './ui'

// Film how somebody solves a 5x5 or 7x7, with sound, to learn their way from
// it. Every part of the solve gets its own video, and one file of notes says
// where the cube began and which video is which.

const longest = 5 * 60 // seconds in one file
const overlap = 300 // ms that two files share, so that no turn is lost
const parts = ['centers', 'edges', '3x3'] as const
type Part = (typeof parts)[number]
const partName = (part: Part) =>
  part === 'centers' ? t('Centers', 'Mitten') : part === 'edges' ? t('Edges', 'Kanten') : t('3x3 part', '3x3-Teil')

// `turns` as the learner made them, beginning in `hold`: top and front.
export type Origin = { from: 'scan' | 'entered' | 'shuffle'; turns?: string; hold?: string }
export const recordButton = (action: string) =>
  canRecord() ? btn(action, t('Record my solve', 'Meine Lösung aufnehmen'), 'Video') : ''

type Saved = { name: string; data: Blob; seconds?: number }
type Piece = { part: Part; recorder: MediaRecorder; start: number; end?: number; file?: string; over?: boolean }

// The files of the last recording, in case the browser blocked a download.
let kept: Saved[] = []

// All times are seconds since the recording began.
class Film {
  private began = performance.now()
  private date = new Date().toISOString()
  private name: string
  private pieces: Piece[] = []
  private files: Saved[] = []
  private stopped = false
  private pressed = 0
  part = 0

  constructor(
    private stream: MediaStream,
    private n: number,
    private notes: object,
    private done: (saved: boolean) => void,
  ) {
    this.name = `solve-${n}x${n}-${nameTime()}`
    this.open()
    kept = this.files
  }
  get time() {
    return Math.round(performance.now() - this.began) / 1000
  }
  private get current() {
    return this.pieces.at(-1)
  }
  // Start the next file before the last one ends.
  private open() {
    const before = this.current
    const live = this.stream.getTracks().filter((track) => track.readyState === 'live')
    const recorder = new MediaRecorder(new MediaStream(live), { mimeType: videoType(), videoBitsPerSecond: 4_000_000 })
    const piece: Piece = { part: parts[this.part], recorder, start: this.time }
    const number = this.pieces.length + 1
    const chunks: Blob[] = []
    recorder.ondataavailable = ({ data }) => chunks.push(data)
    // This comes late, after the first pictures. The video begins with start().
    recorder.onstart = () => {
      if (before) setTimeout(() => this.close(before), overlap)
    }
    recorder.onstop = () => {
      piece.over = true
      piece.end ??= this.time
      const type = recorder.mimeType
      const data = new Blob(chunks, { type })
      if (data.size) {
        piece.file = `${this.name}-${number}-${piece.part}${ending(type)}`
        this.save({ name: piece.file, data, seconds: piece.end - piece.start })
      }
      // The camera went away.
      if (piece === this.current) this.stop()
      this.finish()
    }
    piece.start = this.time
    recorder.start(1000)
    this.pieces.push(piece)
  }
  private close(piece: Piece) {
    if (piece.recorder.state === 'inactive') return
    piece.end = this.time
    piece.recorder.stop()
  }
  private save(file: Saved) {
    this.files.push(file)
    download(file.data, file.name)
  }
  private split() {
    try {
      this.open()
    } catch {
      // Some browsers cannot run overlapping recorders. Save the
      // current part instead of waiting for a file that never started.
      this.stop()
    }
  }
  // Split a long part, so that no file gets too long.
  tick() {
    if (!this.stopped && this.time - this.current!.start >= longest) this.split()
  }
  next() {
    // Pressed twice. The camera may need longer, so don't ask the file.
    if (this.stopped || this.time - this.pressed < 1) return
    this.pressed = this.time
    if (this.part === parts.length - 1) return this.stop()
    this.part++
    this.split()
  }
  stop() {
    if (this.stopped) return
    this.stopped = true
    this.pieces.forEach((piece) => this.close(piece))
  }
  private finish() {
    if (!this.stopped || this.pieces.some((piece) => !piece.over)) return
    const notes = {
      size: this.n,
      ...this.notes,
      date: this.date,
      seconds: Math.max(...this.pieces.map((piece) => piece.end!)),
      parts: this.pieces.filter((piece) => piece.file).map(({ part, file, start, end }) => ({ part, file, start, end })),
      // The name of the script changes with every build.
      app: new URL(import.meta.url).pathname.split('/').at(-1),
    }
    this.save({ name: `${this.name}.json`, data: new Blob([JSON.stringify(notes, null, 1)], { type: 'application/json' }) })
    this.done(notes.parts.length > 0)
  }
}

const warn = (e: Event) => e.preventDefault()

export class FilmScreen {
  private camera: Camera
  private film?: Film
  private state: 'starting' | 'unavailable' | 'ready' | 'failed' | 'recording' | 'saved' = 'starting'
  private asking = false
  private lost = false // the camera went away while recording
  private closed = false
  private devices: MediaDeviceInfo[] = []
  private device = ''
  private timer = 0
  private sleep = keepAwake()

  constructor(
    private n: number,
    private cube: string,
    private origin: Origin,
    private leave: () => void,
  ) {
    this.camera = new Camera(
      () => {},
      (devices, current) => {
        this.devices = devices
        this.device = current
        this.state = 'ready'
        this.update()
      },
      () => {
        this.lost = this.state === 'recording'
        if (this.lost) return this.film!.stop()
        this.state = 'failed'
        this.update()
      },
      undefined,
      false,
      0,
      true,
    )
    void this.camera.start()
  }
  private get sound() {
    return !!this.camera.stream?.getAudioTracks().length
  }
  private get video() {
    return $<HTMLVideoElement>('.film .feed video')
  }

  // The camera and the cube stay as they are while update() changes the rest.
  draw() {
    const place = $<HTMLElement>('main')
    place.innerHTML = `<section class="work film">${back('film-back')}
      <div class="film-camera"><div class="feed"><div class="film-sign" hidden><i></i>${t('Recording', 'Aufnahme')} <time></time></div></div>
        <div class="row camera-tools"><span class="film-choice">${tool('flip', t('Switch camera', 'Kamera wechseln'), 'SwitchCamera')}</span>${mirrorTool()}</div>
        <select hidden id="cameras" aria-label="${t('Choose camera', 'Kamera wählen')}"></select></div>
      <div class="film-side"><div class="film-text"></div>
        <figure><div class="stage"><div id="model"></div></div><figcaption>${t('Your cube at the start', 'Dein Würfel am Anfang')}</figcaption></figure>
        <small>${icon('LockKeyhole', 15)}${t('Everything stays on this device. Nothing is uploaded.', 'Alles bleibt auf diesem Gerät. Nichts wird hochgeladen.')}</small></div></section>`
    this.camera.attach($('.film .feed'), $<HTMLButtonElement>('.film [data-action=mirror]'))
    const { video } = this
    // Show all that is filmed, in the shape the camera has.
    const shape = () => {
      if (!this.closed && video.videoWidth) $('.film .feed').style.setProperty('--shape', String(video.videoWidth / video.videoHeight))
    }
    video.onresize = shape
    shape()
    // Moving it to the new page has paused it.
    if (video.srcObject) void video.play().catch(() => {})
    this.update()
  }

  private update() {
    if (this.closed) return
    const { state, n } = this
    const recording = state === 'recording'
    $('.film').dataset.state = state
    $('.film-sign').hidden = !recording
    $('.film-choice').hidden = state !== 'ready'
    const picker = $<HTMLSelectElement>('.film #cameras')
    picker.hidden = state !== 'ready' || this.devices.length < 2
    picker.replaceChildren(
      ...this.devices.map(
        (d, i) => new Option(d.label || `${t('Camera', 'Kamera')} ${i + 1}`, d.deviceId, false, d.deviceId === this.device),
      ),
    )
    picker.onchange = () => this.restart(() => this.camera.start(picker.value))
    this.count()
    const how = `<p>${t('Say what you’re looking for and why. Pause briefly after each group of turns.', 'Sag, wonach du suchst und warum. Mach nach jeder Zuggruppe eine kurze Pause.')}</p>`
    const silent =
      (state === 'ready' || recording) && !this.sound
        ? `<p class="film-silent" role="status">${icon('MicOff', 18)} ${t('No microphone: recording without sound.', 'Kein Mikrofon: Aufnahme ohne Ton.')}</p>`
        : ''
    const steps = (now: number) =>
      `<ol class="film-parts">${parts.map((part, i) => `<li class="${i < now ? 'past' : i === now ? 'now' : ''}" ${i === now ? 'aria-current="step"' : ''}>${i < now ? icon('Check', 15) : `${i + 1}`} ${partName(part)}</li>`).join('')}</ol>`
    let text = ''
    if (state === 'saved') {
      text = `<h2 role="status">${t('Saved!', 'Gespeichert!')}</h2>
        ${this.lost ? `<p>${t('The camera stopped. Everything up to then is saved.', 'Die Kamera ist ausgegangen. Alles bis dahin ist gespeichert.')}</p>` : ''}
        <p>${t('The files are in your downloads. Is one missing? Get it here.', 'Die Dateien sind in deinen Downloads. Fehlt eine? Hier bekommst du sie.')}</p>
        ${files()}${next('film-back', t('Done', 'Fertig'))}`
    } else if (recording && this.asking) {
      text = `<h2 role="status">${t('Stop recording?', 'Aufnahme beenden?')}</h2>
        <p>${t('It is still running. If you stop, everything so far is saved.', 'Sie läuft noch. Wenn du aufhörst, wird alles bis jetzt gespeichert.')}</p>
        ${next('film-keep', t('Keep recording', 'Weiter aufnehmen'))}${btn('film-stop', t('Stop and save', 'Beenden und speichern'), 'Square')}`
    } else if (recording) {
      const name = partName(parts[this.film!.part])
      const touch = matchMedia('(pointer: coarse)').matches
      text = `${steps(this.film!.part)}<h2 role="status">${name}</h2>${how}
        <p class="film-end">${t(`${name} done?`, `${name} fertig?`)} <b>${
          touch
            ? t('Show all six sides, then tap the button.', 'Zeig alle sechs Seiten, dann tipp auf den Knopf.')
            : t('Show all six sides, then press Space.', 'Zeig alle sechs Seiten, dann drück die Leertaste.')
        }</b></p>${silent}
        ${next('film-next', this.film!.part === parts.length - 1 ? t('Finish', 'Fertig') : t(`Next: ${partName(parts[this.film!.part + 1])}`, `Weiter: ${partName(parts[this.film!.part + 1])}`))}
        ${btn('film-stop', t('Stop', 'Beenden'), 'Square')}`
    } else if (state === 'unavailable') {
      text = `<h2 role="status">${t('Recording failed.', 'Aufnahme fehlgeschlagen.')}</h2>
        ${next('film-back', t('Back', 'Zurück'))}`
    } else if (state === 'failed') {
      text = `<h2 role="status">${t('I can’t open the camera.', 'Ich kann die Kamera nicht öffnen.')}</h2>
        <p>${t('Allow the camera for this page, then try again.', 'Erlaub dieser Seite die Kamera und versuch es noch mal.')}</p>
        ${btn('film-retry', t('Try again', 'Noch mal'), 'RotateCcw', 'primary')}`
    } else {
      text = `<h2>${t(`Record your ${n}×${n} solve`, `Nimm deine ${n}×${n}-Lösung auf`)}</h2>${steps(-1)}${how}${silent}
        ${btn('film-start', state === 'starting' ? t('Starting camera…', 'Kamera startet…') : t('Start recording', 'Aufnahme starten'), 'Video', 'primary', state === 'starting')}
        ${kept.length ? `<details><summary>${t('Files of your last recording', 'Dateien deiner letzten Aufnahme')}</summary>${files()}</details>` : ''}`
    }
    $('.film-text').innerHTML = text
  }
  private count() {
    if (this.state === 'recording') $('.film-sign time').textContent = clock(this.film!.time)
  }

  private restart(open: () => Promise<void>) {
    this.state = 'starting'
    this.update()
    void open()
  }
  private start() {
    const { stream } = this.camera
    if (this.state !== 'ready' || !stream) return
    const { videoWidth: width, videoHeight: height } = this.video
    const notes = { state: this.cube, ...this.origin, video: { width, height }, sound: this.sound }
    try {
      this.film = new Film(stream, this.n, notes, saved => {
        this.rest()
        this.state = saved ? 'saved' : 'unavailable'
        this.update()
      })
    } catch {
      this.rest()
      this.state = 'unavailable'
      return this.update()
    }
    this.state = 'recording'
    addEventListener('beforeunload', warn)
    this.timer = window.setInterval(() => {
      this.film!.tick()
      this.count()
    }, 250)
    this.update()
  }
  // Nothing left to film.
  private rest() {
    clearInterval(this.timer)
    removeEventListener('beforeunload', warn)
    this.camera.dispose()
    this.sleep()
  }
  // Leaving in any way saves what is there.
  dispose() {
    this.closed = true
    this.film?.stop()
    this.rest()
  }

  action(a: string) {
    if (a.startsWith('film-file-')) {
      const file = kept[Number(a.slice(10))]
      return download(file.data, file.name)
    }
    if (a === 'film-back' && this.state !== 'recording') return this.leave()
    if (a === 'film-start') return this.start()
    if (a === 'film-retry') return this.restart(() => this.camera.start())
    if (a === 'flip' && this.state === 'ready') return this.restart(() => this.camera.flip())
    if (a === 'film-stop') return this.film?.stop()
    if (a === 'film-next') this.film?.next()
    else if (a === 'film-back') this.asking = !this.asking
    else if (a === 'film-keep') this.asking = false
    else return
    this.update()
  }
}

const files = () =>
  `<div class="film-files">${kept
    .map(({ name, data, seconds }, i) => {
      const size = data.size < 1e6 ? `${Math.ceil(data.size / 1000)} kB` : `${(data.size / 1e6).toFixed(1)} MB`
      return btn(`film-file-${i}`, `<span>${name}</span><small>${seconds ? `${clock(seconds)} · ` : ''}${size}</small>`, 'Download')
    })
    .join('')}</div>`
