import { Quaternion, Vector3 } from 'three'
import { standard } from './geometry'
import { names, type Name, type Reading } from './pipeline'
import { display, draw, View, watch } from './view'
import './pose.css'

const inks = ['#38e8ff', '#ff80cb', '#fada41']
export class PosePage {
  private stream?: MediaStream
  private stop?: () => void
  private root!: HTMLElement
  private rear = /Android|iPhone|iPad/.test(navigator.userAgent)
  private views = new Map<Name, View>()
  private rates = new Map<Name, number[]>()
  private generation = 0
  private raw = false
  private recorder?: MediaRecorder
  constructor(private n: number) {}
  get page() {
    return 'pose/' + this.n
  }
  snapshot() {
    return new PosePage(this.n)
  }
  dispose() {
    this.generation++
    this.stop?.()
    if (this.recorder?.state === 'recording') this.recorder.stop()
    this.stream?.getTracks().forEach((t) => t.stop())
    this.stream = undefined
  }
  mount(main: HTMLElement) {
    if (this.root?.isConnected && main.contains(this.root)) return
    main.innerHTML = `<section class="pose-lab">
      <nav aria-label="Pose lab"><strong>Pose lab</strong>
      ${[3, 5, 7].map((n) => `<a href="#pose/${n}" aria-current="${n === this.n}">${n}×${n}</a>`).join('')}</nav>
      <div class="pose-tools">
      <button data-action="pose-start">Restart camera</button>
      <button data-action="pose-flip">Flip camera</button>
      <button data-action="pose-mirror">Mirror</button>
      <button data-action="pose-record" disabled>Record 10 s</button>
      <button data-action="pose-view">My view</button>
      <button data-action="pose-align">Line up</button></div>
      <p role="status">Starting camera…</p>
      <div class="pose-camera"><video autoplay muted playsinline></video><canvas width="480" height="480"></canvas></div>
      <div class="pose-cards">${names
        .map(
          (name, i) => `<article class="pose-${name}">
      <label><input type="checkbox" checked style="accent-color:${inks[i]}"> ${name}</label>
      <canvas width="420" height="420"></canvas><output>0/s · 0 ms · lost</output></article>`,
        )
        .join('')}</div></section>`
    this.root = main.querySelector('.pose-lab')!
    this.render([])
    void this.start()
  }
  private render(rows: Reading[]) {
    const ctx = this.root.querySelector('canvas')!.getContext('2d')!
    ctx.clearRect(0, 0, 480, 480)
    const lost = !rows.find((r) => r.name === 'Edges')?.q
    if (lost) {
      ctx.save()
      ctx.globalAlpha = 0.48
      ctx.setLineDash([7, 5])
      draw(ctx, 1, { q: standard('UF'), t: new Vector3(0, 0, -7.6) }, undefined, '#ffffff')
      ctx.restore()
    }
    if (this.stream) {
      const status = this.root.querySelector('[role=status]')!
      const message = lost
        ? 'Hold your cube here to start. Show two centers.'
        : 'For Line up, hold white up and green in front.'
      if (status.textContent !== message) status.textContent = message
    }
    names.forEach((name, i) => {
      const card = this.root.querySelector('.pose-' + name)!
      const row = rows.find((r) => r.name === name)
      const now = performance.now()
      const times = (this.rates.get(name) ?? []).filter((t) => now - t < 1000)
      if (row?.q) times.push(now)
      this.rates.set(name, times)
      card.querySelector('output')!.textContent =
        times.length + '/s · ' + (row?.ms ?? 0).toFixed(1) + ' ms · ' + (row?.q ? 'tracking' : 'lost')
      display(card.querySelector('canvas')!, this.n, row, this.views.get(name) ?? new View(true), this.raw)
      if (row?.q && row.t && card.querySelector('input')!.checked)
        draw(
          ctx,
          this.n,
          { q: new Quaternion().fromArray(row.q), t: new Vector3().fromArray(row.t) },
          undefined,
          inks[i],
        )
    })
  }
  private async start() {
    this.dispose()
    const gen = this.generation
    const status = this.root.querySelector('[role=status]')!
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 960 }, facingMode: this.rear ? 'environment' : 'user' },
      })
      if (gen !== this.generation) return stream.getTracks().forEach((t) => t.stop())
      this.stream = stream
      const video = this.root.querySelector('video')!
      video.srcObject = stream
      await video.play()
      if (gen !== this.generation) return
      const facing = stream.getVideoTracks()[0].getSettings().facingMode
      if (facing) this.rear = facing === 'environment'
      this.root.querySelector('.pose-camera')!.classList.toggle('pose-mirrored', !this.rear)
      for (const name of names) this.views.set(name, new View(this.rear))
      this.stop = watch(video, this.n, (rows) => this.render(rows))
      this.root.querySelector<HTMLButtonElement>('[data-action=pose-record]')!.disabled = !window.MediaRecorder
      this.render([])
    } catch {
      status.textContent = 'Camera unavailable. Check camera access and try again.'
    }
  }
  action(action: string) {
    if (action === 'pose-flip') this.rear = !this.rear
    if (action === 'pose-flip' || action === 'pose-start') return void this.start()
    if (action === 'pose-mirror') this.root.querySelector('.pose-camera')!.classList.toggle('pose-mirrored')
    if (action === 'pose-view') {
      this.raw = !this.raw
      this.root.querySelector('[data-action=pose-view]')!.textContent = this.raw ? 'Camera view' : 'My view'
    }
    if (action === 'pose-align') {
      this.views.forEach((v) => v.lineUp('UF'))
      this.raw = false
      this.root.querySelector('[data-action=pose-view]')!.textContent = 'My view'
    }
    if (action === 'pose-record' && this.stream) {
      const recorder = (this.recorder = new MediaRecorder(this.stream))
      const button = this.root.querySelector<HTMLButtonElement>('[data-action=pose-record]')!
      const chunks: Blob[] = []
      recorder.ondataavailable = (e) => chunks.push(e.data)
      recorder.onstop = () => {
        const a = document.createElement('a')
        a.href = URL.createObjectURL(new Blob(chunks, { type: recorder.mimeType }))
        a.download = 'pose-' + this.n + '-' + Date.now() + (recorder.mimeType.includes('mp4') ? '.mp4' : '.webm')
        a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 30000)
        button.disabled = false
        button.textContent = 'Record 10 s'
      }
      recorder.start()
      button.disabled = true
      button.textContent = 'Recording…'
      setTimeout(() => {
        if (recorder.state === 'recording') recorder.stop()
      }, 10000)
    }
  }
}
