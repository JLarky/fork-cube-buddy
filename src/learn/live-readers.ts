import { Quaternion, Vector3 } from 'three'
import { inverseOf, turnBig } from '../big-moves'
import { BigScan } from '../big-scan'
import type { Camera, ScanTiming } from '../camera'
import { faces, solved, type Detection, type Engine, type RGB } from '../engine'
import { rememberPalette } from '../palette'
import { facing } from '../pose/box'
import type { BoxView } from '../pose/box-reader'
import { camera as projection, project, sides } from '../pose/geometry'
import type { PairFit } from '../pose/pair-fit'
import type { Reading } from '../pose/pipeline'
import type { Big } from '../size'
import { colorName, t } from '../ui'
import { BigFollow, Viewpoint, type BigFrame, type BigScreen, type Read } from './big-follow'
import { sliceFix } from './big-slips'
import { holdOf } from './big-visibility'
import { BoxTiles } from './box-turns'
import { FollowCamera, type Decision, type Frame, type Screen } from './follow-camera'
import { regrip } from './grips'
import { holdTitle, nameFront, readHold, type HoldTrouble } from './hold-setup'
import { inHold } from './in-hold'
import type { Live } from './live'
import { liveBudget } from './live-budget'
import { cubeFound, enterColors, notExpected, scanHelp, type Facts } from './live-words'
import { byCenter, local } from './method'
import { Stranger } from './stranger'

// `made` is all the learner turned, `move` what to turn now, from `state`.
export type Fix = { kind: 'half' | 'reverse' | 'more' | 'fewer' | 'extra' | 'missing' | 'back' | 'other' | 'after'; made: string[]; move: string; state: string; hold?: string }
type Rescan = {
  engine: Engine
  accept: (state: string, palette: RGB[], ready: (where?: string) => void, wanted: () => boolean, failed: () => void) => void
}
export type Mode =
  | { n: 3; engine: Engine; advance: (decision: Decision, scanned?: boolean) => void; redraw: () => void; holdTrouble?: HoldTrouble }
  | { n: Big; advance: (count: number) => void; name?: string; changed?: (decision?: Read) => void;
      resume?: (state: string) => void; holdTrouble?: HoldTrouble; rescan?: Rescan }

// One picture: whole sides from the camera, or stickers from the cube in their hands.
export type Picture = Omit<BigFrame, 'full'> & Frame & { view?: BoxView; fit?: PairFit }
// What a reader makes of it. Live does the same with it for every cube.
export type Outcome = {
  entry: object // for the log, beside the picture
  log?: object // for the recording
  turned?: boolean // the turn asked for, or another one
  aim?: { box?: BoxView; held: boolean; slow?: boolean } // on the start screen
  notice?: string
  go?: () => void // it has recognized something
  after?: () => void
}
export type Scan = { phase: 'scan' | 'rescan' | 'failed'; words: string; sides?: ArrayLike<unknown>; fallback?: { action: string; text: string } }

// The two readers behind Live. Each knows its own way to follow a cube, and
// nothing about the page.
export interface Reader {
  since: number // when this screen came up
  readonly names: { log: string; video: string; copy?: boolean }
  readonly ownHands?: boolean // it can't do without the card
  readonly screen?: BigScreen // undefined while nothing counts
  readonly token?: object // for the camera: another one for each question
  readonly facts: Facts
  readonly scan?: Scan
  show(screen: BigScreen | undefined, address: string): void
  goal(screen: BigScreen): string // the hold asked for
  inHands(screen: BigScreen): string // the cube for the card
  read(picture: Picture): Outcome | undefined
  held(goal: string): void // seen: go on
  rescan(on: boolean): boolean
  resume(): void
  flip(): void
  redraw(): void
  logged(since: number): object
  dispose(): void
  // Only one of them needs these.
  readonly waiting?: boolean // seeing the hold right isn't enough
  readonly needsHold?: boolean
  readonly lessonHold?: Viewpoint['lessonHold']
  readonly fix?: Fix
  pose?(row: Reading | undefined, at: number): void
  pause?(): void
  leave?(how: string): void
  confirm?(hold: string): void
  undone?(): void
  skipHold?(): void
  failedPlan?(): void
}

