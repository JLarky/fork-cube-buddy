import './live.css'
import { Camera, size } from './camera'
import type { Detection, Engine } from './engine'
import type { plan } from './lessons'
import type { Cue } from './lines'
import { LiveGate } from './live-gate'
import { LiveMatcher } from './live-match'
import { defaultPalette } from './palette'
import { outline } from './tracker'
import { colorName, mirrorTool, t, tool } from './ui'

// Own the stream outside the lesson DOM: changing instructions must not
// reopen the camera or combine evidence from two different turns.
export class Live {
  private camera?: Camera
  private panel = document.createElement('aside')
  private overlay = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  private status = document.createElement('div')
  private matcher?: LiveMatcher
  private gate?: LiveGate
  private index = -1
  private lastGood = 0
  private prompted = false
  private failed = false

  constructor(
    private engine: Engine,
    private render: () => void,
    private advance: () => void,
    private speak: (words: Cue[]) => void,
  ) {
    this.panel.className = 'live-panel'
    this.overlay.setAttribute('viewBox', `0 0 ${size} ${size}`)
    this.status.className = 'live-status'
    this.status.role = 'status'
  }

  get phase() {
    return this.gate?.phase
  }
  get observed() {
    return this.gate?.observed
  }

  prepare(session: ReturnType<typeof plan>) {
    const {
      progress: { index, palette },
      timeline,
      turns,
    } = session
    if (this.failed || index === this.index) return
    const anchored = this.phase === 'advance' && index === this.index + 1
    this.index = index
    this.matcher = new LiveMatcher(this.engine, timeline[index], palette ?? defaultPalette)
    this.lastGood = performance.now()
    this.prompted = false
    this.gate = new LiveGate(turns[index].move, index === turns.length - 1, this.lastGood, anchored)
  }

  show(container: HTMLElement) {
    const fresh = !this.failed && !this.camera
    if (fresh) {
      this.camera = new Camera(
        (detections, _, at) => this.observe(detections, at),
        () => {},
        () => {
          this.stop()
          this.failed = true
          this.render()
        },
        true,
      )
    }
    this.panel.innerHTML = `<div class="live-feed"></div><div class="live-tools row">
      <b>Live · Beta</b>
      ${this.failed ? tool('live-retry', t('Retry', 'Erneut versuchen'), 'RotateCcw') : tool('live-flip', t('Flip camera', 'Kamera wechseln'), 'SwitchCamera')}
      ${this.failed ? '' : mirrorTool()}
      ${tool('live', t('Stop camera', 'Kamera ausschalten'), 'Pause')}
    </div>`
    const feed = this.panel.querySelector('.live-feed')!
    this.panel.append(this.status)
    container.append(this.panel)
    if (this.camera) {
      feed.append(this.overlay)
      this.camera.attach(feed, this.panel.querySelector<HTMLButtonElement>('[data-action=mirror]')!)
      if (fresh) void this.camera.start()
    }
    this.message()
  }

  flip() {
    this.index = -1
    this.gate = undefined
    this.overlay.replaceChildren()
    void this.camera?.flip()
    this.render()
  }

  stop() {
    this.camera?.dispose()
    this.camera = undefined
    this.gate = undefined
    this.matcher = undefined
    this.failed = false
    this.index = -1
    this.overlay.replaceChildren()
  }

  private message(text?: string) {
    this.panel.dataset.phase = this.failed ? 'failed' : this.phase
    const message =
      text ??
      (this.failed
        ? t(
            'No camera. Check camera access or keep going by hand.',
            'Keine Kamera. Prüfe den Kamerazugriff oder mach ohne Kamera weiter.',
          )
        : this.phase === 'start'
          ? t('Show two sides before turning.', 'Zeig vor dem Drehen zwei Seiten.')
          : this.phase === 'undo'
            ? t('Turn it back, then pause.', 'Dreh zurück und warte kurz.')
            : this.phase === 'half'
              ? t('One more quarter turn.', 'Noch eine Vierteldrehung.')
              : t('Turn, then pause briefly.', 'Dreh und warte kurz.'))
    if (this.status.textContent !== message) this.status.textContent = message
  }

  private observe(detections: Detection[], at: number) {
    if (!this.gate || !this.matcher || document.hidden) return
    const match = this.matcher.read(detections)
    const before = this.phase,
      previous = this.observed
    const clear = this.gate.read(match, at)
    this.overlay.innerHTML = detections
      .map((d) => `<polygon points="${outline(d.points).join(' ')}"/>`)
      .join('')
    this.overlay.classList.toggle('clear', clear)
    if (this.phase === 'advance') return this.advance()
    if (clear) {
      this.lastGood = at
      this.prompted = false
      if (before !== this.phase || previous !== this.observed) return this.render()
      this.message()
    } else if (at - this.lastGood > 1200) {
      const check = match.faces >= 2 && !match.hint && at - this.lastGood > 5000
      if (check)
        this.message(t('Still different? Try “Check my cube”.', 'Passt es nicht? Tippe auf „Würfel prüfen“.'))
      else if (match.hint) {
        const name = colorName(match.hint)
        this.message(
          t(
            `Tilt it to show the ${name.toLowerCase()} center too.`,
            `Kipp den Würfel, bis ich auch ${name} in der Mitte sehe.`,
          ),
        )
      } else
        this.message(
          match.faces
            ? t('Tilt the whole cube a little.', 'Kipp den ganzen Würfel ein bisschen.')
            : t('Show me two sides of the cube.', 'Zeig mir zwei Seiten des Würfels.'),
        )
      if (!this.prompted && at - this.lastGood > 7500) {
        this.prompted = true
        this.speak([check ? 'liveCheck' : 'liveTilt'])
      }
    }
  }
}
