import type { Quaternion } from 'three'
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
import { centerOf, holdOf } from './big-visibility'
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
import { recordScan, rescanAction, ScanCard, scanInstruction, ScanNotice } from './rescan'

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

export class BigLive {
  private camera: Camera
  private coach?: BigFollow
  private panel = document.createElement('aside')
  private status = document.createElement('div')
  private recording?: Recording
  private here?: { address: string; screen: BigScreen }
  shown?: BigScreen
  private frames: Entry[] = []
  private timings: (ScanTiming & { trackerHz: number })[] = []
  private viewpoint = new Viewpoint()
  private sides = new Map<string, number>()
  private id = 0
  private thinking?: ReturnType<typeof setTimeout>
  private failed = false
  private check: CameraCheck
  private outline: Outline
  private stranger = new Stranger()
  private sleep = keepAwake()
  private hands?: Hands
  private hint = new SideHint()
  private watching = performance.now()
  private readable = -Infinity
  private help?: string
  private health = setInterval(() => this.checkRate(), 1000)
  private notice?: { until: number; text: string }
  private setup?: { finish: () => void; steady: HoldSetup; picture: HoldPicture; sides?: BigFollow }
  private scan?: { collector: BigScan; at: number; waiting?: string }
  private scanText = document.createElement('div')
  private scanCard: ScanCard
  private scanNotice = new ScanNotice<string>()
  private scanPanel = document.createElement('div')
  private afterScan?: true

  constructor(private n: Big, private palette: RGB[] | undefined, private advance: (count: number) => void,
    private name = 'white-line', private changed: (decision?: Read) => void = () => {},
    private resume?: (state: string) => void, private holdTrouble = new HoldTrouble(), private rescanTo?: Rescan) {
    this.panel.className = 'live-panel big'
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
    this.scanCard = new ScanCard(this.scanPanel)
    this.panel.append(this.status, this.scanPanel)
    this.camera = new Camera(
      (full, _, at, __, box, fit) => {
        const seen = this.outline.see(box, this.palette)
        if (this.scan) return this.scanFrame(full, at, fit)
        this.observe({ at, full, ...seen && nameFront(seen, box!) }, box)
      },
      () => {},
      () => {
        this.failed = true
        setLive(false)
        this.message({ status: 'lost' })
        if (this.setup) {
          this.setup = undefined
          this.changed()
        }
      },
      () => this.scan ?? this.coach, false, n,
    )
    this.camera.timing = sample => {
      this.timings.push({ ...sample, trackerHz: this.hands?.trackerHz ?? 0 })
      const oldest = Math.min(sample.at - 180000, this.recording?.began ?? Infinity)
      while (this.timings[0].at < oldest) this.timings.shift()
      if (sample.dropped) return
      liveBudget.sample(sample.at, sample.age)
    }
    this.camera.attach(this.panel.querySelector('.live-feed')!, this.button('mirror'))
    this.outline = new Outline(this.panel, n)
    this.camera.tiles = () => this.outline.time(!!this.setup)
    this.camera.palette = palette
    this.check = new CameraCheck(this.panel, n)
    document.addEventListener('visibilitychange', this.visibility)
    if (!document.hidden) void this.camera.start()
  }

  get canSetUp() { return !this.failed }
  get rescanning() { return !!this.scan }
  get recordingActive() { return !!this.recording }
  get needsHold() { return !this.failed && this.coach?.needsHold && !this.fix }
  get lessonHold() { return this.needsHold ? this.viewpoint.lessonHold?.seen : undefined }
  carriesHold(state: string) { return !this.failed && this.viewpoint.lessonHold?.want === holdOf(state) }
  skipHold() { this.coach?.skipHold() }