// Where the tracked cube is in the picture, as the outline reader says it.
function boxOf(row: Reading | undefined, goal: string, video: HTMLVideoElement, rear: boolean): BoxView | undefined {
  if (!row?.q || !row.t || row.dim) return
  const pose = { q: new Quaternion().fromArray(row.q), t: new Vector3().fromArray(row.t) }
  const ratio = Math.max(video.videoWidth, video.videoHeight) / Math.min(video.videoWidth, video.videoHeight)
  const pixel = (point: Vector3) => project(pose, point, projection(480))
    .map(value => (value - 240) * ratio + 240) as [number, number]
  const angles = sides.map(side => facing(pose, side.face))
  return {
    score: row.confidence,
    facing: [...rear ? faces : 'ULBDRF'].map(face => angles[faces.indexOf(byCenter(goal, face))]),
    sides: sides.filter(side => angles[side.face] > .05)
      .map(side => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => pixel(side.at(x, y)))),
    tiles: (row.stickers ?? []).map(([i, rgb]) => {
      const [x, y] = pixel(sides[Math.floor(i / 9)].at((2 * (i % 3) - 2) / 3, (2 * (Math.floor(i / 3) % 3) - 2) / 3))
      return { i, x, y, rgb, stable: 1 }
    }),
    ms: row.ms,
  }
}

// How the cube would be held if all of it had turned with this layer.
export function turnedAlong(hold: string, move: string) {
  const turn = local(hold, move), whole = { U: 'y', D: "y'", R: 'x', L: "x'", F: 'z', B: "z'" }[turn[0]]!
  return holdOf(turnBig(inHold(solved, hold), ...Array(turn.endsWith('2') ? 2 : turn.endsWith("'") ? 3 : 1).fill(whole)))
}

// 3x3: whole sides, and the tracker of the cube in their hands.
export class SmallReader implements Reader {
  since = 0
  readonly ownHands = true
  readonly names = { log: 'learn-live.json', video: 'cross' }
  private requested = false
  private exit = 'live'
  private manual = false
  private coach?: FollowCamera
  private place?: string
  private status: Decision['status'] = 'watching'
  private lostSince?: number
  private feedbackUntil = 0
  private screens: { at: number; address: string; screen: Screen; left?: string }[] = []

  constructor(private live: Live, private mode: Extract<Mode, { n: 3 }>) {}

  get screen() { return this.coach?.screen }
  get token() { return this.coach }
  goal({ target, hold }: Screen) { return target ?? hold }
  inHands({ state }: Screen) { return state }

  get facts(): Facts {
    return { status: this.screen?.phase === 'done' ? 'done' : this.status,
      manual: this.lostSince !== undefined && performance.now() - this.lostSince >= 2500 }
  }
  get scan(): Scan | undefined {
    const { requested, live: { failed } } = this
    if (requested) return { phase: failed ? 'failed' : 'rescan', words: failed ? enterColors() : scanHelp(), sides: this.coach?.scanned,
      fallback: failed ? { action: 'learn-enter-current', text: t('Enter the colors', 'Gib die Farben ein') } : undefined }
    if (this.status === 'scan' && !failed) return { phase: 'scan', words: notExpected(), sides: this.coach?.scanned }
  }
  private say(status: Decision['status']) {
    this.status = status
    if (status === 'lost' || status === 'baseline') this.lostSince ??= performance.now()
    else this.lostSince = undefined
  }

  show(screen: Screen | undefined, address: string) {
    if (!screen) return this.coach = undefined
    // Keep normal turn tracking during automatic recovery. A requested
    // scan must orient by centers alone, even for the very first sample.
    this.live.handsForStep().centersOnly = this.requested
    if (this.requested) screen.rescan = true
    if (this.live.address !== address) {
      const prev = this.screens.at(-1)
      if (prev) this.live.record({ left: prev.left = this.exit })
      this.screens.push({ at: performance.now(), address, screen })
      this.exit = 'live'
    }
    this.live.track(screen, address)
    if (this.manual && screen.phase === 'turn') screen.anchor = true
    this.manual = false
    this.since = performance.now()
    this.coach = new FollowCamera(this.mode.engine, screen, this.live.palette, this.place)
    this.say(asksHold(screen) ? 'camera' : screen.phase === 'placed' || performance.now() < this.feedbackUntil ? 'got' : 'watching')
  }

