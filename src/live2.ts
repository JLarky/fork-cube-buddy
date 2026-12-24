import './live.css'
import { Camera, liveSize } from './camera'
import { faces, type Corner, type RGB } from './engine'
import type { plan } from './lessons'
import type { Move } from './lines'
import { fit, label, placements } from './two'
import { icon, mirrorTool, t, tool } from './ui'

type Point = [number, number]
const mid = (p: Point, q: Point): Point => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]

// An arrow around the turning face, when the camera sees that face.
// Stickers of a face read row by row from outside, so 0→1→3→2 is clockwise.
export function turnInk(corner: Corner, placement: number, move: string) {
  const map = placements[placement]
  const face = faces.indexOf(move[0])
  const k = [0, 1, 2].find((k) => Math.floor(map[4 * k] / 4) === face)
  if (k === undefined || !corner.faces[k] || corner.faces[k].colors.every((c) => !c.some(Boolean))) return
  const at = (j: number) => corner.faces[k].points[map.slice(4 * k, 4 * k + 4).indexOf(4 * face + j)]
  const [a, b, c, d] = [0, 1, 3, 2].map(at)
  const center = [a, b, c, d].reduce<Point>((s, p) => [s[0] + p[0] / 4, s[1] + p[1] / 4], [0, 0])
  const out = (p: Point): Point => [center[0] + (p[0] - center[0]) * 2, center[1] + (p[1] - center[1]) * 2]
  const path = move.endsWith('2')
    ? `M${mid(d, a)} Q${a} ${mid(a, b)} Q${b} ${mid(b, c)} Q${c} ${mid(c, d)}`
    : move.endsWith("'")
      ? `M${mid(d, c)} Q${c} ${mid(c, b)} Q${b} ${mid(b, a)}`
      : `M${mid(a, b)} Q${b} ${mid(b, c)} Q${c} ${mid(c, d)}`
  const width = Math.max(3, Math.hypot(b[0] - a[0], b[1] - a[1]) / 7)
  return `<g class="live-arrow" stroke-width="${width}">
    <defs><marker id="live-tip" viewBox="0 0 4 4" refX="3.5" refY="2" markerWidth="3.5" markerHeight="3.5" orient="auto"><path d="M0 0L4 2L0 4Z" fill="#ffdf46"/></marker></defs>
    <polygon points="${[a, b, c, d].map(out).join(' ')}" stroke-width="${width * 0.55}"/>
    <path d="${path}" fill="none" stroke="#ffdf46" marker-end="url(#live-tip)"/>
  </g>`
}

// Live mode for a 2x2: one corner at a time, held any way. A turn counts
// once the camera saw the cube before it (or the previous turn's result)
// and then, for a moment, only its result.
export class Live2 {
  readonly observed?: Move = undefined
  phase?: 'start' | 'ready' | 'advance'
  private camera?: Camera<Corner>
  private panel = document.createElement('aside')
  private overlay = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  private status = document.createElement('div')
  private index = -1
  private expected = ''
  private start = ''
  private goal = ''
  private palette?: RGB[]
  private since = 0
  private frames = 0
  private lastSeen = 0
  private celebrate = false
  private rewound = false
  private token?: object
  private failed = false
  private feedback = ''
  private holding?: string // the cube on the “Match the picture” screen

  constructor(
    private render: () => void,
    private advance: () => void,
  ) {
    this.panel.className = 'live-panel'
    this.overlay.setAttribute('viewBox', `0 0 ${liveSize} ${liveSize}`)
    this.status.className = 'live-status'
    this.status.role = 'status'
  }

  prepare(session: ReturnType<typeof plan>) {
    const {
      progress: { index, palette },
      timeline,
      turns,
    } = session
    if (this.failed || (this.phase && index === this.index)) return
    const anchored = !!this.phase && index === this.index + 1 && this.goal === timeline[index]
    this.celebrate = anchored && this.phase === 'advance'
    // Going back must not count a result that is still in view.
    if (this.index >= 0 && index !== this.index) this.rewound = index < this.index
    this.index = index
    this.holding = undefined
    this.token = {}
    this.expected = turns[index].move
    this.start = timeline[index]
    this.goal = timeline[index + 1]
    this.palette = palette
    this.phase = anchored ? 'ready' : 'start'
    this.frames = 0
    this.overlay.replaceChildren()
  }
  // Wait for the cube, held as in the picture.
  hold({ progress: { index, palette }, timeline }: ReturnType<typeof plan>) {
    if (this.failed || this.holding === timeline[index]) return
    this.watch()
    this.holding = timeline[index]
    this.palette = palette
    this.since = 0
    this.token = {}
  }
  private grip(corners: Corner[], at: number) {
    const corner = [...corners].sort((a, b) => b.confidence - a.confidence)[0]
    const view = corner && label(corner, this.palette)
    const found = view && fit(view, this.holding!)
    const [top, front] = [0, 2].map((face) => {
      const k = found ? [0, 1, 2].find((k) => Math.floor(placements[found.placement][4 * k] / 4) === face) : undefined
      const points = k === undefined ? [] : corner!.faces[k].points
      return points.reduce((s, p) => [s[0] + p[0] / 4, s[1] + p[1] / 4], [0, 0])
    })
    const right = found && found.read >= 10 && found.unique && found.agree >= found.read - 1 &&
      front[1] - top[1] > Math.abs(front[0] - top[0]) && top[1] > 0
    if (!right) {
      if (at - this.lastSeen > 400) this.since = 0
    } else {
      this.lastSeen = at
      this.since ||= at
      if (at - this.since >= 600) {
        this.watch()
        return this.advance()
      }
    }
    this.message(this.since ? t('Checking…', 'Ich prüfe…') : undefined)
  }
  watch() {
    this.holding = undefined
    this.phase = undefined
    this.token = undefined
    this.overlay.replaceChildren()
    this.celebrate = false
  }
  reset() {
    this.watch()
    this.index = -1
    this.rewound = true
  }

