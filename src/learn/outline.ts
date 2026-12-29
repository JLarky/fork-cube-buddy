import type { RGB } from '../engine'
import { COLORS, hex } from '../palette'
import { paint } from '../pose/box-colors'
import type { BoxView } from '../pose/box-reader'
import { icon, t } from '../ui'
import { liveBudget } from './live-budget'

const key = 'liveOutline'

// What Live sees, over the camera picture: the edges of the cube, and a dot on
// each tile it can read. Turned off, Live goes by whole sides as before.
export class Outline {
  private svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  private button = document.createElement('button')
  private video: HTMLVideoElement
  private on = localStorage.getItem(key) !== 'off'
  private restUntil = 0
  private rest = 10000
  private slowSince?: number
  private hiding?: ReturnType<typeof setTimeout>

  constructor(panel: HTMLElement, private n: number) {
    this.svg.setAttribute('class', 'live-outline')
    this.svg.setAttribute('viewBox', '0 0 480 480')
    this.svg.setAttribute('aria-hidden', 'true')
    this.video = panel.querySelector('video')!
    panel.querySelector('.live-feed')!.append(this.svg)
    this.button.className = 'outline-switch'
    this.button.innerHTML = icon('Box', 18)
    panel.querySelector('.live-window')!.append(this.button)
    this.button.onclick = event => {
      event.stopPropagation() // the lesson has nothing to do
      this.on = !this.on
      this.restUntil = 0 // asked for: try right away
      localStorage.setItem(key, this.on ? 'on' : 'off')
      this.button.blur() // Space belongs to the lesson.
      this.clear()
      this.label()
    }
    this.label()
  }

  label() {
    this.button.title = this.button.ariaLabel = t('Show what Live sees', 'Zeigen, was Live sieht')
    this.button.setAttribute('aria-pressed', String(this.on))
  }

  // How long the worker may look in the next picture, in milliseconds. A phone
  // that can't keep up goes on without, and tries again later and later.
  time(setup: boolean) {
    if (setup) return 30
    if (!this.on) return 0
    const now = performance.now()
    if (now < this.restUntil) return 0
    if (!liveBudget.slow) this.slowSince = undefined
    else if (now - (this.slowSince ??= now) > 1500) {
      this.slowSince = undefined
      this.restUntil = now + this.rest
      this.rest *= 3
      this.clear()
      return 0
    }
    return 30
  }


  // Draws it, and spells out the tiles for the reader.
  see(box?: BoxView, palette?: RGB[]) {
    if (!box || !this.on) return
    const letters = Array<string>(6 * this.n ** 2).fill('.')
    let dots = ''
    for (const tile of box.tiles) {
      const c = paint(tile, palette)
      if (c) letters[tile.i] = c
      if (c || !palette) dots += `<circle cx="${tile.x.toFixed(1)}" cy="${tile.y.toFixed(1)}" r="${this.n > 5 ? 2.6 : 3.4}" fill="${c ? COLORS[c] : hex(tile.rgb)}"/>`
    }
    // A poor fit may be wrong: use what it reads, but don't show it.
    if (box.score >= .35) this.draw(box.sides.map(s =>
      `<polygon points="${s.map(p => p.map(v => v.toFixed(1)).join()).join(' ')}"/>`).join('') + dots)
    return letters.join('')
  }

  // Lie on the middle square of the camera picture, however it is fitted in.
  private draw(shapes: string) {
    const { videoWidth: w, videoHeight: h, clientWidth: width, clientHeight: height } = this.video
    if (!w || !width) return
    const cover = getComputedStyle(this.video).objectFit === 'cover'
    const scale = Math[cover ? 'max' : 'min'](width / w, height / h), side = Math.min(w, h) * scale
    Object.assign(this.svg.style, { width: side + 'px', height: side + 'px', left: (width - side) / 2 + 'px', top: (height - side) / 2 + 'px' })
    this.svg.innerHTML = shapes
    clearTimeout(this.hiding)
    this.hiding = setTimeout(() => this.svg.replaceChildren(), 350)
  }

  clear() {
    clearTimeout(this.hiding)
    this.svg.replaceChildren()
  }
}
