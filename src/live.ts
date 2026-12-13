import './live.css'
import { Camera, liveSize } from './camera'
import type { Detection, Engine } from './engine'
import { inverse, type plan } from './lessons'
import type { Cue } from './lines'
import { LiveGate } from './live-gate'
import { guideInk } from './live-ink'
import { LiveMatcher } from './live-match'
import { colorCue, COLORS } from './palette'
import { outline } from './tracker'
import { colorName, dot, icon, mirrorTool, t, tool } from './ui'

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
  private expected = ''
  private goal = ''
  private start = ''
  private lastGood = 0
  private lastGrid = 0
  private celebrate = false
  private feedback = ''
  private prompted = false
  private failed = false

  constructor(
    private engine: Engine,
    private render: () => void,
    private advance: () => void,
    private speak: (words: Cue[]) => void,
  ) {
    this.panel.className = 'live-panel'
    this.overlay.setAttribute('viewBox', `0 0 ${liveSize} ${liveSize}`)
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
    this.celebrate = anchored
    this.expected = turns[index].move
    this.start = timeline[index]
    this.goal = timeline[index + 1]
    this.overlay.replaceChildren()
    this.overlay.classList.remove('clear')
    this.index = index
    this.matcher = new LiveMatcher(this.engine, timeline[index], palette)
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
    this.panel.innerHTML = `<div class="live-window">
      <div class="live-feed"></div>
      ${this.celebrate ? `<div class="live-reward">${icon('Check', 24)} ${t('Got it!', 'Geschafft!')}</div>` : ''}
      <div class="live-meter"></div>
      </div><div class="live-tools row">
      <b title="${t('Video stays on this device.', 'Das Video bleibt auf diesem Gerät.')}">Live · Beta</b>
      ${this.failed ? tool('live-retry', t('Retry', 'Erneut versuchen'), 'RotateCcw') : tool('live-flip', t('Flip camera', 'Kamera wechseln'), 'SwitchCamera')}
      ${this.failed ? '' : mirrorTool()}
      ${this.failed ? '' : tool('live-replay', t('Show this turn again', 'Zug noch mal zeigen'), 'RotateCcw')}
    </div>`
    this.celebrate = false
    this.panel.style.removeProperty('--confirm')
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
    this.celebrate = false
  }

  private message(text?: string, badge = '') {
    this.panel.dataset.phase = this.failed ? 'failed' : this.phase
    const message =
      text ??
      (this.failed
        ? t('No camera. You can still play by hand.', 'Keine Kamera. Du kannst trotzdem weitermachen.')
        : this.phase === 'start'
          ? t('Show me your cube!', 'Zeig mir deinen Würfel!')
          : this.phase === 'undo'
            ? t('Turn it back, then pause.', 'Dreh zurück und warte kurz.')
            : this.phase === 'half'
              ? t('One more quarter turn.', 'Noch eine Vierteldrehung.')
              : t('Your turn!', 'Du bist dran!'))
    const feedback = badge + `<span>${message}</span>`
    if (feedback !== this.feedback) this.status.innerHTML = this.feedback = feedback
  }

  // Crop only the preview, never the detector input. Keep the arrow and
  // camera in one coordinate system even when the preview is mirrored.
  private follow(detections: Detection[], at: number) {
    const feed = this.overlay.parentElement!
    if (!detections.length) {
      if (at - this.lastGrid > 650) feed.style.removeProperty('transform')
      return
    }
    this.lastGrid = at
    const points = detections.flatMap((d) => outline(d.points))
    const center = liveSize / 2
    let span = 0
    const [x, y] = [0, 1].map((k) => {
      const coords = points.map((p) => p[k])
      const lo = Math.min(...coords),
        hi = Math.max(...coords)
      span = Math.max(span, hi - lo)
      return center - (hi + lo) / 2
    })
    const scale = Math.min(2.8, Math.max(1, (liveSize * 0.68) / span))
    const shift = (d: number) =>
      (Math.max(-center + center / scale, Math.min(center - center / scale, d)) * 100) / liveSize
    feed.style.transform = `scale(${scale}) translate(${shift(feed.classList.contains('mirrored') ? -x : x)}%,${shift(y)}%)`
  }

  private observe(detections: Detection[], at: number) {
    if (!this.gate || !this.matcher || document.hidden) return
    const match = this.matcher.track(detections, this.expected, at)
    const previous = this.observed
    const clear = this.gate.read(match, at)
    if (this.phase === 'advance') return this.advance()
    // Starting the camera no longer replaces the lesson. Only redraw it
    // when the actual instruction changes (a half turn or a correction).
    if (previous !== this.observed) {
      this.overlay.replaceChildren()
      return this.render()
    }
    const views = this.matcher.views
    const correcting = this.phase === 'undo' && this.observed
    const move = correcting ? inverse(correcting) : (this.observed ?? this.expected)
    const showing = clear && match.move === (this.observed ?? '') && this.phase !== 'start'
    const guide = showing ? guideInk(views, move, correcting ? this.start : this.goal) : undefined
    this.follow(detections, at)
    this.overlay.innerHTML =
      detections.map((d) => `<polygon points="${outline(d.points).join(' ')}"/>`).join('') +
      views
        .map((v) =>
          v.points.map(([x, y], i) => (v.colors[i] ? `<circle cx="${x}" cy="${y}" r="2.6"/>` : '')).join(''),
        )
        .join('') +
      (guide?.svg ?? '')
    this.overlay.classList.toggle('clear', clear)
    this.panel.style.setProperty('--confirm', String(clear && !showing ? this.gate.progress : 0))
    if (clear) {
      this.lastGood = at
      this.prompted = false
      if (!showing) return this.message(t('Hold still…', 'Kurz stillhalten…'))
      if (guide?.row && !this.observed) {
        const { colors, vertical } = guide.row
        const strip = `<b class="live-strip${vertical ? ' vertical' : ''}">${colors.map((c) => `<i style="background:${COLORS[c]}"></i>`).join('')}</b>`
        return this.message(
          vertical ? t('Make this column!', 'Mach diese Spalte!') : t('Make this row!', 'Mach diese Reihe!'),
          strip,
        )
      }
      if (!guide && match.hint) return this.askFor(match.hint)
      this.message()
      return
    }
    // If the child moved before the camera locked on, don't ask them to
    // repeat it. Let them acknowledge the turn without claiming a match.
    if (this.phase === 'start' && (match.move === this.expected || match.partial))
      return this.message(t('Already turned? Tap “I did it!”', 'Schon gedreht? Tippe auf „Geschafft!“'))
    const waiting = at - this.lastGood
    if (!match.partial && waiting < 480) return
    const check = match.faces >= 2 && !match.hint && waiting > 5000
    if (check)
      this.message(t('Still different? Try “Check my cube”.', 'Passt es nicht? Tippe auf „Würfel prüfen“.'))
    else if (match.hint) this.askFor(match.hint, match.partial)
    else if (detections.length) this.message(t('Can I see the centers?', 'Zeig mir die Mitten!'))
    else if (at - this.lastGrid > 600)
      this.message(t('Hold the cube in the middle.', 'Halte den Würfel in die Mitte.'))
    if (!this.prompted && waiting > 5500) {
      this.prompted = true
      this.speak([check ? 'liveCheck' : match.hint ? colorCue('center', match.hint) : 'liveTilt'])
    }
  }

  private askFor(face: string, partial = false) {
    const name = colorName(face)
    this.message(
      partial
        ? t(`That side matches! Show ${name.toLowerCase()} next.`, `Passt! Zeig jetzt ${name}.`)
        : t(`Show the ${name.toLowerCase()} center too.`, `Zeig auch die Mitte in ${name}.`),
      dot(face),
    )
  }
}
