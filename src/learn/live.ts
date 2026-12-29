import { Quaternion, Vector3 } from 'three'
import '../live.css'
import { FollowCamera, type Decision, type Frame, type Screen } from './follow-camera'
import { camera as projection, project, sides } from '../pose/geometry'
import { facing } from '../pose/box'
import type { Reading } from '../pose/pipeline'
import { byCenter } from './method'
import { keepAwake } from '../awake'
import { Camera, isRear, type ScanTiming } from '../camera'
import { faces, type Detection, type Engine, type RGB } from '../engine'
import { setLive } from '../live-choice'
import type { Big } from '../size'
import type { BoxView } from '../pose/box-reader'
import { colorName, mirrorTool, t, tool } from '../ui'
import { liveBudget } from './live-budget'
import { Hands } from './hands'
import { BigFollow, Viewpoint, type BigFrame, type BigScreen, type Read } from './big-follow'
import { holdOf } from './big-visibility'
import { regrip } from './grips'
import { CameraCheck } from './camera-check'
import { canRecord, download, Recording } from './record'
import { inverseOf, turnBig } from '../big-moves'
import { sliceFix } from './big-slips'
import { slipWords } from './slip-words'
import { SideHint } from './side-hint'
import { Outline } from './outline'
import { Stranger } from './stranger'
import { tipWords } from './side-words'
import { HoldPicture, HoldSetup, HoldTrouble, holdTitle, nameFront, readHold } from './hold-setup'
import { BoxTiles } from './box-turns'
import { BigScan } from '../big-scan'
import type { PairFit } from '../pose/pair-fit'
import { rememberPalette } from '../palette'
import { rescanAction, ScanCard, scanInstruction, ScanNotice } from './rescan'

// `busy`: Live was still thinking about earlier pictures.
type Entry = BigFrame & { id: number; busy?: true; stranger?: true; screen: BigScreen; decision: Read; palette?: RGB[] | null; afterScan?: true }

export type Rescan = {
  engine: Engine
  accept: (state: string, palette: RGB[], ready: (where?: string) => void, wanted: () => boolean, failed: () => void) => void
}

// `made` is all the learner turned, `move` what to turn now, from `state`.
export type Fix = { kind: 'half' | 'reverse' | 'more' | 'fewer' | 'extra' | 'missing' | 'back' | 'other' | 'after'; made: string[]; move: string; state: string; hold?: string }

export const cubeFound = () => t(
  'I know your cube again. We’ll go on from here.', 'Ich kenne deinen Würfel wieder. Von hier geht’s weiter.')

const noCamera = () => t('No camera. You can still use the buttons.', 'Keine Kamera. Du kannst die Schaltflächen weiterhin benutzen.')
const turnToHold = (hold: string) => {
  const [top, front] = [...hold].map(colorName)
  return t(`Turn the whole cube: ${top.toLowerCase()} on top, ${front.toLowerCase()} facing you.`,
    `Dreh den ganzen Würfel: ${top} oben, ${front} zu dir.`)
}
const checking = () => t('Checking…', 'Prüfe…')
const watching = () => t('Watching your turn.', 'Ich beobachte deine Drehung.')
const scanHelp = () => t(scanInstruction, 'Dreh den Würfel langsam, damit ich alle Seiten sehe.')
const words3 = {
  scan: () => t("This isn't the cube I expect. Turn it around so I can see all sides.", 'Ich erkenne den Würfel nicht. Dreh ihn, damit ich alle Seiten sehe.'),
  rescan: scanHelp,
  watching, checking,
  got: () => t('Got it!', 'Erkannt!'),
  camera: () => t('Hold your cube up to the camera.', 'Halte den Würfel vor die Kamera.'),
  tilt: () => t('Tilt the cube so I can see the top and a side.', 'Neige den Würfel, damit ich die Oberseite und eine Seite sehe.'),
  solved: () => t('You solved the cube!', 'Du hast den Würfel gelöst!'),
  lost: () => t('I lost track. Turn your cube slowly so I can see a few sides.', 'Ich sehe den Stand nicht mehr. Dreh den Würfel langsam, damit ich ein paar Seiten sehe.'),
  baseline: () => t('Show me your cube for a moment.', 'Zeig mir kurz deinen Würfel.'),
  hold: () => t('Hold your cube like the picture.', 'Halte den Würfel wie im Bild.'),
  confirm: () => t('Confirm the hold once so I can learn your view.', 'Bestätige die Haltung einmal, damit ich deine Sicht kenne.'),
  failed: noCamera,
}
const asksHold = ({ phase, target }: Screen) => !!target || phase === 'grasp' || phase === 'yellow'
type SmallEntry = Frame & { id: number; screen: Screen; place?: string; decision: Decision }

type Mode =
  | { n: 3; engine: Engine; advance: (decision: Decision, scanned?: boolean) => void; redraw: () => void }
  | { n: Big; advance: (count: number) => void; name?: string; changed?: (decision?: Read) => void;
      resume?: (state: string) => void; holdTrouble?: HoldTrouble; rescan?: Rescan }