  read(frame: Picture): Outcome | undefined {
    const { coach, live: { hands }, requested } = this
    if (!coach || !hands) return
    const { place, screen } = coach, { right } = hands
    const decision = coach.read(frame, right === undefined ? undefined : !right)
    const { state, moves, confirm } = decision
    if (state) this.requested = false
    // Once we see how the cube is held, nobody has to confirm it.
    const status = decision.status === 'confirm' && right !== undefined ? (right ? 'checking' : 'hold') : decision.status
    this.say(!screen.find && frame.at < this.feedbackUntil && status === 'watching' ? 'got' : status)
    const goal = this.goal(screen)
    return {
      entry: { place, decision }, turned: !!moves && !!screen.move,
      log: { scanned: state, rescan: state && requested ? 'accepted' : undefined, turned: moves, held: confirm ? goal : undefined },
      notice: state && (requested ? t('Cube updated.', 'Würfel aktualisiert.')
        : state === screen.state ? t('Your cube matches the lesson.', 'Dein Würfel passt zur Lektion.') : cubeFound()),
      go: moves || confirm || state ? () => {
        if (confirm || coach.place !== place) hands.lineUp(goal)
        this.recognized(frame.at)
        this.place = coach.place
        // Keep the reader's decision in the log. A recognized wrong move can be
        // drawn in the real grip when the independent pose guide saw it steadily.
        const expected = [screen.move, ...screen.nextMoves ?? []]
        const wrong = moves?.some((move, i) => {
          const next = expected[i]
          return move !== next && !(i === moves.length - 1 && next?.endsWith('2') && move.replace(/'$/, '') === next.slice(0, -1))
        })
        const seen = !screen.wideGrip && !screen.wideTurn && wrong && hands.otherHold
        // The tracker may have gone along with the layer they turned.
        const other = seen && !moves!.some(move => turnedAlong(goal, move) === seen) && seen
        this.mode.advance(other ? { ...decision, wrong: true, regrasp: other } : decision, requested)
      } : undefined,
    }
  }

  pose(row: Reading | undefined, at: number) {
    const { coach, live } = this
    if (!coach || at < this.since) return
    const box = boxOf(row, this.goal(coach.screen), live.video, live.rear)
    live.outline.see(box, live.palette)
    if (live.aim(at, { box, held: !!box && live.hands?.right === true })) live.settled()
    if (row?.stickers && this.coach && (this.screen!.rescan || this.screen!.phase === 'turn') && at >= this.since && performance.now() - at <= 300)
      live.observe({ at, pose: this.coach.classify(row.stickers) })
  }

  private recognized(at: number) {
    this.feedbackUntil = at + 650
    this.exit = 'live'
  }
  leave(how: string) {
    this.exit = how
    this.requested = false
  }
  confirm(hold: string) {
    this.manual = true
    this.live.hands?.lineUp(hold)
    this.place = this.coach?.teach(hold, performance.now()) ?? this.place
    this.coach = undefined
  }
  held(goal: string) {
    this.confirm(goal)
    this.manual = false // seen, not just said: a turn may follow at once
    this.recognized(performance.now())
    this.mode.advance({ status: 'got', confirm: true })
  }

  rescan(on: boolean) {
    this.exit = 'button or key'
    this.requested = on
    this.redraw()
    return true
  }
  async resume() {
    const { live } = this
    const permission = await navigator.permissions?.query({ name: 'camera' }).catch(() => undefined)
    if (document.hidden || live.disposed) return
    live.failed = !!permission && permission.state !== 'granted'
    if (live.failed) live.message()
    else this.redraw()
  }
  flip() {
    this.place = undefined
    if (this.requested && this.coach) this.coach.place = undefined
    else {
      this.coach = undefined
      this.redraw()
    }
  }
  redraw() { this.mode.redraw() }
  logged(since: number) { return { screens: this.screens.filter((_, i, all) => !(all[i + 1]?.at < since)) } }
  dispose() { this.coach = undefined }
}

// On these the learner only has to hold the cube.
export const asksHold = ({ phase, target }: Screen) => !!target || phase === 'grasp' || phase === 'yellow'

// 5x5 and 7x7: whole sides, and single tiles on the outline of the cube.
export class BigReader implements Reader {
  since = performance.now()
  readonly names: Reader['names']
  coach?: BigFollow
  private n: Big
  private shown?: BigScreen
  private last: Facts = {}
  private viewpoint = new Viewpoint()
  private sides = new Map<string, number>()
  private stranger = new Stranger()
  private timings: (ScanTiming & { trackerHz: number })[] = []
  private readable = -Infinity
  private help?: string
  private thinking?: ReturnType<typeof setTimeout>
  private health: ReturnType<typeof setInterval>
  private collecting?: { collector: BigScan; at: number; waiting?: string }
  private afterScan?: true
  private start?: { state: string; sides: BigFollow } // a shuffle's start screen

  constructor(private live: Live, private mode: Extract<Mode, { n: Big }>) {
    this.n = mode.n
    this.names = { log: 'learn-big-live.json', video: mode.name ?? 'white-line', copy: true }
    const { camera } = live
    camera.tiles = () => live.outline.time(live.settingUp)
    camera.timing = sample => {
      if (this.timings.length > 9000) this.timings.shift()
      this.timings.push({ ...sample, trackerHz: live.hands?.trackerHz ?? 0 })
      if (!sample.dropped) liveBudget.sample(sample.at, sample.age)
    }
    this.health = setInterval(() => this.checkRate(), 1000)
  }

  get screen() { return this.coach?.screen }
  get token() { return this.collecting ?? this.coach }
  get waiting() { return !!this.coach?.waiting || this.stranger.seen }
  goal({ state }: BigScreen) { return holdOf(state) }
  // Its tracker goes by the middles, wherever wide turns have taken them.
  inHands({ state }: BigScreen) { return turnBig(state, ...regrip(state, 'U', 'F')) }
  get needsHold() { return !!this.coach?.needsHold && !this.fix }
  get lessonHold() { return this.viewpoint.lessonHold }
  skipHold() { this.coach?.skipHold() }

  get facts(): Facts {
    const { last, help, needsHold } = this, { status } = last
    return { ...last, help, needsHold, strange: this.stranger.seen && !!this.coach, manual: status === 'lost' }
  }

  show(screen: BigScreen | undefined, address: string) {
    if (screen && screen === this.shown) return
    this.since = performance.now()
    this.help = undefined
    this.shown = screen
    this.coach = undefined
    this.last = {}
    if (!screen) return
    this.live.track(screen, address)
    this.stranger = new Stranger()
    if (screen.phase === 'done') this.last = { status: 'done' }
    else this.watch(screen)
  }
  private watch(screen: BigScreen) {
    this.coach = new BigFollow(screen, this.live.palette, this.sides, this.viewpoint)
    this.last = this.coach.current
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
    if (this.collecting || !this.coach) return
    this.live.id++
    this.watch(this.coach.screen)
    this.live.message()
    this.redraw()
  }

  failedPlan() {
    this.live.scanNotice.clear()
    this.coach = undefined
    this.last = { status: 'lost', unknown: true }
    this.live.message()
  }

  // Between pictures, a little at a time, so that the page stays quick.
  private think = () => {
    this.thinking = this.coach?.think(liveBudget.searchTime) ? setTimeout(this.think, liveBudget.searchRest) : undefined
  }
  private stopThinking() {
    clearTimeout(this.thinking)
    this.thinking = undefined
  }

  // Our cube before this turn, after it and after those we know of.
  private cubes({ state, move, nextMoves = [], passed = [], earlier }: BigScreen) {
    const states = [state]
    for (const m of [...move ? [move] : [], ...nextMoves]) states.push(turnBig(states.at(-1)!, m))
    return [...states, ...passed, ...earlier ? [earlier] : []]
  }

  read({ view, fit, full = [], ...picture }: Picture): Outcome | undefined {
    const { live, live: { palette, frames, hint } } = this
    const seen = live.outline.see(view, palette)
    if (this.collecting) return void this.collect(full, picture.at, fit)
    const { coach } = this
    if (!coach) return
    const frame: BigFrame = { ...picture, full, ...seen && nameFront(seen, view!), opposite: !live.rear }
    const { at } = frame, { screen } = coach, { state, move, nextMoves = [], recover } = screen
    const before = this.fix, first = frames.at(-1)?.id !== live.id, busy = coach.busy || undefined
    if (live.settingUp) frame.settling = true
    if ((this.timings.at(-1)?.age ?? 0) >= 350 || at - (frames.at(-1)?.at ?? at) >= 400) frame.slow = true
    const wasStranger = this.stranger.seen
    if (frame.box) this.stranger.read(at, frame.box, this.cubes(screen))
    const stranger = this.stranger.seen || undefined
    if (stranger && !wasStranger) {
      coach.interrupt()
      this.stopThinking()
    }
    const decision: Read = stranger ? { status: 'lost', different: true } : coach.read(frame)
    this.last = decision
    if (!stranger && coach.readable) this.readable = performance.now()
    const { own, advance } = decision
    const outcome: Outcome = {
      entry: { ...frame, busy, stranger, decision, ...(first ? { palette: palette ?? null, afterScan: this.afterScan } : {}) },
      aim: { box: view, held: live.settingUp && !stranger && this.right(frame, coach, decision), slow: frame.slow },
    }
    this.afterScan = undefined
    if (own && this.mode.resume) return { ...outcome, notice: cubeFound(), go: () => {
      this.coach = undefined
      this.last = { status: 'checking' }
      live.message()
      this.mode.resume!(own.state)
    } }
    const back = (moves: string[]) => move && recover ? holdTitle(holdOf(turnBig(state, ...moves))) : undefined
    if (advance) return { ...outcome, turned: !!move, log: { advance }, go: () => {
      hint.seen(back([move!, ...nextMoves].slice(0, advance)))
      if (screen.phase === 'grasp') live.hands?.accept(holdOf(state))
      this.mode.advance(advance)
    } }
    if (coach.answered === at) hint.seen(back([move!]))
    if (!stranger) this.thinking ??= setTimeout(this.think, liveBudget.searchRest)
    return { ...outcome, after: () => {
      const { fix } = this
      if (decision.regrasp && !recover || fix?.kind !== before?.kind || fix?.hold !== before?.hold || live.needsHold !== live.realigning)
        this.mode.changed?.(decision)
    } }
  }

  // Do they hold it as the start screen asks?
  private right(frame: BigFrame, { screen: { state, move, hold } }: BigFollow, decision: Read) {
    const goal = holdOf(state)
    // A shuffle is already at its first turn. Whole sides can confirm its hold too.
    if (move && this.start?.state !== state)
      this.start = { state, sides: new BigFollow({ state, hold, phase: 'grasp' }, this.live.palette) }
    const seen = !!(move ? this.start!.sides.read(frame) : decision).held
    const tiles = frame.box ? BoxTiles.from(frame.box) : undefined
    const visible = tiles?.playerHold(state, frame.opposite)
    const other = frame.corner && BoxTiles.from(turnBig(frame.box!, frame.corner)).playerHold(state, frame.opposite)
    return visible ? visible === goal || other === goal || seen && tiles!.playerHolds(state, frame.opposite).includes(goal)
      : seen || !!this.live.hands?.right
  }

  held(goal: string) {
    this.live.hands?.accept(goal)
    this.mode.advance(1)
  }

  // Run even if the worker hasn't returned anything. Count deliveries,
  // while the matcher continues to use the original capture times.
  private checkRate() {
    const now = performance.now()
    if (this.collecting || !this.coach || document.hidden || this.live.failed || now - this.since < 3000) return
    const recent = this.timings.slice(-8).filter(t => !t.dropped && now - t.at - t.age < 3000)
    const help = now - this.readable >= 3000
      ? t('Hold one side flat towards the camera and uncover the edges.', 'Halte eine Seite gerade zur Kamera und lass die Kanten frei.')
      : recent.length < 6
        ? t('Hold the cube still after each turn.', 'Halte den Würfel nach jeder Drehung kurz still.')
        : undefined
    if (this.help === help) return
    this.help = help
    this.live.message()
  }

  get scan(): Scan | undefined {
    if (!this.collecting) return
    const { waiting, collector: { samples, draft } } = this.collecting
    const missing = [...faces].filter(face => !samples[face])
    const pair = !draft?.uncertain && draft?.alternatives && draft.seam
    const colors = [...(draft?.uncertain || pair || (draft?.alternatives ? draft.loose : '') || '')].map(colorName)
    const show = colors.join(', ')
    return { phase: 'rescan', sides: [...faces].map(face => samples[face]),
      fallback: { action: 'learn-enter-current', text: t('Edit colors by hand', 'Farben von Hand bearbeiten') },
      words: this.live.failed ? enterColors() :
        waiting ?? (pair ? t(`Show these sides together: ${show}.`, `Zeig diese Seiten zusammen: ${show}.`)
          : colors.length ? t(`Show these sides again: ${show}.`, `Zeig diese Seiten noch einmal: ${show}.`)
          : draft ? t('The colors are unclear. Show the sides again.', 'Die Farben sind nicht eindeutig. Zeig die Seiten noch einmal.')
          : missing.length === 1 ? t(`Show the side with the ${colorName(missing[0]).toLowerCase()} center.`, `Zeig die Seite mit ${colorName(missing[0])} in der Mitte.`)
          : scanHelp()) }
  }

  rescan(on: boolean) {
    const { live, live: { camera } } = this, { rescan } = this.mode
    if (on && (!rescan || live.failed)) return false
    this.collecting = on ? { collector: new BigScan(rescan!.engine, this.n, true), at: performance.now() } : undefined
    this.stopThinking()
    if (on) live.hint.clear()
    else {
      this.compare(camera)
      this.since = performance.now()
    }
    live.message()
    return true
  }
  // Two sides together, if that settles which cube it is.
  private compare(camera: Camera, pair = false, rivals?: Camera['rivals']) {
    if (camera.pair !== pair && camera.zoom) camera.zoom.look = {}
    camera.pair = pair
    camera.rivals = rivals
  }

  private collect(full: Detection[], at: number, fit?: PairFit) {
    const { live, live: { camera } } = this, scan = this.collecting!, { collector } = scan
    if (scan.waiting || at < scan.at) return
    const update = collector.observe(full, false, fit), result = collector.accept(update)
    const wanted = () => this.collecting === scan
    if (result) {
      const { state, palette } = result
      scan.waiting = t('Cube scanned. Finding your place…', 'Würfel gescannt. Ich suche deinen Platz…')
      live.message()
      this.mode.rescan!.accept(state, palette, where => {
        if (!wanted()) return
        this.rescan(false)
        live.record({ rescan: 'accepted', scanned: state, palette })
        camera.palette = live.palette = palette
        this.afterScan = true
        rememberPalette(this.n, palette)
        this.viewpoint = new Viewpoint()
        this.sides.clear()
        live.scanned(t('Cube updated.', 'Würfel aktualisiert.') + (where ? ' ' + where : ''))
        this.show(undefined, '')
        live.message()
      }, wanted, () => {
        scan.waiting = t('I couldn’t find a place to continue. Cancel or edit the colors.', 'Ich konnte keinen passenden Schritt finden. Brich ab oder bearbeite die Farben.')
        live.message()
      })
    } else if (update !== undefined) {
      const { draft, rivals, samples } = collector
      const pair = !!draft && draft.alternatives > 1 && !!draft.loose
      this.compare(camera, pair, pair && rivals.length > 1 ? {
        cubes: rivals.map(r => r.state), palette: [...faces].map(f => samples[f][this.n ** 2 >> 1]),
      } : undefined)
      live.message()
    }
  }

  // After a break look for the turn afresh, and don't leave a wrong turn on show.
  pause() {
    liveBudget.reset()
    const { coach, fix } = this
    if (!coach) return
    coach.interrupt()
    this.last = coach.current
    this.live.message()
    if (fix) this.redraw()
  }
  resume() { if (!this.live.failed) this.live.start() }
  flip() { this.viewpoint.pose = undefined }
  redraw() { this.mode.changed?.() }
  logged(since: number) { return { n: this.n, timings: this.timings.filter(t => t.at >= since) } }
  dispose() {
    this.coach = this.collecting = undefined
    liveBudget.reset()
    clearInterval(this.health)
    this.stopThinking()
  }
}
