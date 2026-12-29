import '../live.css'
import { keepAwake } from '../awake'
import { Camera, isRear } from '../camera'
import type { RGB } from '../engine'
import { setLive } from '../live-choice'
import type { BoxView } from '../pose/box-reader'
import { mirrorTool, t, tool } from '../ui'
import type { BigScreen } from './big-follow'
import { holdOf } from './big-visibility'
import { CameraCheck } from './camera-check'
import type { Screen } from './follow-camera'
import { Hands } from './hands'
import { HoldPicture, HoldSetup, HoldTrouble, holdTitle, readHold } from './hold-setup'
import { asksHold, BigReader, SmallReader, type Mode, type Outcome, type Picture, type Reader } from './live-readers'
import { liveWords } from './live-words'
import { Outline } from './outline'
import { canRecord, download, Recording } from './record'
import { ScanCard, ScanNotice } from './rescan'
import { SideHint } from './side-hint'
import type { CameraStep } from './step-page'
import { turnBig } from '../big-moves'

type Entry = Picture & { id: number; screen: Screen }

// The camera beside a step. It asks its reader what a picture says, and does
// the same with the answer on every cube.
export class Live {
  readonly camera: Camera
  readonly outline: Outline
  readonly hint = new SideHint()
  readonly scanNotice = new ScanNotice()
  readonly reader: Reader
  hands?: Hands
  frames: Entry[] = []
  id = 0
  failed = false
  disposed = false
  private n: Mode['n']
  private panel = document.createElement('aside')
  private status: Element
  private scanText: Element
  private scanCard: ScanCard
  private recording?: Recording
  private here?: { address: string; screen: BigScreen }
  private check: CameraCheck
  private holdTrouble: HoldTrouble
  private sleep = keepAwake()
  private setup?: { finish: () => void; steady: HoldSetup; picture: HoldPicture }
  private started = false

  constructor(mode: Mode, public palette?: RGB[]) {
    const n = this.n = mode.n, big = n === 3 ? 0 : n
    this.holdTrouble = mode.holdTrouble ?? new HoldTrouble()
    this.panel.className = big ? 'live-panel big' : 'live-panel'
    // The big one has less room: a scan takes the place of the status.
    this.panel.innerHTML = `<div class="live-window"><div class="live-feed"></div></div>
      <div class="live-tools row">
        <button data-action="learn-log"></button>
        ${canRecord() ? '<button class="tool record" data-action="learn-record"><i></i><span></span></button>' : ''}
        ${tool('learn-flip', '', 'SwitchCamera')}${mirrorTool()}
      </div><div class="live-status" role="status"></div>${big ? '<div class="live-rescan-card"><div role="status"></div></div>' : ''}`
    this.status = this.panel.querySelector('.live-status')!
    const card = this.panel.querySelector('.live-rescan-card')
    this.scanText = card?.firstElementChild ?? this.status
    this.scanCard = new ScanCard(card ?? this.panel)
    this.camera = new Camera((full, _, at, detail, view, fit) => this.observe({ at, full, detail, view, fit }), () => {}, () => {
      this.started = false
      this.failed = true
      setLive(false)
      this.message()
      if (this.setup) {
        this.setup = undefined
        this.reader.redraw()
      }
    }, () => this.reader.token, false, big)
    this.camera.attach(this.panel.querySelector('.live-feed')!, this.button('mirror'))
    this.camera.palette = palette
    this.outline = new Outline(this.panel, n)
    this.check = new CameraCheck(this.panel, n)
    this.reader = mode.n === 3 ? new SmallReader(this, mode) : new BigReader(this, mode)
    document.addEventListener('visibilitychange', this.visibility)
  }

  get video() { return this.panel.querySelector('video')! }
  get rear() { return isRear(this.camera.stream?.getVideoTracks()[0]) }
  get address() { return this.here?.address }
  get scanning() { return !!this.reader.scan }
  get rescan() { return this.scanning && this.reader.scan!.phase !== 'scan' } // the learner asked for it
  get wrongHold() { return this.hands?.right === false }
  get canSetUp() { return !this.failed }
  get settingUp() { return !!this.setup }
  get recordingActive() { return !!this.recording }
  get realigning() { return !!this.panel.parentElement?.classList.contains('realign-hold') }
  get needsHold() { return !this.failed && !!this.reader.needsHold }
  get lessonHold() { return this.needsHold ? this.reader.lessonHold?.seen : undefined }
  carriesHold(state: string) { return !this.failed && this.reader.lessonHold?.want === holdOf(state) }