export class Live {
  private camera: Camera
  private coach?: BigFollow
  private panel = document.createElement('aside')
  private status = document.createElement('div')
  private recording?: Recording
  private here?: { address: string; screen: Screen }
  private hands?: Hands
  shown?: BigScreen
  private frames: (Entry | SmallEntry)[] = []
  private timings: (ScanTiming & { trackerHz: number })[] = []
  private viewpoint = new Viewpoint()
  private sides = new Map<string, number>()
  private id = 0
  private thinking?: ReturnType<typeof setTimeout>
  private failed = false
  private check: CameraCheck
  private outline: Outline
  private holdTrouble: HoldTrouble
  private stranger = new Stranger()
  private sleep = keepAwake()
  private hint = new SideHint()
  private watching = performance.now()
  private readable = -Infinity
  private help?: string
  private health?: ReturnType<typeof setInterval>
  private notice?: { until: number; text: string }
  private setup?: { finish: () => void; steady: HoldSetup; picture: HoldPicture; sides?: BigFollow }
  private scan?: { collector: BigScan; accept: Rescan['accept']; at: number; waiting?: string }
  private scanText = document.createElement('div')
  private scanCard: ScanCard
  private scanNotice = new ScanNotice<string>()
  private scanPanel = document.createElement('div')
  private afterScan?: true

  private reader?: FollowCamera
  private screens: { at: number; address: string; screen: Screen; left?: string }[] = []
  private screenAt = 0
  private started = false
  private disposed = false
  private lostSince?: number
  private feedbackUntil = 0
  private manual = false
  private place?: string
  private exit = 'live'
  private requested = false

  constructor(private mode: Mode, private palette?: RGB[]) {
    const { n } = mode
    this.holdTrouble = mode.n === 3 ? new HoldTrouble() : mode.holdTrouble ?? new HoldTrouble()
    this.panel.className = n === 3 ? 'live-panel' : 'live-panel big'
    this.status.className = 'live-status'
    this.status.role = 'status'
    this.panel.innerHTML = `<div class="live-window"><div class="live-feed"></div></div>
      <div class="live-tools row">
        <button data-action="learn-log"></button>
        ${canRecord() ? '<button class="tool record" data-action="learn-record"><i></i><span></span></button>' : ''}
        ${tool('learn-flip', '', 'SwitchCamera')}${mirrorTool()}
      </div>`
    this.scanPanel.className = 'live-rescan-card'
    this.scanText.role = 'status'
    this.scanPanel.append(this.scanText)
    this.panel.append(this.status)
    if (n !== 3) this.panel.append(this.scanPanel)
    this.scanCard = new ScanCard(n === 3 ? this.panel : this.scanPanel)
    this.camera = new Camera((full, _, at, detail, box, fit) => {
      if (n === 3) return this.observeSmall({ at, full, detail })
      const seen = this.outline.see(box, this.palette)
      if (this.scan) return this.scanFrame(full, at, fit)
      this.observe({ at, full, ...seen && nameFront(seen, box!) }, box)
    }, () => {}, () => {
      this.started = false
      this.failed = true
      setLive(false)
      if (n === 3) this.smallMessage('failed')
      else this.message({ status: 'lost' })
      if (this.setup) {
        this.setup = undefined
        this.redraw()
      }
    }, () => this.scan ?? this.coach ?? this.reader, false, n === 3 ? 0 : n)
    this.camera.attach(this.panel.querySelector('.live-feed')!, this.button('mirror'))
    this.outline = new Outline(this.panel, n)
    this.check = new CameraCheck(this.panel, n)
    this.camera.palette = palette
    if (n !== 3) {
      this.camera.tiles = () => this.outline.time(!!this.setup)
      this.camera.timing = sample => {
        this.timings.push({ ...sample, trackerHz: this.hands?.trackerHz ?? 0 })
        if (!sample.dropped) liveBudget.sample(sample.at, sample.age)
      }
      this.health = setInterval(() => this.checkRate(), 1000)
      this.start()
    }
    document.addEventListener('visibilitychange', this.visibility)
  }

  private get n() { return this.mode.n }
  private handsForStep() {
    const n = this.n
    return this.hands ??= new Hands(this.panel.querySelector('video')!, this.palette, () => {
      if (n === 3) this.heldSmall()
      else this.held()
    }, (at, stickers) => {
      const coach = this.reader
      if (!coach || (!coach.screen.rescan && coach.screen.phase !== 'turn') || at < this.screenAt || performance.now() - at > 300) return
      this.observeSmall({ at, pose: coach.classify(stickers) })
    }, n, [t('In your hands', 'In deinen Händen'), t('Your side', 'Deine Seite'), t('Far side', 'Andere Seite')],
      n === 3 ? (row, at) => this.smallPose(row, at) : undefined)
  }
  private redraw() {
    if (this.mode.n === 3) this.mode.redraw()
    else this.mode.changed?.()
  }

  get rescan() { return this.requested || !!this.scan }
  get scanning() { return this.rescan || !!this.hands?.scanning }
  get wrongHold() { return this.hands?.right === false }
  leaving(how: string) {
    if (this.mode.n !== 3) return
    this.exit = how
    this.requested = false
  }

  private start() {
    if (this.started || this.failed || document.hidden || this.disposed) return
    this.started = true
    void this.camera.start()
  }

  get canSetUp() { return !this.failed }
  get settingUp() { return !!this.setup }
  get recordingActive() { return !!this.recording }
  get needsHold() { return !this.failed && this.coach?.needsHold && !this.fix }
  get lessonHold() { return this.needsHold ? this.viewpoint.lessonHold?.seen : undefined }
  carriesHold(state: string) { return !this.failed && this.viewpoint.lessonHold?.want === holdOf(state) }
  skipHold() { this.coach?.skipHold() }

