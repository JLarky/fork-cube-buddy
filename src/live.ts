import './live.css'
import { Camera, liveSize } from './camera'
import type { Detection, Engine } from './engine'
import { inverse, type plan } from './lessons'
import { LiveGate } from './live-gate'
import { guideInk } from './live-ink'
import { LiveMatcher } from './live-match'
import { COLORS } from './palette'
import { icon, mirrorTool, t, tool } from './ui'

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
  private lastFeedback = 0
  private celebrate = false
  private feedback = ''
  private failed = false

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
    if (this.failed || index === this.index) return
    // “I did it!” also establishes the starting state for the next turn.
    // Only celebrate camera confirmations. A jump or a restart is neither.
    const anchored = !!this.gate && index === this.index + 1 && this.goal === timeline[index]
    const rewound = index < this.index
    this.celebrate = anchored && this.phase === 'advance'
    this.expected = turns[index].move
    this.start = timeline[index]
    this.goal = timeline[index + 1]
    this.overlay.replaceChildren()
    this.index = index
    this.matcher = new LiveMatcher(this.engine, timeline[index], palette)
    this.lastFeedback = performance.now()
    this.gate = new LiveGate(
      turns[index].move,
      index === turns.length - 1,
      this.lastFeedback,
      anchored,
      rewound,
    )
  }

  show(container: HTMLElement, paused: boolean) {
    // A preview stops the stream, but removing the panel would also move
    // the cube and every control to a different column.
    if (paused) {
      this.panel.dataset.phase = 'paused'
      this.panel.innerHTML = `<div class="live-window">${icon('Pause', 48)}</div>
        <div class="live-tools row"><button data-action="live">${t('Stop live', 'Live aus')}</button></div>
        <div class="live-status">${t('Live paused', 'Live pausiert')}</div>`
      container.append(this.panel)
      return
    }
    const fresh = !this.failed && !this.camera
    if (fresh) {
      this.camera = new Camera(
        (detections, _, at, detail) => this.observe(detections, at, detail),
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
        : this.phase === 'undo'
          ? t('Turn it back, then pause.', 'Dreh zurück und warte kurz.')
          : this.phase === 'half'
            ? t('One more quarter turn.', 'Noch eine Vierteldrehung.')
            : t('Watching your cube…', 'Ich schaue zu…'))
    const feedback = badge + `<span>${message}</span>`
    if (feedback !== this.feedback) this.status.innerHTML = this.feedback = feedback
  }

  private observe(detections: Detection[], at: number, detail?: Detection[]) {
    if (!this.gate || !this.matcher || document.hidden) return
    const match = this.matcher.track(detections, this.expected, at, detail)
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