  show(container: HTMLElement) {
    const fresh = !this.failed && !this.camera
    if (fresh)
      this.camera = new Camera<Corner>(
        (corners, _, at) => this.observe(corners, at),
        () => {},
        () => {
          this.stop()
          this.failed = true
          this.render()
        },
        () => this.token,
        true,
      )
    this.panel.innerHTML = `<div class="live-window">
      <div class="live-feed"></div>
      ${this.celebrate ? `<div class="live-reward">${icon('Check', 24)} ${t('Got it!', 'Geschafft!')}</div>` : ''}
      <div class="live-meter"></div>
      </div><div class="live-tools row">
      <b title="${t('Video stays on this device.', 'Das Video bleibt auf diesem Gerät.')}">Live · Beta</b>
      ${this.failed ? tool('live-retry', t('Retry', 'Erneut versuchen'), 'RotateCcw') : tool('live-flip', t('Flip camera', 'Kamera wechseln'), 'SwitchCamera')}
      ${this.failed ? '' : mirrorTool()}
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
    if (this.holding) return t('Hold your cube like the picture.', 'Halte deinen Würfel wie im Bild.')
    if (!this.phase) return t('Camera on. I’ll check your turns.', 'Kamera an. Ich prüfe deine Züge.')
    return t('Show me a corner of your cube.', 'Zeig mir eine Ecke deines Würfels.')
  }
  private message(text = this.prompt()) {
    this.panel.dataset.phase = this.failed ? 'failed' : this.phase === 'advance' ? 'ready' : (this.phase ?? 'watch')
    const feedback = `<span>${text}</span>`
    if (feedback !== this.feedback) this.status.innerHTML = this.feedback = feedback
  }

  private observe(corners: Corner[], at: number) {
    if (this.holding && !document.hidden) return this.grip(corners, at)
    if (!this.phase || this.phase === 'advance' || document.hidden) return
    const corner = [...corners].sort((a, b) => b.confidence - a.confidence)[0]
    const view = corner && label(corner, this.palette)
    const before = view && fit(view, this.start)
    const after = view && fit(view, this.goal)
    if (!view || before.read < 8) {
      if (at - this.lastSeen > 600) {
        this.overlay.replaceChildren()
        this.frames = 0
        this.panel.style.setProperty('--confirm', '0')
        this.message()
      }
      return
    }
    this.lastSeen = at
    const done = after.agree >= after.read - 1 && after.agree > before.agree + 1
    const waiting = before.agree >= before.read - 1 && before.agree > after.agree
    if (waiting && this.phase === 'start') this.phase = 'ready'
    if (waiting) this.rewound = false
    // A turn made before Live started counts too, after a longer look.
    const ready = this.phase === 'ready'
    if (done && (ready || !this.rewound)) {
      if (!this.frames++) this.since = at
      const progress = Math.min(1, (at - this.since) / (ready ? 300 : 1000))
      this.panel.style.setProperty('--confirm', String(progress))
      this.overlay.replaceChildren()
      if (this.frames >= (ready ? 3 : 8) && at - this.since >= (ready ? 300 : 1000)) {
        this.phase = 'advance'
        return this.advance()
      }
      return this.message(t('Checking…', 'Ich prüfe…'))
    }
    this.frames = 0
    this.panel.style.setProperty('--confirm', '0')
    if (waiting) {
      const ink = before.unique ? turnInk(corner, before.placement, this.expected) : undefined
      this.overlay.innerHTML = ink ?? ''
      return this.message(
        ink
          ? t('Turn as the arrow shows.', 'Dreh, wie der Pfeil zeigt.')
          : t('Tilt the cube so I see the side that turns.', 'Kipp den Würfel, damit ich die Seite sehe, die sich dreht.'),
      )
    }
    this.overlay.replaceChildren()
    if (done) return this.message(t('Show me the cube before this turn first.', 'Zeig mir erst den Würfel vor diesem Zug.'))
    this.message(t('Watching your cube…', 'Ich schaue zu…'))
  }
}