  private button(action: string) {
    return this.panel.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)!
  }

  private label(action: string, text: string) {
    const button = this.button(action)
    button.title = button.ariaLabel = text
  }

  handsForStep() {
    return this.hands ??= new Hands(this.video, this.palette, () => {
      // The tracker sees the cube held right for a while, maybe before the reader does.
      const { screen, waiting } = this.reader
      if (screen && asksHold(screen) && !waiting && !this.setup && !this.scanning && !this.failed && !document.hidden) this.settled()
    }, (row, at) => {
      if (!this.failed && !document.hidden) this.reader.pose?.(row, at)
    }, this.n)
  }

  start() {
    if (this.started || this.failed || document.hidden || this.disposed) return
    this.started = true
    void this.camera.start()
  }

  rescanAction(name: string) {
    if (name !== 'learn-rescan' && name !== 'learn-cancel-scan') return false
    const next = name === 'learn-rescan' && !this.scanning
    if (!next && !this.scanning) return true
    this.scanNotice.clear()
    const change = next !== this.rescan
    if (!this.reader.rescan(next)) return false
    if (change) this.record({ rescan: next ? 'started' : 'cancelled' })
    return true
  }

  // The reader knows the whole cube again.
  scanned(text: string) {
    this.setup = undefined
    this.check.pass()
    this.scanNotice.show(text, () => this.message(), 4500)
  }

  private visibility = () => {
    if (!document.hidden) return void this.reader.resume()
    this.pause()
    this.camera.dispose()
    this.started = false
  }

  private pause() {
    this.recording?.stop()
    this.hands?.reset()
    this.outline.clear()
    this.holdTrouble.interrupt()
    this.reader.pause?.()
  }

  // Two sides say it is another cube. Keep the button as it is while they aim.
  private strange() {
    const text = t('This doesn’t look like the cube I know.', 'Das sieht nicht nach dem Würfel aus, den ich kenne.')
    const again = t('Scan it again?', 'Neu scannen?')
    if (this.status.textContent === text + again) return
    const button = document.createElement('button')
    // The page has one for this already, by either name.
    button.dataset.action = document.querySelector('[data-action="learn-rescan"]') ? 'learn-rescan' : 'check'
    button.textContent = again
    this.status.replaceChildren(text, button)
  }

  // Say how it stands: the one place for what Live writes on the page.
  message() {
    const { reader: { scan, facts }, failed, scanNotice: { value: notice }, here } = this, screen = here?.screen
    const { classList, dataset } = this.panel, { status } = facts
    if (this.hands) this.hands.scanning = !!scan
    this.scanCard.show(scan)
    const strange = !!facts.strange && !notice && !failed && !scan
    dataset.phase = scan?.phase ?? (failed ? 'failed' : strange ? 'strange' : status ?? 'watch')
    classList.toggle('scan-updated', !!notice && !scan)
    classList.toggle('manual', failed || strange || !!facts.manual || status === 'confirm' || status === 'slip' || status === 'back')
    const asking = failed || strange || scan || this.setup || facts.needsHold ? undefined : facts.tip
    this.hint.show(asking, asking && screen?.move ? turnBig(screen.state, screen.move) : '')
    if (strange) return this.strange()
    const text = scan?.words ?? liveWords({ ...facts, failed, notice, screen, trouble: this.holdTrouble.words, goal: screen ? this.reader.goal(screen) : '' })
    const line = scan ? this.scanText : this.status
    if (line.textContent !== text) line.textContent = text
  }

  show(container: Element, { screen, address, finish, half }: Omit<CameraStep, 'live'>, hands = false) {
    const { reader } = this
    container.append(this.panel)
    if (!finish || this.failed || !screen) {
      if (this.setup) reader.since = performance.now()
      this.setup = undefined
    } else if (this.setup) this.setup.finish = finish
    else {
      this.setup = { finish, steady: new HoldSetup(), picture: new HoldPicture() }
      this.setup.picture.show(undefined, 'missing', true, false, holdTitle(reader.goal(screen)))
    }
    this.panel.classList.toggle('setting-up', !!this.setup)
    this.check.draw()
    this.button('learn-log').textContent = t('Save log', 'Log spei\u00adchern')
    this.label('learn-flip', t('Switch camera', 'Kamera wechseln'))
    this.label('mirror', t('Mirror camera preview', 'Kamerabild spiegeln'))
    this.outline.label()
    if (canRecord()) this.recordLabel()
    reader.show(screen, address)
    if (screen && (hands || reader.ownHands)) {
      const { phase, wideGrip, wideTurn, move } = screen, card = this.handsForStep()
      card.wide = !!(wideTurn || wideGrip || move?.includes('w'))
      card.show(container, reader.inHands(screen), wideGrip || phase === 'done' ? undefined : reader.goal(screen),
        asksHold(screen), half, this.setup?.picture.element)
    }
    this.hint.redrawn()
    this.message()
    this.hint.redrawn() // The page draws its cube after this.
    this.start()
  }

  track(screen: BigScreen, address: string) {
    this.here = { address, screen }
    this.recording?.screen(this.here)
    this.id++
  }

  observe(picture: Picture) {
    const { reader, reader: { screen } } = this, { at, full, detail } = picture
    if (document.hidden || this.failed) return
    if (full && screen && !this.rescan) this.check.see(at, full, detail, this.camera.zoom?.cube)
    const seen = reader.read(picture)
    if (!seen || !screen) return
    const { view, fit, ...frame } = picture
    this.frames.push({ ...frame, screen, id: this.id, ...seen.entry })
    const oldest = Math.min(at - 180000, this.recording?.began ?? Infinity)
    while (this.frames[0].at < oldest) this.frames.shift()
    const ready = seen.aim && this.aim(at, seen.aim)
    if (seen.notice) this.scanNotice.show(seen.notice, () => this.message())
    if (seen.go) {
      if (seen.turned) this.holdTrouble.turned(at, reader.since)
      if (seen.log) this.record(seen.log)
      this.check.pass()
      seen.go()
    } else if (ready) this.settled()
    else {
      this.message()
      seen.after?.()
    }
  }

  // How they hold it: help on the start screen. True once it has been right for a while.
  aim(at: number, { box, held, slow }: NonNullable<Outcome['aim']>) {
    const hold = readHold(box, this.n), help = hold?.help ?? 'missing', { setup, here } = this
    this.holdTrouble.read(at, hold?.steep)
    if (!setup || this.scanning) return false
    setup.steady.read(at, help, held, slow)
    setup.picture.show(hold && box, help, hold?.right, this.button('mirror').getAttribute('aria-pressed') === 'true',
      held ? undefined : holdTitle(this.reader.goal(here!.screen)))
    this.hands?.setupRight(held && help === 'good')
    return setup.steady.ready
  }
  // They hold it right.
  settled() {
    const { setup, reader, reader: { screen } } = this
    if (!screen) return
    this.check.pass()
    if (setup && !asksHold(screen)) return setup.finish()
    this.setup = undefined
    const goal = reader.goal(screen)
    this.record({ held: goal })
    reader.held(goal)
  }

  action(name: string) {
    if (this.rescanAction(name)) return true
    if (name === 'learn-log') download(new Blob([JSON.stringify(this.capture())], { type: 'application/json' }), this.reader.names.log)
    else if (name === 'learn-record') this.toggleRecording()
    else if (name === 'learn-flip') this.flip()
    else if (name === 'learn-undone') this.reader.undone?.()
    else return false
    return true
  }

  private capture(began?: number) {
    const since = began ?? performance.now() - 180000
    return { palette: this.palette, frames: this.frames.filter(frame => frame.at >= since), ...began && { began }, ...this.reader.logged(since) }
  }

  record(event: object) { this.recording?.add(event) }

  private recordLabel(time?: string) {
    const button = this.button('learn-record')
    if (time !== undefined) button.querySelector('span')!.textContent = time
    this.label('learn-record', button.classList.contains('on') ? t('Stop and save', 'Stoppen und speichern') : t('Record', 'Aufnehmen'))
  }

  private toggleRecording() {
    const button = this.button('learn-record')
    button.blur()
    if (this.recording) return this.recording.stop()
    const stream = this.camera.stream, { names } = this.reader
    if (!stream?.active || !this.here) return
    this.recording = new Recording(stream, this.here, time => {
      if (time === undefined) {
        this.recording = undefined
        if (this.here?.screen.phase === 'done' && !this.disposed) queueMicrotask(() => {
          if (!this.disposed) this.reader.redraw()
        })
      }
      button.classList.toggle('on', time !== undefined)
      this.recordLabel(time ?? '')
    }, since => this.capture(since), this.capture(), names.video, names.copy ? this.video : undefined)
    if (this.rescan) this.record({ rescan: 'started' })
  }

  flip() {
    this.failed = false
    this.pause()
    this.started = true
    void this.camera.flip()
    this.reader.flip()
    this.message()
  }

  dispose() {
    this.disposed = true
    document.removeEventListener('visibilitychange', this.visibility)
    if (this.rescan) this.record({ rescan: 'cancelled' })
    this.reader.dispose()
    this.holdTrouble.interrupt()
    this.scanNotice.clear()
    this.scanCard.dispose()
    this.recording?.stop()
    this.sleep()
    this.check.dispose()
    this.outline.clear()
    this.hands?.dispose()
    this.hint.clear()
    this.camera.dispose()
  }
}