  rescanAction(name: string) {
    const next = rescanAction(name, this.scanning)
    if (next === undefined) return false
    if (!next && !this.scanning) return true
    if (this.mode.n === 3) {
      this.scanNotice.clear()
      if (next !== this.requested) this.recording?.add({ rescan: next ? 'started' : 'cancelled' })
      this.leaving('button or key')
      this.requested = next
      this.redraw()
      return true
    }
    if (!this.mode.rescan || next && this.failed) return false
    if (next) {
      const { engine, accept } = this.mode.rescan
      this.scan = { collector: new BigScan(engine, this.mode.n, true), accept, at: performance.now() }
      this.scanNotice.clear()
      this.recording?.add({ rescan: 'started' })
      clearTimeout(this.thinking)
      this.thinking = undefined
      this.hint.clear()
      if (this.hands) this.hands.scanning = true
      this.drawScan()
    } else if (this.scan) {
      this.endScan()
      this.recording?.add({ rescan: 'cancelled' })
      this.watching = performance.now()
      this.message(this.coach?.current)
    }
    return true
  }

  private endScan() {
    this.scan = undefined
    if (this.camera.pair && this.camera.zoom) this.camera.zoom.look = {}
    this.camera.pair = false
    this.camera.rivals = undefined
    this.scanCard.update(false)
    this.scanCard.button(false)
    if (this.hands) this.hands.scanning = false
  }

  private drawScan() {
    const scan = this.scan!
    const { samples, draft } = scan.collector
    const missing = [...faces].filter(face => !samples[face])
    const pair = !draft?.uncertain && draft?.alternatives && draft.seam
    const colors = [...(draft?.uncertain || pair || (draft?.alternatives ? draft.loose : '') || '')].map(colorName)
    const show = colors.join(', ')
    const text = this.failed ? t('No camera. Enter the colors to continue.', 'Keine Kamera. Gib die Farben ein.') :
      scan.waiting ?? (pair ? t(`Show these sides together: ${show}.`, `Zeig diese Seiten zusammen: ${show}.`)
        : colors.length ? t(`Show these sides again: ${show}.`, `Zeig diese Seiten noch einmal: ${show}.`)
        : draft ? t('The colors are unclear. Show the sides again.', 'Die Farben sind nicht eindeutig. Zeig die Seiten noch einmal.')
        : missing.length === 1 ? t(`Show the side with the ${colorName(missing[0]).toLowerCase()} center.`, `Zeig die Seite mit ${colorName(missing[0])} in der Mitte.`)
        : scanHelp())
    if (this.scanText.textContent !== text) this.scanText.textContent = text
    this.panel.dataset.phase = 'rescan'
    this.scanCard.button(true)
    this.scanCard.update(true, [...faces].map(face => samples[face]), {
      action: 'learn-enter-current', text: t('Edit colors by hand', 'Farben von Hand bearbeiten'),
    })
  }

  private scanFrame(full: Detection[], at: number, fit?: PairFit) {
    const scan = this.scan!
    if (scan.waiting || at < scan.at || document.hidden || this.failed) return
    const { collector } = scan
    const update = collector.observe(full, false, fit)
    const result = collector.accept(update)
    if (result) {
      const { state, palette } = result
      scan.waiting = t('Cube scanned. Finding your place…', 'Würfel gescannt. Ich suche deinen Platz…')
      this.drawScan()
      scan.accept(state, palette, where => {
        if (this.scan !== scan) return
        this.endScan()
        this.recording?.add({ rescan: 'accepted', scanned: state, palette })
        this.camera.palette = this.palette = palette
        this.afterScan = true
        rememberPalette(this.n, palette)
        this.viewpoint = new Viewpoint()
        this.sides.clear()
        this.setup = undefined
        this.shown = undefined
        this.coach = undefined
        this.check.pass()
        this.scanNotice.show(t('Cube updated.', 'Würfel aktualisiert.') + (where ? ' ' + where : ''),
          () => this.message(this.coach?.current), 4500)
        this.message()
      }, () => this.scan === scan, () => {
        scan.waiting = t('I couldn’t find a place to continue. Cancel or edit the colors.', 'Ich konnte keinen passenden Schritt finden. Brich ab oder bearbeite die Farben.')
        this.drawScan()
      })
      return
    }
    if (update !== undefined) {
      const { draft, rivals, samples } = collector
      const pair = !!draft && draft.alternatives > 1 && !!draft.loose
      if (this.camera.pair !== pair && this.camera.zoom) this.camera.zoom.look = {}
      this.camera.pair = pair
      this.camera.rivals = pair && rivals.length > 1 ? {
        cubes: rivals.map(r => r.state), palette: [...faces].map(f => samples[f][this.n ** 2 >> 1]),
      } : undefined
      this.drawScan()
    }
  }