  rescanAction(name: string) {
    const next = rescanAction(name, this.rescanning)
    if (next === undefined || !this.rescanTo || next && this.failed) return false
    if (next) {
      this.scan = { collector: new BigScan(this.rescanTo.engine, this.n, true), at: performance.now() }
      this.scanNotice.clear()
      recordScan(this.recording, { rescan: 'started' })
      clearTimeout(this.thinking)
      this.thinking = undefined
      this.hint.clear()
      if (this.hands) this.hands.scanning = true
      this.drawScan()
    } else if (this.scan) {
      this.endScan()
      recordScan(this.recording, { rescan: 'cancelled' })
      this.watching = performance.now() // nothing was read meanwhile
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
        : t(scanInstruction, 'Dreh den Würfel langsam, damit ich alle Seiten sehe.'))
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
      this.rescanTo!.accept(state, palette, where => {
        if (this.scan !== scan) return
        this.endScan()
        recordScan(this.recording, { rescan: 'accepted', scanned: state, palette })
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
    if (fix) this.changed()
  }

  private visibility = () => {
    if (document.hidden) {
      this.recording?.stop()
      liveBudget.reset()
      this.hands?.reset()
      this.interrupt()
      this.camera.dispose()
    } else if (!this.failed) void this.camera.start()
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
    this.status.textContent = this.failed ? t('No camera. Use Space to continue.', 'Keine Kamera. Mit der Leertaste geht’s weiter.') :
      this.scanNotice.value ? this.scanNotice.value :
      this.notice && performance.now() < this.notice.until ? this.notice.text :
      unknown ? t('These sides don’t match a turn I know. Re-scan the cube.', 'Diese Seiten passen zu keiner bekannten Zugfolge. Scanne den Würfel neu.') :
      this.needsHold && screen ? holdTitle(holdOf(screen.state)) :
      status === 'lost' && show ? this.askWords(show, beside, different) :
      different ? t('Your cube looks different. Show it again or re-scan.', 'Dein Würfel sieht anders aus. Zeig ihn noch einmal oder scanne neu.') :
      !status ? t('Camera on. I’ll check your turns.', 'Kamera an. Ich prüfe deine Züge.') :
      tip ? tipWords(tip) :
      lowerCamera ? lowerCamera :
      this.help && !slip && status !== 'back' && status !== 'done' ? this.help :
      status === 'lost' ? t('I lost track. Show the cube or re-scan.', 'Ich sehe den Stand nicht mehr. Zeig den Würfel oder scanne neu.') :
      slip ? slipWords(slip, this.n, this.here?.screen.move) :
      status === 'done' ? t('All centers complete!', 'Alle Mitten fertig!') :
      status === 'tilt' && top ? t('Show the turned side and the top together.', 'Zeig die gedrehte Seite und die Oberseite zusammen.') :
      status === 'tilt' ? t('Show two sides and uncover the edges.', 'Zeig zwei Seiten und lass die Kanten frei.') :
      status === 'checking' ? t('Checking…', 'Prüfe…') :
      status === 'hold' ? this.holdWords(this.here!.screen) :
      status === 'back' && !this.here!.screen.move ? t('You already hold it like this. Go on with Space.', 'So hältst du ihn schon. Mach mit der Leertaste weiter.') :
      status === 'back' ? t('This turn is already done. Turn it back, or go on with Space.', 'Diesen Zug hast du schon gemacht. Dreh ihn zurück oder mach mit der Leertaste weiter.') :
      show ? t(`Show the side with the ${colorName(show).toLowerCase()} center.`, `Zeig die Seite mit ${colorName(show)} in der Mitte.`) :
      t('Watching your turn.', 'Ich beobachte deine Drehung.')
  }

  private askWords(show: string, beside?: string, different?: boolean) {
    const [side, other] = [show, beside ?? show].map(c => colorName(c))
    const why = different ? t('Your cube looks different.', 'Dein Würfel sieht anders aus.') : t('You turned your own way.', 'Du hast anders gedreht.')
    return why + ' ' + (beside
      ? t(`Show me the ${side.toLowerCase()} and the ${other.toLowerCase()} center together.`, `Zeig mir die Mitten in ${side} und ${other} zusammen.`)
      : t(`Show me the side with the ${side.toLowerCase()} center.`, `Zeig mir die Seite mit ${side} in der Mitte.`))
  }

  private holdWords({ state }: BigScreen) {
    const [top, front] = [...'UF'].map(f => colorName(centerOf(state, f)))
    return t(`Turn the whole cube: ${top.toLowerCase()} on top, ${front.toLowerCase()} facing you.`,
      `Dreh den ganzen Würfel: ${top} oben, ${front} zu dir.`)
  }

  // The card "In your hands", as on the 3x3. `half` is the way the big cube
  // turns over on a screen about the hold.
  showHands(container: Element, half?: Quaternion) {
    const { state, phase, move = '' } = this.here!.screen
    this.hands ??= new Hands(this.panel.querySelector('video')!, this.palette, () => this.held(), undefined, this.n,
      [t('In your hands', 'In deinen Händen'), t('Your side', 'Deine Seite'), t('Far side', 'Andere Seite')])
    // Its tracker goes by the middles, wherever wide turns have taken them.
    this.hands.wide = move.includes('w')
    this.hands.show(container, turnBig(state, ...regrip(state, 'U', 'F')), phase === 'done' ? undefined : holdOf(state),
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
    this.hands!.accept(holdOf(screen.state))
    this.recording?.add({ held: holdOf(screen.state) })
    this.check.pass()
    this.advance(1)
  }

  // Without a screen the camera stays on, but nothing counts.
  show(container: Element, screen: BigScreen | undefined, address: string, finishSetup?: () => void) {
    container.append(this.panel)
    if (!finishSetup || this.failed) {
      if (this.setup) this.watching = performance.now()
      this.setup = undefined
    } else if (this.setup) this.setup.finish = finishSetup
    else {
      this.setup = { finish: finishSetup, steady: new HoldSetup(), picture: new HoldPicture() }
      this.setup.picture.show(undefined, 'missing', true, false, screen && holdTitle(holdOf(screen.state)))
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
    this.hint.redrawn()
    if (screen && screen === this.shown) {
      this.message(this.coach?.current)
      return this.hint.redrawn() // the page draws its cube after this
    }
    this.watching = performance.now()
    this.help = undefined
    this.shown = screen
    if (!screen) {
      this.coach = undefined
      return this.message()
    }
    this.here = { screen, address }
    this.stranger = new Stranger()
    this.recording?.screen(this.here)
    this.id++
    this.coach = screen.phase === 'done' ? undefined : new BigFollow(screen, this.palette, this.sides, this.viewpoint)
    this.message(this.coach?.current ?? { status: 'done' })
  }

  // The cube as Live sees it after another turn than the one asked for, and the
  // turn that helps: after a half turn, one turn back is the one asked for.
  get fix(): Fix | undefined {
    const { screen, current } = this.coach ?? {}
    if (!screen?.move || !current) return
    const { state, move } = screen, { status, slip, undoHold } = current
    if (status === 'back') return { kind: 'back', made: [move], move: inverseOf(move), state: turnBig(state, move) }
    if (status !== 'slip' || !slip) return
    const slice = sliceFix(slip, move, this.n)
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
    this.changed()
  }

  // Between pictures, a little at a time, so that the page stays quick.
  private think = () => {
    this.thinking = this.coach?.think(liveBudget.searchTime) ? setTimeout(this.think, liveBudget.searchRest) : undefined
  }

  private observe(frame: BigFrame, box?: BoxView) {
    const coach = this.coach
    const previousFix = this.fix
    if (!coach || document.hidden || this.failed) return
    const hold = readHold(box, this.n)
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
      const goal = holdOf(coach.screen.state), help = hold?.help ?? 'missing'
      // A shuffle is already at its first turn: read the hold from whole sides, too.
      if (coach.screen.move) setup.sides ??= new BigFollow({ state: coach.screen.state, hold: coach.screen.hold, phase: 'grasp' }, this.palette)
      const sides = !!(setup.sides?.read(frame) ?? decision).held
      const tiles = frame.box ? BoxTiles.from(frame.box) : undefined
      const visible = tiles?.playerHold(coach.screen.state, frame.opposite)
      const other = frame.corner && BoxTiles.from(turnBig(frame.box!, frame.corner)).playerHold(coach.screen.state, frame.opposite)
      const held = !stranger && (visible ? visible === goal || other === goal ||
        sides && tiles!.playerHolds(coach.screen.state, frame.opposite).includes(goal)
        : sides || !!this.hands?.right)
      setup.steady.read(frame.at, help, held, frame.slow)
      setup.picture.show(hold && box, help, hold?.right, this.button('mirror').getAttribute('aria-pressed') === 'true',
        held ? undefined : holdTitle(goal))
      this.hands?.setupRight(held && help === 'good')
    }
    if (!stranger && coach.readable) this.readable = performance.now()
    const first = this.frames.at(-1)?.id !== this.id
    this.frames.push({ ...frame, busy, stranger, screen: coach.screen, id: this.id, decision,
      ...(first ? { palette: this.palette ?? null, afterScan: this.afterScan } : {}) })
    this.afterScan = undefined
    const oldest = Math.min(frame.at - 180000, this.recording?.began ?? Infinity)
    while (this.frames[0].at < oldest) this.frames.shift()
    if (decision.own && this.resume) {
      this.coach = undefined
      this.notice = { until: performance.now() + 2800, text: cubeFound() }
      this.check.pass()
      this.message({ status: 'checking' })
      this.resume(decision.own.state)
    } else if (decision.advance) {
      const { state, move, nextMoves = [], recover } = coach.screen
      const hold = move && recover ? holdOf(turnBig(state, ...[move, ...nextMoves].slice(0, decision.advance))) : undefined
      this.hint.seen(hold && holdTitle(hold))
      this.check.pass()
      if (coach.screen.phase === 'grasp') this.hands?.accept(holdOf(coach.screen.state))
      if (coach.screen.move) this.holdTrouble.turned(frame.at, this.watching)
      this.recording?.add({ advance: decision.advance })
      this.advance(decision.advance)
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
        !!this.needsHold !== !!this.panel.parentElement?.classList.contains('realign-hold')) this.changed(decision)
    }
  }

  save() {
    const data = JSON.stringify({ n: this.n, palette: this.palette, frames: this.frames, timings: this.timings })
    download(new Blob([data], { type: 'application/json' }), 'learn-big-live.json')
  }

  private recordLabel(time?: string) {
    const button = this.button('learn-record')
    if (time !== undefined) button.querySelector('span')!.textContent = time
    button.title = button.ariaLabel = button.classList.contains('on')
      ? t('Stop and save', 'Stoppen und speichern') : t('Record', 'Aufnehmen')
  }

  record() {
    if (this.recording) return this.recording.stop()
    const stream = this.camera.stream
    if (!stream?.active || !this.here) return
    this.recording = new Recording(stream, this.here, time => {
      if (time === undefined) this.recording = undefined
      this.button('learn-record').classList.toggle('on', time !== undefined)
      this.recordLabel(time ?? '')
    }, since => ({
      n: this.n, palette: this.palette, began: since, timings: this.timings.filter(t => t.at >= since), frames: this.frames.filter(f => f.at >= since),
    }), { frames: this.frames.slice(), timings: this.timings.slice() }, this.name, this.panel.querySelector('video')!)
    if (this.scan) recordScan(this.recording, { rescan: 'started' })
  }

  flip() {
    this.rescanAction('learn-cancel-scan')
    this.recording?.stop()
    liveBudget.reset()
    this.hands?.reset()
    this.outline.clear()
    this.viewpoint.pose = undefined
    this.failed = false
    this.interrupt()
    void this.camera.flip()
  }

  dispose() {
    liveBudget.reset()
    this.holdTrouble.interrupt()
    clearInterval(this.health)
    clearTimeout(this.thinking)
    document.removeEventListener('visibilitychange', this.visibility)
    this.rescanAction('learn-cancel-scan')
    this.scanNotice.clear()
    this.scanCard.dispose()
    this.recording?.stop()
    this.sleep()
    this.check.dispose()
    this.outline.clear()
    this.hands?.dispose()
    this.hint.clear()
    this.coach = undefined
    this.camera.dispose()
  }
}
