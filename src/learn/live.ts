import type { Quaternion } from 'three'
import { Hands } from './hands'
import '../live.css'
import { Camera } from '../camera'
import type { Engine, RGB } from '../engine'
import { mirrorTool, tool } from '../ui'
import { canRecord, download, Recording } from './record'
import { FollowCamera, type Decision, type Frame, type Screen } from './follow-camera'

const messages = {
  watching: 'Watching your cube.',
  checking: 'Checking…',
  got: 'Got it!',
  lost: 'I lost track. Turn your cube slowly so I can see a few sides.',
  baseline: 'Show me your cube for a moment.',
  hold: 'Hold your cube like the picture.',
  confirm: 'Confirm the hold once so I can learn your view.',
  failed: 'No camera. You can still use the buttons.',
}
const asksHold = ({ phase }: Screen) => phase === 'grasp' || phase === 'yellow'
type Entry = Frame & { id: number; screen: Screen; place?: string; decision: Decision }

// The video belongs to this session. Only the matcher and its evidence
// belong to an individual screen.
export class LearnLive {
  private camera: Camera
  private hands: Hands
  private coach?: FollowCamera
  private panel = document.createElement('aside')
  private status = document.createElement('div')
  private log: Entry[] = []
  private id = 0
  private screenAt = 0
  private timer?: number
  private started = false
  private failed = false
  private feedbackUntil = 0
  private manual = false
  private place?: string
  private here?: { address: string; screen: Screen }
  private recording?: Recording

  constructor(
    private engine: Engine,
    private palette: RGB[] | undefined,
    private advance: (decision: Decision) => void,
    private hide: () => void,
  ) {
    this.panel.className = 'live-panel'
    this.status.className = 'live-status'
    this.status.role = 'status'
    this.panel.innerHTML = `<div class="live-window"><div class="live-feed"></div></div>
      <div class="live-tools row">
        <button data-action="learn-log">Save log</button>
        ${canRecord() ? '<button class="tool record" data-action="learn-record" title="Record" aria-label="Record"><i></i><span></span></button>' : ''}
        ${tool('learn-flip', 'Switch camera', 'SwitchCamera')}${mirrorTool()}
      </div>`
    this.panel.append(this.status)
    this.camera = new Camera(
      (full, _, at, detail) => this.observe({ at, full, detail }),
      () => {},
      () => {
        this.failed = true
        clearTimeout(this.timer)
        this.message('failed')
      },
      () => this.coach,
    )
    this.camera.attach(this.panel.querySelector('.live-feed')!, this.panel.querySelector('[data-action=mirror]')!)
    this.hands = new Hands(this.panel.querySelector('video')!, palette, () => this.held(), (at, stickers) => {
      const coach = this.coach
      if (coach?.screen.phase !== 'turn' || at < this.screenAt || performance.now() - at > 300) return
      this.observe({ at, pose: coach.classify(stickers) })
    })
    document.addEventListener('visibilitychange', this.visibility)
  }

  private visibility = () => {
    if (document.hidden) this.hide()
  }

  private message(status: keyof typeof messages) {
    const phase = this.failed ? 'failed' : status
    this.panel.dataset.phase = phase
    if (this.status.textContent !== messages[phase]) this.status.textContent = messages[phase]
  }

  private observe(frame: Frame) {
    const coach = this.coach
    if (!coach || document.hidden || this.failed) return
    const place = coach.place
    const { right } = this.hands
    const decision = coach.read(frame, right === false)
    if (decision.moves) this.recording?.add({ turned: decision.moves })
    if (decision.confirm) this.recording?.add({ held: coach.screen.target ?? coach.screen.hold })
    this.log.push({ ...frame, screen: coach.screen, id: this.id, place, decision })
    this.trim(frame.at)
    // Once we see how the cube is held, nobody has to confirm it.
    const status = decision.status === 'confirm' && right !== undefined ? (right ? 'checking' : 'hold') : decision.status
    this.message(frame.at < this.feedbackUntil && status === 'watching' ? 'got' : status)
    if (!decision.moves && !decision.confirm) return
    if (decision.confirm || coach.place !== place) this.hands.lineUp(coach.screen.target ?? coach.screen.hold)
    this.place = coach.place
    this.feedbackUntil = frame.at + 650
    this.advance(decision)
  }

  // On a screen about the hold, a steady right one goes on by itself.
  private held() {
    const screen = this.coach?.screen
    if (!screen || document.hidden || !asksHold(screen)) return
    this.confirm(screen.target ?? screen.hold)
    this.recording?.add({ held: screen.target ?? screen.hold })
    this.manual = false // seen, not just said: a turn may follow at once
    this.feedbackUntil = performance.now() + 650
    this.advance({ status: 'got', confirm: true })
  }

  private trim(at: number) {
    const oldest = Math.min(at - 180000, this.recording?.began ?? Infinity)
    while (this.log.length && this.log[0].at < oldest) this.log.shift()
  }

  save() {
    this.trim(performance.now())
    const data = JSON.stringify({ palette: this.palette, frames: this.log })
    download(new Blob([data], { type: 'application/json' }), 'learn-live.json')
  }

  // Goes on through all screens until the next click, or until Live ends.
  record() {
    const button = this.panel.querySelector<HTMLButtonElement>('.record')!
    button.blur() // Space belongs to the lesson.
    if (this.recording) return this.recording.stop()
    const stream = this.panel.querySelector('video')!.srcObject as MediaStream | null
    if (!stream?.active || !this.here) return
    this.recording = new Recording(
      stream,
      this.here,
      (time) => {
        if (time === undefined) this.recording = undefined
        button.classList.toggle('on', time !== undefined)
        button.title = button.ariaLabel = time === undefined ? 'Record' : 'Stop and save'
        button.querySelector('span')!.textContent = time ?? ''
      },
      (since) => ({ palette: this.palette, began: since, frames: this.log.filter(({ at }) => at >= since) }),
    )
  }

  flip() {
    this.hands.reset()
    this.place = undefined
    this.failed = false
    this.coach = undefined
    void this.camera.flip()
  }

  confirm(hold: string) {
    this.hands.lineUp(hold)
    this.place = this.coach?.teach(hold, performance.now()) ?? this.place
    this.manual = true
    this.coach = undefined
  }

  // `half` is the way the big cube turns over on a screen about the hold.
  show(container: Element, screen: Screen, address: string, paused: boolean, half?: Quaternion) {
    this.here = { address, screen }
    this.recording?.screen(this.here)
    container.append(this.panel)
    const hold = paused || screen.phase === 'done' ? undefined : screen.target ?? screen.hold
    this.hands.show(container, screen.state, hold, asksHold(screen), half)
    clearTimeout(this.timer)
    if (paused) {
      this.coach = undefined
      this.message('got')
      return
    }
    if (this.manual && screen.phase === 'turn') screen.anchor = true
    this.manual = false
    this.screenAt = performance.now()
    this.id++
    this.coach = new FollowCamera(this.engine, screen, this.palette, this.place)
    this.message(screen.phase === 'done' || performance.now() < this.feedbackUntil ? 'got' : 'watching')
    if (!this.started) {
      this.started = true
      void this.camera.start()
    }
    if (screen.phase === 'placed' && !this.failed)
      this.timer = window.setTimeout(() => this.advance({ status: 'got', confirm: true }), 2000)
  }

  dispose() {
    this.recording?.stop()
    clearTimeout(this.timer)
    document.removeEventListener('visibilitychange', this.visibility)
    this.hands.dispose()
    this.camera.dispose()
    this.coach = undefined
  }
}
