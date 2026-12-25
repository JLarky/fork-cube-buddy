import type { Move } from './lines'
import './live.css'
import { Camera, liveSize } from './camera'
import type { Detection, Engine } from './engine'
import { inverse, type plan } from './lessons'
import { setLive } from './live-choice'
import { LiveGate } from './live-gate'
import { guideInk } from './live-ink'
import { LiveMatcher } from './live-match'
import { COLORS } from './palette'
import { colorName, icon, mirrorTool, t, tool } from './ui'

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
  private rewound = false
  private expected = ''
  private goal = ''
  private start = ''
  private lastFeedback = 0
  private celebrate = false
  private feedback = ''
  private failed = false
  private holding?: string // the cube on the “Hold it like this” screen
  private pose = 'UF'
  private since = 0
  private seen = 0

  constructor(
    private engine: Engine,
    private render: () => void,
    private advance: () => void,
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
    if (this.failed || (this.gate && index === this.index)) return
    // “I did it!” also establishes the starting state for the next turn.
    // Only celebrate camera confirmations. A jump or a restart is neither.
    const anchored = !!this.gate && index === this.index + 1 && this.goal === timeline[index]
    if (this.index >= 0 && index !== this.index) this.rewound = index < this.index
    this.celebrate = anchored && this.phase === 'advance'
    this.expected = turns[index].move
    this.start = timeline[index]
    this.goal = timeline[index + 1]
    this.overlay.replaceChildren()
    this.index = index
    this.holding = undefined
    this.matcher = new LiveMatcher(this.engine, timeline[index], palette)
    this.lastFeedback = performance.now()
    this.gate = new LiveGate(
      turns[index].move as Move, // Live mode only follows a 3x3
      index === turns.length - 1,
      this.lastFeedback,
      anchored,
      this.rewound,
    )
  }

  // Wait for the cube, held as in the picture.
  hold({ progress: { index, palette, route }, timeline }: ReturnType<typeof plan>) {
    if (this.failed || this.holding === timeline[index]) return
    this.watch()
    this.holding = timeline[index]
    this.pose = route?.hold ?? 'UF'
    this.since = 0
    this.matcher = new LiveMatcher(this.engine, this.holding, palette)
  }

  private grip(detections: Detection[], at: number) {
    const { move } = this.matcher!.read(detections)
    const [top, front] = [...this.pose].map((f) => this.matcher!.views.find((v) => v.face === f)?.points[4])
    const right = move === '' && top && front && front[1] - top[1] > Math.abs(front[0] - top[0])
    if (!right) {
      if (at - this.seen > 400) this.since = 0
    } else {
      this.seen = at
      this.since ||= at
      if (at - this.since >= 600) {
        this.watch()
        return this.advance()
      }
    }
    this.message(this.since ? t('Checking…', 'Ich prüfe…') : undefined)
  }

  // Keep the preview and navigation history, but no evidence from the turn.
  watch() {
    this.gate = undefined
    this.holding = undefined
    this.matcher = undefined
    this.overlay.replaceChildren()
    this.celebrate = false
  }

  // After a seek the result may still be in view. Require the starting
  // state before counting a turn, even if a lesson comes first.
  reset() {
    this.watch()
    this.index = -1
    this.rewound = true
  }

  show(container: HTMLElement) {
    const fresh = !this.failed && !this.camera
    if (fresh) {
      this.camera = new Camera(
        (detections, _, at, detail) => this.observe(detections, at, detail),
        () => {},
        () => {
          this.stop()
          this.failed = true
          setLive(false)
          this.render()
        },
        () => this.gate ?? this.matcher,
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
      ${this.gate ? tool('live-replay', t('Show this turn again', 'Zug noch mal zeigen'), 'RotateCcw') : ''}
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
    this.watch()
    void this.camera?.flip()
    this.render()
  }

  stop() {
    this.camera?.dispose()
    this.camera = undefined
    this.watch()
    this.failed = false
    this.index = -1
    this.rewound = false
  }

  private prompt() {
    if (this.failed)
      return t('No camera. You can still play by hand.', 'Keine Kamera. Du kannst trotzdem weitermachen.')
    if (this.holding) {
      const [top, front] = [...this.pose].map(colorName)
      return t(`Show the ${top.toLowerCase()} top and the ${front.toLowerCase()} front.`, `Zeig ${top} oben und ${front} vorne.`)
    }
    if (!this.gate) return t('Camera on. I’ll check your turns.', 'Kamera an. Ich prüfe deine Züge.')
    if (this.phase === 'undo') return t('Turn it back, then pause.', 'Dreh zurück und warte kurz.')
    if (this.phase === 'half') return t('One more quarter turn.', 'Noch eine Vierteldrehung.')
    return t('Watching your cube…', 'Ich schaue zu…')
  }

  private message(text = this.prompt(), badge = '') {
    this.panel.dataset.phase = this.failed ? 'failed' : (this.phase ?? 'watch')
    const feedback = badge + `<span>${text}</span>`
    if (feedback !== this.feedback) this.status.innerHTML = this.feedback = feedback
  }

  private observe(detections: Detection[], at: number, detail?: Detection[]) {
    if (this.holding && !document.hidden) return this.grip(detections, at)
    if (!this.gate || !this.matcher || this.gate.phase === 'advance' || document.hidden) return
    const match = this.matcher.track(detections, this.expected, at, detail)
    const previous = this.observed
    const clear = this.gate.read(match, at)
    if (this.phase === 'advance') return this.advance()
    if (this.phase === 'ready') this.rewound = false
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
    // Keep detector diagnostics out of the preview. Only paint an actionable
    // arrow, never a shifting set of tentative grids or sticker samples.
    this.overlay.innerHTML = guide?.svg ?? ''
    const confirming = this.gate.checking
    this.panel.style.setProperty('--confirm', String(confirming ? this.gate.progress : 0))
    if (guide?.row && !this.observed) {
      this.lastFeedback = at
      const { colors, vertical } = guide.row
      const strip = `<b class="live-strip${vertical ? ' vertical' : ''}">${colors.map((c) => `<i style="background:${COLORS[c]}"></i>`).join('')}</b>`
      return this.message(t('Target colors', 'Zielfarben'), strip)
    }
    if (confirming) {
      this.lastFeedback = at
      return this.message(t('Checking…', 'Ich prüfe…'))
    }
    // One recognizable side can be useful without being enough to advance.
    // Never ask the child to chase a different camera angle or repeat a turn.
    if (
      !clear &&
      this.phase !== 'undo' &&
      (match.move === this.expected || (match.partial && match.tracking))
    ) {
      this.lastFeedback = at
      return this.message(t('Looks right so far!', 'Sieht gut aus!'))
    }
    // A regrip can hide the arrow or the changed side for a moment. The
    // drawing always follows the current pose; don't flash a new prompt.
    if (at - this.lastFeedback > 750) this.message()
  }
}
