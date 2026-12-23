import './camera-check.css'
import { isRear } from '../camera'
import type { Detection } from '../engine'
import { icon, t } from '../ui'
import { lookAt, lookAtBig, parts, Recent } from './camera-look'

// Seen from the side: the camera, the learner and which way the cube leans.
const person = `<g class="person"><circle cx="17" cy="15" r="8"/><path d="M17 26v29M17 33l25 11"/></g>`
const front = `<svg viewBox="0 0 140 66" aria-hidden="true">${person}
  <path class="sight" d="M113 17 74 37"/>
  <path class="device" d="m113 14 11 43M94 58h31"/><circle class="lens" cx="113" cy="15" r="3.5"/>
  <g transform="rotate(24 55 44)"><path class="side" d="M43 36h24v20H43z"/><path class="top" d="m43 36 7-8h24l-7 8z"/><path class="shade" d="m67 36 7-8v20l-7 8z"/></g>
  <path class="turn" d="M51 20q15-7 26 5m1-8-1 9-9-2"/>
</svg>`
const rear = `<svg viewBox="0 0 140 66" aria-hidden="true">${person}
  <path class="sight" d="M85 16 63 32"/>
  <path class="books" d="M100 17h33v11h-33zM104 30h29v12h-29zM98 44h35v13H98z"/>
  <path class="device" d="M80 12h42"/><circle class="lens" cx="86" cy="15" r="3.5"/>
  <path class="top" d="m56 29 14 7-14 7-14-7z"/><path class="side" d="m42 36 14 7v16l-14-7z"/><path class="shade" d="m70 36-14 7v16l14-7z"/>
</svg>`

// Helps to place the camera and the cube when Live starts. It only talks:
// the lesson goes on below it, and it leaves once the cube is easy to see.
export class CameraCheck {
  private card = document.createElement('div')
  private ticks = document.createElement('div')
  private opener = document.createElement('button')
  private hint: HTMLElement
  private video: HTMLVideoElement
  private track?: MediaStreamTrack
  private rear = false
  private open = false
  private asked = false // opened by hand: stays until closed by hand
  private recent = new Recent()
  private problem?: { part?: (typeof parts)[number]; at: number }
  private leaving?: number

  constructor(private panel: HTMLElement, private n: number) {
    this.card.className = 'camera-check'
    this.card.innerHTML = '<div class="check-drawing"></div><div class="check-hint" role="status"></div><div class="check-extra"></div>'
    this.hint = this.card.querySelector('.check-hint')!
    this.ticks.className = 'check-ticks'
    this.opener.className = 'check-open'
    this.opener.innerHTML = icon('Lightbulb', 18)
    this.opener.onclick = () => {
      this.opener.blur() // Space belongs to the lesson.
      this.asked = !this.open
      if (this.open) this.pass()
      this.show(this.asked)
    }
    panel.querySelector('.live-window')!.append(this.ticks, this.opener)
    panel.append(this.card)
    this.video = panel.querySelector('video')!
    this.video.addEventListener('playing', this.start)
    this.show(false)
  }

  private get key() {
    return `cameraCheck:${this.rear ? 'environment' : 'user'}`
  }

  // Another camera has its own advice.
  private start = () => {
    const track = (this.video.srcObject as MediaStream | null)?.getVideoTracks()[0]
    if (!track || track === this.track) return
    this.track = track
    this.rear = isRear(track)
    this.show(this.asked || !localStorage.getItem(this.key))
  }

  private show(open: boolean) {
    clearTimeout(this.leaving)
    this.leaving = undefined
    this.open = open
    this.recent = new Recent()
    this.problem = undefined
    this.panel.classList.toggle('checking', open)
    this.draw()
  }

  see(at: number, full: Detection[], detail: Detection[] = [], cube?: 'far' | 'near') {
    if (!this.open || this.leaving) return
    const { videoWidth: w, videoHeight: h } = this.video
    this.recent.see(at, this.n === 3 ? lookAt(full, detail, Math.min(w, h) / Math.max(w, h)) : lookAtBig(full, cube))
    if (!this.recent.ready) return
    const part = this.recent.missing
    // Leave time to read before saying something else.
    if (!this.problem || (part !== this.problem.part && at - this.problem.at > 1000)) this.problem = { part, at }
    if (!part && !this.asked) {
      this.problem = { at }
      localStorage.setItem(this.key, 'passed')
      this.leaving = window.setTimeout(() => this.show(false), 1200)
    }
    this.draw(at)
  }

  // Live has recognized something, so the place is good enough.
  pass() {
    if (!this.open || this.asked) return
    localStorage.setItem(this.key, 'passed')
    this.show(false)
  }

  private text(at: number) {
    const { problem, rear } = this
    // If it doesn't help, take turns with another idea.
    const late = problem && Math.floor((at - problem.at) / 6000) % 2
    if (problem && !problem.part) return t('Looks good!', 'Sieht gut aus!')
    if (problem?.part === 'found') return late
      ? t('Still looking. Light from the front helps.', 'Ich suche noch. Licht von vorne hilft.')
      : t('Show me your cube.', 'Zeig mir deinen Würfel.')
    if (problem?.part === 'near') return t('Bring it a little closer.', 'Halte ihn etwas näher.')
    if (late) return t('Hold it low so your fingers don’t cover the stickers.', 'Fass ihn weiter unten an, damit die Finger keine Farben verdecken.')
    if (!rear) return t('Tip the top towards the screen.', 'Kipp die Oberseite zum Bildschirm.')
    return this.n === 3
      ? t('Hold it as usual, a corner towards the phone.', 'Halte ihn normal, eine Ecke zum Handy.')
      : t('Hold it as usual, one side clearly in view.', 'Halte ihn normal, eine Seite gut sichtbar.')
  }

  draw(at = performance.now()) {
    const tips = t('Camera tips', 'Kamera-Tipps')
    this.opener.title = this.opener.ariaLabel = tips
    this.opener.setAttribute('aria-expanded', String(this.open))
    this.card.hidden = this.ticks.hidden = !this.open
    if (!this.open) return
    const drawing = this.card.querySelector<HTMLElement>('.check-drawing')!
    const facing = this.rear ? 'rear' : 'front'
    if (drawing.dataset.facing !== facing) {
      drawing.dataset.facing = facing
      drawing.innerHTML = this.rear ? rear : front
    }
    const names = {
      found: t('Cube', 'Würfel'),
      near: t('Size', 'Größe'),
      sides: this.n === 3 ? t('Sides', 'Seiten') : t('Side', 'Seite'),
    }
    const ticks = parts.map((part) => {
      const good = this.leaving || this.recent.has(part)
      return `<span class="${good ? 'good' : ''}">${good ? icon('Check', 13) : '<i></i>'}${names[part]}</span>`
    }).join('')
    if (this.ticks.dataset.ticks !== ticks) this.ticks.innerHTML = this.ticks.dataset.ticks = ticks
    const text = this.text(at)
    if (this.hint.textContent !== text) this.hint.textContent = text
    // Only phones have a back camera to offer.
    this.card.querySelector('.check-extra')!.textContent = this.rear || !matchMedia('(pointer: coarse)').matches ? ''
      : t('Even better: the back camera above your hands, on a stand or books.', 'Noch besser: die Rückkamera über deinen Händen, auf Ständer oder Büchern.')
  }

  dispose() {
    clearTimeout(this.leaving)
    this.video.removeEventListener('playing', this.start)
  }
}