  private button(action: string) {
    return this.panel.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)!
  }

  // After a break look for the turn afresh, and don't leave a wrong turn on show.
  private interrupt() {
    const { coach, fix } = this
    this.holdTrouble.interrupt()
    if (!coach) return
    coach.interrupt()
    this.message(coach.current)
    if (fix) this.redraw()
  }

  private visibility = async () => {
    if (document.hidden) {
      this.pause()
      this.camera.dispose()
      this.started = false
      return
    }
    if (this.mode.n !== 3) {
      if (!this.failed) this.start()
      return
    }
    const permission = await navigator.permissions?.query({ name: 'camera' }).catch(() => undefined)
    if (document.hidden || this.disposed) return
    this.failed = !!permission && permission.state !== 'granted'
    if (this.failed) this.smallMessage('failed')
    else this.redraw()
  }

  private pause() {
    this.recording?.stop()
    this.hands?.reset()
    this.outline.clear()
    if (this.mode.n !== 3) {
      liveBudget.reset()
      this.interrupt()
    }
  }

  failedPlan() {
    this.notice = undefined
    this.coach = undefined
    this.message({ status: 'lost', unknown: true })
  }

  // Run even if the worker hasn't returned anything. Count deliveries,
  // while the matcher continues to use the original capture times.
  private checkRate() {
    const now = performance.now()
    if (this.scan || !this.coach || document.hidden || this.failed || now - this.watching < 3000) return
    const recent = this.timings.slice(-8).filter(t => !t.dropped && now - t.at - t.age < 3000)
    const help = now - this.readable >= 3000
      ? t('Hold one side flat towards the camera and uncover the edges.', 'Halte eine Seite gerade zur Kamera und lass die Kanten frei.')
      : recent.length < 6
        ? t('Hold the cube still after each turn.', 'Halte den Würfel nach jeder Drehung kurz still.')
        : undefined
    if (this.help === help) return
    this.help = help
    this.message(this.coach.current)
  }

  // Our cube before this turn, after it and after those we know of.
  private cubes({ state, move, nextMoves = [], passed = [], earlier }: BigScreen) {
    const states = [state]
    for (const m of [...move ? [move] : [], ...nextMoves]) states.push(turnBig(states.at(-1)!, m))
    return [...states, ...passed, ...earlier ? [earlier] : []]
  }

  // Two sides say it is another cube. Keep the button as it is while they aim.
  private strange() {
    const text = t('This doesn’t look like the cube I know.', 'Das sieht nicht nach dem Würfel aus, den ich kenne.')
    const again = t('Scan it again?', 'Neu scannen?')
    this.hint.show(undefined, '')
    this.panel.dataset.phase = 'strange'
    this.panel.classList.add('manual')
    if (this.status.textContent === text + again) return
    const button = document.createElement('button')
    // The page has one for this already, by either name.
    button.dataset.action = document.querySelector('[data-action="learn-rescan"]') ? 'learn-rescan' : 'check'
    button.textContent = again
    this.status.replaceChildren(text, button)
  }

  private message({ status, show, beside, slip, unknown, different, top, tip }: Partial<Read> = {}) {
    this.panel.classList.toggle('scan-updated', !!this.scanNotice.value && !this.scan)
    if (this.scan) return this.drawScan()
    if (!this.scanNotice.value && this.stranger.seen && !this.failed && this.coach) return this.strange()
    const asking = this.failed || this.setup || this.needsHold ? undefined : tip, screen = this.here?.screen
    const lowerCamera = (status === 'watching' || status === 'checking') ? this.holdTrouble.words : undefined
    this.hint.show(asking, asking && screen?.move ? turnBig(screen.state, screen.move) : '')
    this.panel.dataset.phase = this.failed ? 'failed' : status ?? 'watch'
    this.panel.classList.toggle('manual', this.failed || status === 'lost' || status === 'slip' || status === 'back')
    const text = this.failed ? noCamera() :
      this.scanNotice.value ? this.scanNotice.value :
      this.notice && performance.now() < this.notice.until ? this.notice.text :
      unknown ? t('These sides don’t match a turn I know. Re-scan the cube.', 'Diese Seiten passen zu keiner bekannten Zugfolge. Scanne den Würfel neu.') :
      this.needsHold && screen ? turnToHold(holdOf(screen.state)) :
      status === 'lost' && show ? this.askWords(show, beside, different) :
      different ? t('Your cube looks different. Show it again or re-scan.', 'Dein Würfel sieht anders aus. Zeig ihn noch einmal oder scanne neu.') :
      !status ? t('Camera on. I’ll check your turns.', 'Kamera an. Ich prüfe deine Züge.') :
      tip ? tipWords(tip) :
      lowerCamera ? lowerCamera :
      this.help && !slip && status !== 'back' && status !== 'done' ? this.help :
      status === 'lost' ? t('I lost track. Show the cube or re-scan.', 'Ich sehe den Stand nicht mehr. Zeig den Würfel oder scanne neu.') :
      slip ? slipWords(slip, this.n as Big, this.here?.screen.move) :
      status === 'done' ? t('All centers complete!', 'Alle Mitten fertig!') :
      status === 'tilt' && top ? t('Show the turned side and the top together.', 'Zeig die gedrehte Seite und die Oberseite zusammen.') :
      status === 'tilt' ? t('Show two sides and uncover the edges.', 'Zeig zwei Seiten und lass die Kanten frei.') :
      status === 'checking' ? checking() :
      status === 'hold' ? turnToHold(holdOf(this.here!.screen.state)) :
      status === 'back' && !this.here!.screen.move ? t('You already hold it like this. Go on with Space.', 'So hältst du ihn schon. Mach mit der Leertaste weiter.') :
      status === 'back' ? t('This turn is already done. Turn it back, or go on with Space.', 'Diesen Zug hast du schon gemacht. Dreh ihn zurück oder mach mit der Leertaste weiter.') :
      show ? t(`Show the side with the ${colorName(show).toLowerCase()} center.`, `Zeig die Seite mit ${colorName(show)} in der Mitte.`) :
      watching()
    if (this.status.textContent !== text) this.status.textContent = text
  }

  private askWords(show: string, beside?: string, different?: boolean) {
    const [side, other] = [show, beside ?? show].map(c => colorName(c))
    const why = different ? t('Your cube looks different.', 'Dein Würfel sieht anders aus.') : t('You turned your own way.', 'Du hast anders gedreht.')
    return why + ' ' + (beside
      ? t(`Show me the ${side.toLowerCase()} and the ${other.toLowerCase()} center together.`, `Zeig mir die Mitten in ${side} und ${other} zusammen.`)
      : t(`Show me the side with the ${side.toLowerCase()} center.`, `Zeig mir die Seite mit ${side} in der Mitte.`))
  }

  // The card "In your hands", as on the 3x3. `half` is the way the big cube
  // turns over on a screen about the hold.
  private showHands(container: Element, { state, phase, move = '' }: BigScreen, half?: Quaternion) {
    // Its tracker goes by the middles, wherever wide turns have taken them.
    const hands = this.handsForStep()
    hands.scanning = !!this.scan
    hands.wide = move.includes('w')
    hands.show(container, turnBig(state, ...regrip(state, 'U', 'F')), phase === 'done' ? undefined : holdOf(state),
      phase === 'grasp', half, this.setup?.picture.element)
  }

  // It sees the cube held right for a while, maybe before the side reader does.
  private held() {
    const screen = this.coach?.screen
    if (this.scan || screen?.phase !== 'grasp' || this.coach!.waiting || this.stranger.seen || document.hidden || this.failed) return
    if (this.setup) return
    this.finishGrasp(screen)
  }

  private finishGrasp(screen: BigScreen) {
    const hold = holdOf(screen.state)
    this.hands?.accept(hold)
    this.recording?.add({ held: hold })
    this.check.pass()
    if (this.mode.n !== 3) this.mode.advance(1)
  }

  // Without a screen the camera stays on, but nothing counts.
  show(container: Element, screen: BigScreen | undefined, address: string, finish?: () => void, half?: Quaternion, hands = false) {
    container.append(this.panel)
    const goal = screen && (this.n === 3 ? screen.target ?? screen.hold : holdOf(screen.state))
    if (!finish || this.failed || !goal) {
      if (this.setup) this.watching = performance.now()
      this.setup = undefined
    } else if (this.setup) this.setup.finish = finish
    else {
      this.setup = { finish, steady: new HoldSetup(), picture: new HoldPicture() }
      this.setup.picture.show(undefined, 'missing', true, false, holdTitle(goal))
    }
    this.panel.classList.toggle('setting-up', !!this.setup)
    this.check.draw()
    this.button('learn-log').textContent = t('Save log', 'Log spei\u00adchern')
    const flip = this.button('learn-flip')
    flip.title = flip.ariaLabel = t('Switch camera', 'Kamera wechseln')
    const mirror = this.button('mirror')
    mirror.title = mirror.ariaLabel = t('Mirror camera preview', 'Kamerabild spiegeln')
    this.outline.label()
    if (canRecord()) this.recordLabel()
    if (this.n === 3 && screen) this.showSmall(container, screen, address, half)
    else {
      this.showBig(screen, address)
      if (screen && hands) this.showHands(container, screen, half)
    }
    this.start()
  }

  private showBig(screen: BigScreen | undefined, address: string) {
    this.hint.redrawn()
    if (screen && screen === this.shown) {
      this.message(this.coach?.current)
      return this.hint.redrawn() // The page draws its cube after this.
    }
    this.watching = performance.now()
    this.help = undefined
    this.shown = screen
    if (!screen) {
      this.coach = undefined
      return this.message()
    }
    this.trackScreen(screen, address)
    this.stranger = new Stranger()
    this.coach = screen.phase === 'done' ? undefined : new BigFollow(screen, this.palette, this.sides, this.viewpoint)
    this.message(this.coach?.current ?? { status: 'done' })
  }

  // The cube as Live sees it after another turn than the one asked for, and the
  // turn that helps: after a half turn, one turn back is the one asked for.
  get fix(): Fix | undefined {
    const { screen, current } = this.coach ?? {}
    if (this.mode.n === 3 || !screen?.move || !current) return
    const { state, move } = screen, { status, slip, undoHold } = current
    if (status === 'back') return { kind: 'back', made: [move], move: inverseOf(move), state: turnBig(state, move) }
    if (status !== 'slip' || !slip) return
    const slice = sliceFix(slip, move, this.mode.n)
    if (slice) return { ...slice, made: [slip.move], state: turnBig(state, slip.move) }
    const made = slip.kind === 'after' ? [move, slip.move] : [slip.move]
    return { kind: slip.kind, made, move: inverseOf(slip.kind === 'half' ? move : slip.move), state: turnBig(state, ...made), hold: undoHold }
  }

  // The learner says it is turned back: look for the turn afresh.
  undone() {
    if (this.scan || !this.coach) return
    this.id++
    this.coach = new BigFollow(this.coach.screen, this.palette, this.sides, this.viewpoint)
    this.message(this.coach.current)
    this.redraw()
  }

  // Between pictures, a little at a time, so that the page stays quick.
  private think = () => {
    this.thinking = this.coach?.think(liveBudget.searchTime) ? setTimeout(this.think, liveBudget.searchRest) : undefined
  }

  private observe(frame: BigFrame, box?: BoxView) {
    const coach = this.coach
    const previousFix = this.fix
    if (this.mode.n === 3 || !coach || document.hidden || this.failed) return
    const hold = readHold(box, this.mode.n)
    if (this.setup) frame.settling = true
    this.holdTrouble.read(frame.at, hold?.steep)
    this.check.see(frame.at, frame.full, undefined, this.camera.zoom?.cube)
    const busy = coach.busy || undefined
    frame.opposite = !isRear(this.camera.stream?.getVideoTracks()[0])
    if ((this.timings.at(-1)?.age ?? 0) >= 350 || frame.at - (this.frames.at(-1)?.at ?? frame.at) >= 400) frame.slow = true
    const wasStranger = this.stranger.seen
    if (frame.box) this.stranger.read(frame.at, frame.box, this.cubes(coach.screen))
    const stranger = this.stranger.seen || undefined
    if (stranger && !wasStranger) {
      coach.interrupt()
      clearTimeout(this.thinking)
      this.thinking = undefined
    }
    const decision: Read = stranger ? { status: 'lost', different: true } : coach.read(frame)
    const setup = this.setup
    if (setup) {
      const goal = holdOf(coach.screen.state)
      // A shuffle is already at its first turn. Whole sides can confirm its hold too.
      if (coach.screen.move) setup.sides ??= new BigFollow({ state: coach.screen.state, hold: coach.screen.hold, phase: 'grasp' }, this.palette)
      const seen = !!(setup.sides?.read(frame) ?? decision).held
      const tiles = frame.box ? BoxTiles.from(frame.box) : undefined
      const visible = tiles?.playerHold(coach.screen.state, frame.opposite)
      const other = frame.corner && BoxTiles.from(turnBig(frame.box!, frame.corner)).playerHold(coach.screen.state, frame.opposite)
      const held = !stranger && (visible ? visible === goal || other === goal ||
        seen && tiles!.playerHolds(coach.screen.state, frame.opposite).includes(goal)
        : seen || !!this.hands?.right)
      this.drawHold(frame.at, goal, box, held, frame.slow)
    }
    if (!stranger && coach.readable) this.readable = performance.now()
    const first = this.frames.at(-1)?.id !== this.id
    this.frames.push({ ...frame, busy, stranger, screen: coach.screen, id: this.id, decision,
      ...(first ? { palette: this.palette ?? null, afterScan: this.afterScan } : {}) })
    this.afterScan = undefined
    this.trim(frame.at)
    if (decision.own && this.mode.resume) {
      this.coach = undefined
      this.notice = { until: performance.now() + 2800, text: cubeFound() }
      this.check.pass()
      this.message({ status: 'checking' })
      this.mode.resume(decision.own.state)
    } else if (decision.advance) {
      const { state, move, nextMoves = [], recover } = coach.screen
      const hold = move && recover ? holdOf(turnBig(state, ...[move, ...nextMoves].slice(0, decision.advance))) : undefined
      this.hint.seen(hold && holdTitle(hold))
      this.check.pass()
      if (coach.screen.phase === 'grasp') this.hands?.accept(holdOf(coach.screen.state))
      if (coach.screen.move) this.holdTrouble.turned(frame.at, this.watching)
      this.recording?.add({ advance: decision.advance })
      this.mode.advance(decision.advance)
    } else {
      if (setup?.steady.ready) {
        if (coach.screen.phase === 'grasp') return this.finishGrasp(coach.screen)
        this.check.pass()
        return setup.finish()
      }
      if (coach.answered === frame.at) {
        const { state, move, recover } = coach.screen
        this.hint.seen(move && recover ? holdTitle(holdOf(turnBig(state, move))) : undefined)
      }
      this.message(decision)
      if (!stranger) this.thinking ??= setTimeout(this.think, liveBudget.searchRest)
      const fix = this.fix
      if (decision.regrasp && !coach.screen.recover || fix?.kind !== previousFix?.kind || fix?.hold !== previousFix?.hold ||
        !!this.needsHold !== !!this.panel.parentElement?.classList.contains('realign-hold')) this.mode.changed?.(decision)
    }
  }

  private drawHold(at: number, goal: string, box: BoxView | undefined, held: boolean, slow?: boolean) {
    const hold = readHold(box, this.n), help = hold?.help ?? 'missing'
    const setup = this.setup!
    setup.steady.read(at, help, held, slow)
    setup.picture.show(hold && box, help, hold?.right, this.button('mirror').getAttribute('aria-pressed') === 'true',
      held ? undefined : holdTitle(goal))
    this.hands?.setupRight(held && help === 'good')
  }

  private smallPose(row: Reading | undefined, at: number) {
    if (at < this.screenAt || this.failed || document.hidden) return
    const screen = this.reader?.screen
    if (!screen) return
    const goal = screen.target ?? screen.hold
    let box: BoxView | undefined
    if (row?.q && row.t && !row.dim) {
      const pose = { q: new Quaternion().fromArray(row.q), t: new Vector3().fromArray(row.t) }
      const video = this.panel.querySelector('video')!
      const ratio = Math.max(video.videoWidth, video.videoHeight) / Math.min(video.videoWidth, video.videoHeight)
      const pixel = (point: Vector3) => project(pose, point, projection(480))
        .map(value => (value - 240) * ratio + 240) as [number, number]
      const relative = isRear(this.camera.stream?.getVideoTracks()[0]) ? faces : 'ULBDRF'
      const angles = sides.map(side => facing(pose, side.face))
      const visible = sides.filter(side => angles[side.face] > .05)
      box = {
        score: row.confidence,
        facing: [...relative].map(face => angles[faces.indexOf(byCenter(goal, face))]),
        sides: visible.map(side => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => pixel(side.at(x, y)))),
        tiles: (row.stickers ?? []).map(([i, rgb]) => {
          const side = sides[Math.floor(i / 9)]
          const [x, y] = pixel(side.at((2 * (i % 3) - 2) / 3, (2 * (Math.floor(i / 3) % 3) - 2) / 3))
          return { i, x, y, rgb, stable: 1 }
        }),
        ms: row.ms,
      }
      this.outline.see(box, this.palette)
    }
    this.holdTrouble.read(at, readHold(box, 3)?.steep)
    if (!this.setup || this.scanning) return
    this.drawHold(at, goal, box, !!box && this.hands?.right === true)
    if (this.setup.steady.ready) {
      if (screen.phase === 'grasp' || screen.phase === 'yellow') {
        this.setup = undefined
        this.heldSmall()
      } else this.setup.finish()
    }
  }

  private smallMessage(status: keyof typeof words3) {
    const scanning = status === 'scan' || status === 'rescan'
    if (this.hands) this.hands.scanning = scanning
    this.scanCard.button(scanning)
    this.scanCard.update(scanning, this.reader?.scanned, this.failed && this.rescan
      ? { action: 'learn-enter-current', text: t('Enter the colors', 'Gib die Farben ein') } : undefined)
    if (this.reader?.screen.phase === 'done' && !scanning) status = 'solved'
    if (status === 'lost' || status === 'baseline') this.lostSince ??= performance.now()
    else this.lostSince = undefined
    this.panel.classList.toggle('manual', this.failed || status === 'confirm' ||
      (this.lostSince !== undefined && performance.now() - this.lostSince >= 2500))
    const phase = this.failed ? 'failed' : scanning && this.rescan ? 'rescan' : status
    this.panel.dataset.phase = phase
    this.panel.classList.toggle('scan-updated', !!this.scanNotice.value && !scanning)
    const screen = this.reader?.screen
    const text = this.failed || scanning ? words3[phase]() : this.scanNotice.value ??
      ((phase === 'watching' || phase === 'checking') ? this.holdTrouble.words : undefined) ??
      (phase === 'hold' && screen ? holdTitle(screen.target ?? screen.hold) : words3[phase]())
    if (this.status.textContent !== text) this.status.textContent = text
  }

  private observeSmall(frame: Frame) {
    const coach = this.reader, hands = this.hands
    if (this.mode.n !== 3 || !coach || !hands || document.hidden || this.failed) return
    if (frame.full) this.check.see(frame.at, frame.full, frame.detail)
    const place = coach.place
    const { right } = hands
    const decision = coach.read(frame, right === undefined ? undefined : !right)
    const requested = this.requested
    if (decision.state) {
      this.recording?.add({ scanned: decision.state, ...(requested ? { rescan: 'accepted' } : {}) })
      this.requested = false
      this.scanNotice.show(requested ? t('Cube updated.', 'Würfel aktualisiert.')
        : decision.state === coach.screen.state ? t('Your cube matches the lesson.', 'Dein Würfel passt zur Lektion.') : cubeFound(), () => {
        if (!this.scanning) this.smallMessage('watching')
      })
    }
    if (decision.moves) this.recording?.add({ turned: decision.moves })
    if (decision.moves && coach.screen.move) this.holdTrouble.turned(frame.at, this.screenAt)
    if (decision.confirm) this.recording?.add({ held: coach.screen.target ?? coach.screen.hold })
    this.frames.push({ ...frame, screen: coach.screen, id: this.id, place, decision })
    this.trim(frame.at)
    // Once we see how the cube is held, nobody has to confirm it.
    const status = decision.status === 'confirm' && right !== undefined ? (right ? 'checking' : 'hold') : decision.status
    this.smallMessage(!coach.screen.find && frame.at < this.feedbackUntil && status === 'watching' ? 'got' : status)
    if (!decision.moves && !decision.confirm && !decision.state) return
    this.check.pass()
    if (decision.confirm || coach.place !== place) hands.lineUp(coach.screen.target ?? coach.screen.hold)
    this.place = coach.place
    this.feedbackUntil = frame.at + 650
    this.exit = 'live'
    // Keep the reader's decision in the log. A recognized wrong move can be
    // drawn in the real grip when the independent pose guide saw it steadily.
    const expected = [coach.screen.move, ...coach.screen.nextMoves ?? []]
    const moves = decision.moves
    const wrong = moves?.some((move, i) => {
      const next = expected[i]
      if (move === next) return false
      return !(i === moves.length - 1 && next?.endsWith('2') && move.replace(/'$/, '') === next.slice(0, -1))
    })
    const other = !coach.screen.wideGrip && !coach.screen.wideTurn &&
      wrong && hands.otherHold
    this.mode.advance(other ? { ...decision, wrong: true, regrasp: other } : decision, requested)
  }

  // On a screen about the hold, a steady right one goes on by itself.
  private heldSmall() {
    const screen = this.reader?.screen
    if (!screen || this.setup || this.scanning || this.failed || document.hidden || !asksHold(screen)) return
    this.confirm(screen.target ?? screen.hold)
    this.recording?.add({ held: screen.target ?? screen.hold })
    this.check.pass()
    this.manual = false // seen, not just said: a turn may follow at once
    this.feedbackUntil = performance.now() + 650
    this.exit = 'live'
    if (this.mode.n === 3) this.mode.advance({ status: 'got', confirm: true })
  }

  private trim(at: number) {
    const oldest = Math.min(at - 180000, this.recording?.began ?? Infinity)
    while (this.screens.length > 1 && this.screens[1].at < oldest) this.screens.shift()
    for (const entries of [this.frames, this.timings])
      while (entries.length && entries[0].at < oldest) entries.shift()
  }

  confirm(hold: string) {
    if (this.mode.n !== 3) return
    this.hands?.lineUp(hold)
    this.place = this.reader?.teach(hold, performance.now()) ?? this.place
    this.manual = true
    this.reader = undefined
  }

  // `half` is the way the big cube turns over on a screen about the hold.
  private showSmall(container: Element, screen: Screen, address: string, half?: Quaternion) {
    if (this.mode.n !== 3) return
    const hands = this.handsForStep()
    // Keep normal turn tracking during automatic recovery. A requested
    // scan must orient by centers alone, even for the very first sample.
    hands.centersOnly = this.rescan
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
    this.trackScreen(screen, address)
    const hold = screen.wideGrip || screen.phase === 'done' ? undefined : screen.target ?? screen.hold
    hands.wide = !!(screen.wideTurn || screen.wideGrip)
    hands.show(container, screen.state, hold, asksHold(screen), half, this.setup?.picture.element)
    if (this.manual && screen.phase === 'turn') screen.anchor = true
    this.manual = false
    this.screenAt = performance.now()
    this.reader = new FollowCamera(this.mode.engine, screen, this.palette, this.place)
    this.smallMessage(this.rescan ? 'rescan' : asksHold(screen) ? 'camera' :
      screen.phase === 'placed' || performance.now() < this.feedbackUntil ? 'got' : 'watching')
  }

  private trackScreen(screen: Screen, address: string) {
    this.here = { address, screen }
    this.recording?.screen(this.here)
    this.id++
  }

  action(name: string) {
    if (this.rescanAction(name)) return true
    if (name === 'learn-log') this.save()
    else if (name === 'learn-record') this.record()
    else if (name === 'learn-flip') this.flip()
    else if (name === 'learn-undone' && this.n !== 3) this.undone()
    else return false
    return true
  }

  private capture(since?: number) {
    const { palette } = this
    const frames = this.frames.filter(frame => since === undefined || frame.at >= since)
    const timing = this.n === 3 ? {} : { n: this.n, timings: this.timings.filter(t => since === undefined || t.at >= since) }
    return { palette, frames, ...(since === undefined ? {} : { began: since }), ...timing }
  }

  save() {
    this.trim(performance.now())
    const name = this.n === 3 ? 'learn-live.json' : 'learn-big-live.json'
    download(new Blob([JSON.stringify(this.capture())], { type: 'application/json' }), name)
  }

  private recordLabel(time?: string) {
    const button = this.button('learn-record')
    if (time !== undefined) button.querySelector('span')!.textContent = time
    button.title = button.ariaLabel = button.classList.contains('on')
      ? t('Stop and save', 'Stoppen und speichern') : t('Record', 'Aufnehmen')
  }

  record() {
    const button = this.button('learn-record')
    button.blur()
    if (this.recording) return this.recording.stop()
    const stream = this.camera.stream
    if (!stream?.active || !this.here) return
    this.trim(performance.now())
    const small = this.mode.n === 3
    const name = this.mode.n === 3 ? 'cross' : this.mode.name ?? 'white-line'
    const earlier = { frames: this.frames.slice(), ...(small ? { screens: this.screens.slice() } : { timings: this.timings.slice() }) }
    this.recording = new Recording(stream, this.here, time => {
      if (time === undefined) {
        this.recording = undefined
        if (this.here?.screen.phase === 'done' && !this.disposed) queueMicrotask(() => {
          if (!this.disposed) this.redraw()
        })
      }
      button.classList.toggle('on', time !== undefined)
      this.recordLabel(time ?? '')
    }, since => this.capture(since), earlier, name,
      small ? undefined : this.panel.querySelector('video')!)
    if (this.rescan) this.recording.add({ rescan: 'started' })
  }

  flip() {
    this.failed = false
    this.pause()
    this.viewpoint.pose = this.place = undefined
    this.started = true
    void this.camera.flip()
    if (this.mode.n === 3) {
      if (this.requested && this.reader) {
        this.reader.place = undefined
        this.smallMessage('rescan')
      } else {
        this.reader = undefined
        this.redraw()
      }
    } else if (!this.coach) this.message()
  }

  dispose() {
    this.disposed = true
    document.removeEventListener('visibilitychange', this.visibility)
    if (this.scan) this.rescanAction('learn-cancel-scan')
    else if (this.requested) this.recording?.add({ rescan: 'cancelled' })
    if (this.n !== 3) liveBudget.reset()
    this.holdTrouble.interrupt()
    clearInterval(this.health)
    clearTimeout(this.thinking)
    this.scanNotice.clear()
    this.scanCard.dispose()
    this.recording?.stop()
    this.sleep()
    this.check.dispose()
    this.outline.clear()
    this.hands?.dispose()
    this.hint.clear()
    this.reader = this.coach = undefined
    this.camera.dispose()
  }
}
