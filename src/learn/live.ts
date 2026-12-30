import type { Quaternion } from 'three'
import { Hands } from './hands'
import '../live.css'
import { keepAwake } from '../awake'
import { Camera } from '../camera'
import { CameraCheck } from './camera-check'
import type { Engine, RGB } from '../engine'
import { setLive } from '../live-choice'
import { mirrorTool, tool } from '../ui'
import { canRecord, download, Recording } from './record'
import { recordScan, rescanAction, ScanCard, scanInstruction, ScanNotice } from './rescan'
import { FollowCamera, type Decision, type Frame, type Screen } from './follow-camera'

const messages = {
  scan: "This isn't the cube I expect. Turn it around so I can see all sides.",
  rescan: scanInstruction,
  matched: 'Your cube matches the lesson.',
  found: 'Your cube was different. Going on from here.',
  watching: 'Watching your cube.',
  checking: 'Checking…',
  got: 'Got it!',
  camera: 'Hold your cube up to the camera.',
  tilt: 'Tilt the cube so I can see the top and a side.',
  solved: 'You solved the cube!',
  lost: 'I lost track. Turn your cube slowly so I can see a few sides.',
  baseline: 'Show me your cube for a moment.',
  hold: 'Hold your cube like the picture.',
  confirm: 'Confirm the hold once so I can learn your view.',
  failed: 'No camera. You can still use the buttons.',
}
const asksHold = ({ phase, target }: Screen) => !!target || phase === 'grasp' || phase === 'yellow'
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
  private started = false
  private failed = false
  private lostSince?: number
  private disposed = false
  private feedbackUntil = 0
  private manual = false
  private place?: string
  private here?: { address: string; screen: Screen }
  private recording?: Recording
  private screens: { at: number; address: string; screen: Screen; left?: string }[] = []
  private exit = 'live'
  rescan = false
  private notice = new ScanNotice<'matched' | 'found'>()
  private scanCard: ScanCard
  private check: CameraCheck
  private sleep = keepAwake()

  get wrongHold() {
    return this.hands.right === false
  }

  get scanning() {
    return this.rescan || this.hands.scanning
  }

  leaving(how: string) {
    this.exit = how
    this.rescan = false
  }

  constructor(
    private engine: Engine,
    private palette: RGB[] | undefined,
    private advance: (decision: Decision) => void,
    private redraw: () => void,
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
    this.scanCard = new ScanCard(this.panel)
    this.camera = new Camera(
      (full, _, at, detail) => this.observe({ at, full, detail }),
      () => {},
      () => {
        this.failed = true
        setLive(false)
        this.message('failed')
      },
      () => this.coach,
    )
    this.camera.attach(this.panel.querySelector('.live-feed')!, this.panel.querySelector('[data-action=mirror]')!)
    this.check = new CameraCheck(this.panel, 3)
    this.hands = new Hands(this.panel.querySelector('video')!, palette, () => this.held(), (at, stickers) => {
      const coach = this.coach
      if (!coach || (!coach.screen.rescan && coach.screen.phase !== 'turn') || at < this.screenAt || performance.now() - at > 300) return
      this.observe({ at, pose: coach.classify(stickers) })
    })
    document.addEventListener('visibilitychange', this.visibility)
  }

  private visibility = async () => {
    if (document.hidden) {
      this.recording?.stop()
      this.hands.reset()
      this.camera.dispose()
      this.started = false
      return
    }
    const permission = await navigator.permissions?.query({ name: 'camera' }).catch(() => undefined)
    if (document.hidden || this.disposed) return
    if (permission && permission.state !== 'granted') {
      this.failed = true
      this.message('failed')
      return
    }
    this.failed = false
    this.redraw()
  }

  private message(status: keyof typeof messages) {
    const scanning = status === 'scan' || status === 'rescan'
    this.hands.scanning = scanning
    this.scanCard.update(scanning, this.coach?.scanned, this.failed && this.rescan
      ? { action: 'learn-enter-current', text: 'Enter the colors' } : undefined)
    if (this.coach?.screen.phase === 'done' && !scanning) status = 'solved'
    if (status === 'lost' || status === 'baseline') this.lostSince ??= performance.now()
    else this.lostSince = undefined
    this.panel.classList.toggle('manual', this.failed || status === 'confirm' ||
      (this.lostSince !== undefined && performance.now() - this.lostSince >= 2500))
    const phase = this.failed ? 'failed' : scanning && this.rescan ? 'rescan' : this.notice.value ?? status
    this.panel.dataset.phase = phase
    if (this.status.textContent !== messages[phase]) this.status.textContent = messages[phase]
  }

  private observe(frame: Frame) {
    const coach = this.coach
    if (!coach || document.hidden || this.failed) return
    if (frame.full) this.check.see(frame.at, frame.full, frame.detail)
    const place = coach.place
    const { right } = this.hands
    const decision = coach.read(frame, right === undefined ? undefined : !right)
    if (decision.state) {
      recordScan(this.recording, { scanned: decision.state })
      this.rescan = false
      this.notice.show(decision.state === coach.screen.state ? 'matched' : 'found', () => {
        if (!this.scanning) this.message('watching')
      })
    }
    if (decision.moves) this.recording?.add({ turned: decision.moves })
    if (decision.confirm) this.recording?.add({ held: coach.screen.target ?? coach.screen.hold })
    this.log.push({ ...frame, screen: coach.screen, id: this.id, place, decision })
    this.trim(frame.at)
    // Once we see how the cube is held, nobody has to confirm it.
    const status = decision.status === 'confirm' && right !== undefined ? (right ? 'checking' : 'hold') : decision.status
    this.message(!coach.screen.find && frame.at < this.feedbackUntil && status === 'watching' ? 'got' : status)
    if (!decision.moves && !decision.confirm && !decision.state) return
    this.check.pass()
    if (decision.confirm || coach.place !== place) this.hands.lineUp(coach.screen.target ?? coach.screen.hold)
    this.place = coach.place
    this.feedbackUntil = frame.at + 650
    this.exit = 'live'
    this.advance(decision)
  }

  // On a screen about the hold, a steady right one goes on by itself.
  private held() {
    const screen = this.coach?.screen
    if (!screen || this.scanning || document.hidden || !asksHold(screen)) return
    this.confirm(screen.target ?? screen.hold)
    this.recording?.add({ held: screen.target ?? screen.hold })
    this.check.pass()
    this.manual = false // seen, not just said: a turn may follow at once
    this.feedbackUntil = performance.now() + 650
    this.exit = 'live'
    this.advance({ status: 'got', confirm: true })
  }

  private trim(at: number) {
    const oldest = Math.min(at - 180000, this.recording?.began ?? Infinity)
    while (this.screens.length > 1 && this.screens[1].at < oldest) this.screens.shift()
    while (this.log.length && this.log[0].at < oldest) this.log.shift()
  }

  // The buttons of the panel and Re-scan.
  action(name: string) {
    if (name === 'learn-log') this.save()
    else if (name === 'learn-record') this.record()
    else if (name === 'learn-flip') {
      this.flip()
      this.redraw()
    } else if (name === 'learn-rescan' || name === 'learn-cancel-scan') {
      const { scanning } = this
      if (name === 'learn-cancel-scan' && !scanning) return true
      this.leaving('button or key')
      this.rescan = rescanAction(name, scanning)!
      this.redraw()
    } else return false
    return true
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
    this.trim(performance.now())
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
      { frames: this.log.slice(), screens: this.screens.slice() },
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
  show(container: Element, screen: Screen, address: string, half?: Quaternion) {
    // Keep normal turn tracking during automatic recovery. A requested
    // scan must orient by centers alone, even for the very first sample.
    this.hands.centersOnly = this.rescan
    if (this.rescan) screen.rescan = true
    if (this.here?.address !== address) {
      const prev = this.screens.at(-1)
      if (prev) {
        prev.left = this.exit
        this.recording?.add({ left: this.exit })
      }
      this.screens.push({ at: performance.now(), address, screen })
      this.exit = 'live'
    }
    this.here = { address, screen }
    this.recording?.screen(this.here)
    container.append(this.panel)
    this.check.draw()
    const hold = screen.wideGrip || screen.phase === 'done' ? undefined : screen.target ?? screen.hold
    this.hands.wide = !!(screen.wideTurn || screen.wideGrip)
    this.hands.show(container, screen.state, hold, asksHold(screen), half)
    if (this.manual && screen.phase === 'turn') screen.anchor = true
    this.manual = false
    this.screenAt = performance.now()
    this.id++
    this.coach = new FollowCamera(this.engine, screen, this.palette, this.place)
    this.message(this.rescan ? 'rescan' : asksHold(screen) ? 'camera' :
      screen.phase === 'placed' || performance.now() < this.feedbackUntil ? 'got' : 'watching')
    if (document.hidden) return
    if (!this.started) {
      this.started = true
      void this.camera.start()
    }
  }

  dispose() {
    this.disposed = true
    this.sleep()
    this.check.dispose()
    this.notice.clear()
    this.scanCard.dispose()
    this.recording?.stop()
    document.removeEventListener('visibilitychange', this.visibility)
    this.hands.dispose()
    this.camera.dispose()
    this.coach = undefined
  }
}
