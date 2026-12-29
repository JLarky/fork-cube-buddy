import { afterHold, byCenters, fixed, turnFixed } from './shuffle-hold'
import { local } from './learn/method'
import { slips } from './learn/big-slips'
import { slipWords } from './learn/slip-words'
import { inverseOf, sizeOf, turnBig } from './big-moves'
import type { Engine, RGB } from './engine'
import type { Decision, Screen } from './learn/follow-camera'
import { Live } from './learn/live'
import type { plan } from './lessons'
import { bigSize } from './size'
import { t } from './ui'
import type { HoldTrouble } from './learn/hold-setup'
import type { CameraStep } from './learn/step-page'
import type { BigScreen, Read } from './learn/big-follow'
import { inHold } from './learn/in-hold'

type Session = ReturnType<typeof plan>
type Act = {
  advance: (count: number) => void // as many turns are done
  changed: () => void
  redraw: () => void
  found: (state: string) => void // they hold another cube
  rescan?: (state: string, palette: RGB[] | undefined, ready: (where?: string) => void) => void
}
export type Task = { move: string; undo?: boolean; text?: string; state?: string }

const base = (move: string) => move.replace(/['2]$/, '')
const quarters = (move: string) => (move.endsWith('2') ? 2 : move.endsWith("'") ? 3 : 1)
const turn = (of: string, count: number) => (count % 4 ? of + ['', '2', "'"][(count % 4) - 1] : '')
// Turns of the same layers in a row are one turn, or none.
function together(moves: string[]) {
  const all: string[] = []
  for (const move of moves) {
    const last = all.at(-1)
    if (!last || base(last) !== base(move)) all.push(move)
    else {
      all.pop()
      const sum = turn(base(move), quarters(last) + quarters(move))
      if (sum) all.push(sum)
    }
  }
  return all
}

// What to turn now, if that isn't simply the next turn of the plan.
export function correction({ progress: { index, corrections }, timeline, turns }: Session): Task | undefined {
  if (!corrections) return
  const { moves: slip, returning } = corrections
  const last = slip.at(-1)
  if (!last) return
  const start = timeline[index], n = sizeOf(start)
  const state = n > 3 ? slip.reduce(turnFixed, start) : turnBig(start, ...slip)
  const wanted = turns[index]?.move
  if (wanted && slip.length === 1 && base(wanted) === base(last) && !returning) {
    const rest = (quarters(wanted) - quarters(last) + 4) % 4
    if (rest !== 2) return {
      // Go on the way they came.
      move: wanted.endsWith('2') ? last : turn(base(last), rest), state,
      text: wanted.endsWith('2') ? t('One more quarter turn in the same direction.', 'Noch eine Vierteldrehung in dieselbe Richtung.')
        : t('That was a half turn. Go back once.', 'Das war eine halbe Drehung. Dreh einmal zurück.'),
    }
  }
  if (!returning && slip.length === 1 && wanted && !turns[index].targetHold && (n === 5 || n === 7)) {
    // Live may read a wide turn as its complement in the center frame.
    const wrong = slips(n, wanted).find(s => (s.kind === 'more' || s.kind === 'fewer') && fixed(n, s.move) === fixed(n, last))
    if (wrong) return { move: inverseOf(last), undo: true, state, text: slipWords({ ...wrong, move: local(turns[index].hold ?? 'UF', last) }, n) }
  }
  const text = returning ? t('Undo this turn to go back on your cube.', 'Dreh diesen Zug zurück, dann stimmt dein Würfel wieder.')
    : t('That was a different turn. Turn it back, and we go on.', 'Das war ein anderer Zug. Dreh ihn zurück, dann geht’s weiter.')
  return { move: inverseOf(last), undo: true, state, text }
}

export function applyTurns({ progress, turns }: Session, moves: string[]) {
  let { moves: rest, returning } = progress.corrections ?? { moves: [], returning: false }
  // A batch may finish Back and then start forward again. Only the turns
  // after the last undo can count towards the plan.
  let offset = 0
  while (returning && offset < moves.length) {
    rest = together([...rest, moves[offset++]])
    returning = rest.length > 0
  }
  rest = together([...rest, ...moves.slice(offset)])
  let count = 0
  const stage = turns[progress.index]?.stage
  while (!returning && rest.length) {
    const next = turns[progress.index + count]
    if (!next || next.stage !== stage || rest[0] !== next.move) break
    rest.shift()
    count++
  }
  if (rest.length) progress.corrections = { moves: rest, returning }
  else delete progress.corrections
  return count
}

export function stepBack(session: Session) {
  const { progress, turns } = session
  const hold = recovery(session) && currentHold(session)
  delete progress.regrasp
  if (!progress.index) return
  if (turns[progress.index - 1].targetHold) return
  const moves = together([turns[progress.index - 1].move, ...(progress.corrections?.moves ?? [])])
  if (moves.length) progress.corrections = { moves, returning: true }
  else delete progress.corrections
  if (hold) progress.regrasp = { index: progress.index - 1, hold: holdBeforeMoves(session, hold, moves) }
}

const plannedHold = ({ turns, progress, endHold }: Session) => turns[progress.index]?.hold ?? endHold
const recovery = ({ progress }: Session) => progress.regrasp?.index === progress.index ? progress.regrasp : undefined

// A slip or a turn we are undoing can itself have carried the middles.
function holdAfterMoves(n: number, hold: string, moves: string[]) {
  for (const move of moves) hold = afterHold(n, hold, local(hold, move))
  return hold
}

function holdBeforeMoves({ progress }: Session, hold: string, moves: string[]) {
  return holdAfterMoves(sizeOf(progress.start), hold, moves.slice().reverse().map(inverseOf))
}

export function currentHold(session: Session) {
  const { progress } = session
  return holdAfterMoves(sizeOf(progress.start), recovery(session)?.hold ?? plannedHold(session), progress.corrections?.moves ?? [])
}

export function regraspTarget(session: Session) {
  const fix = recovery(session)
  if (!fix) return
  if (fix.beforeUndo) return holdAfterMoves(sizeOf(session.progress.start), plannedHold(session), session.progress.corrections?.moves ?? [])
  if (!session.progress.corrections) return plannedHold(session)
}

export function finishRegrasp(session: Session) {
  if (!regraspTarget(session)) return false
  delete session.progress.regrasp
  return true
}

export function turnStep(session: Session, turning = true) {
  const { progress: { index }, turns, timeline } = session
  const task = correction(session), hold = currentHold(session), turn = turns[index]
  const realign = turning ? regraspTarget(session) : undefined
  const target = realign ?? (turning && !task ? turn?.targetHold : undefined)
  return { task, hold, realign, target, move: task?.move ?? turn?.move, state: task?.state ?? timeline[index] }
}

type TurnStep = ReturnType<typeof turnStep>

// Live for the turns of a shuffle or a big cube's solution: what counts as
// done, what to do about other turns, and what to look for next.
export class TurnsLive {
  readonly observed = undefined
  readonly phase = undefined
  private live: Live
  private n: 3 | 5 | 7
  private frame?: { address: string; screen?: BigScreen; hold: string }
  private turning = false
  private get index() {
    return this.session.progress.index
  }
  private get slip() {
    return this.session.progress.corrections?.moves ?? []
  }
  private get returning() {
    return !!this.session.progress.corrections?.returning
  }
  private stay = false
  private checkHoldAt?: number
  private slips = { index: -1, count: 0 }

  constructor(engine: Engine, private session: Session, private act: Act, holdTrouble?: HoldTrouble) {
    const { palette } = session.progress, see = (decision: Decision, scanned?: boolean) =>
      scanned && decision.state && act.rescan ? act.rescan(decision.state, this.session.progress.palette, () => {}) : this.see(decision)
    const n = this.n = bigSize() ?? 3
    this.live = new Live(n === 3 ? { n, engine, advance: see, redraw: act.redraw } : {
      n, name: 'turns', holdTrouble,
      rescan: act.rescan && session.progress.route?.shuffle ? { engine, accept: act.rescan } : undefined,
      advance: count => {
        const { move, nextMoves = [] } = this.frame!.screen!
        const moves = this.readMoves((move ? [move, ...nextMoves] : nextMoves).slice(0, count - Number(!move)))
        this.see({ status: 'got', confirm: !move, moves: moves.length ? moves : undefined })
      },
      changed: decision => this.changedGrip(decision),
    }, palette)
  }

  private readMoves(moves: string[]) { return byCenters(this.n, this.frame!.hold, moves) }

  private changedGrip(decision?: Read) {
    const { fix } = this.live, regrasp = decision?.regrasp
    if (fix && fix.kind !== 'back') this.see({ status: 'got', moves: this.readMoves(fix.made), wrong: true, regrasp })
    else if (regrasp) this.see({ status: 'hold', regrasp })
    else this.act.redraw()
  }

  get rescan() { return this.live.rescan }
  get scanning() { return this.live.scanning }
  get canSetUp() { return this.live.canSetUp }
  get recordingActive() { return this.live.recordingActive }
  private get grip() {
    return currentHold(this.session)
  }
  // Don't skip the screen between two stages.
  private get ahead() {
    const rest = this.session.turns.slice(this.index)
    const other = rest.findIndex((turn) => turn.stage !== rest[0].stage || !!turn.targetHold)
    return rest.slice(0, other < 0 ? undefined : other).map((turn) => turn.move as string)
  }

  private follow(session: Session, turning: boolean) {
    this.session = session
    this.turning = turning
  }
  hold(session: Session) {
    this.stay = false
    this.follow(session, false)
  }
  prepare(session: Session) {
    this.stay = false
    this.follow(session, true)
  }
  // Keep the picture, without going on by itself.
  watch(session = this.session) {
    this.stay = true
    this.follow(session, false)
  }
  reset() {}

  get task() {
    return correction(this.session)
  }

  // These turns were made, on top of what we knew.
  private made(moves: string[], wrong = false, regrasp?: string) {
    const { progress } = this.session
    const undoing = !!progress.corrections
    if (regrasp) {
      progress.regrasp = { index: this.index, hold: holdBeforeMoves(this.session, regrasp, this.slip) }
      progress.corrections = { moves: this.slip, returning: true }
      this.slips.count = 0
    }
    const count = applyTurns(this.session, moves)
    if (this.slips.index !== this.index) this.slips = { index: this.index, count: 0 }
    if (wrong && !regrasp && progress.route?.shuffle && progress.corrections && ++this.slips.count >= 2) {
      progress.regrasp = { index: this.index, hold: recovery(this.session)?.hold ?? plannedHold(this.session), beforeUndo: true }
    }
    if (undoing && !progress.corrections) {
      this.slips.count = 0
      if (progress.route?.shuffle && this.n !== 3) this.checkHoldAt = this.index + count
    }
    if (count) this.act.advance(count)
    else this.act.changed()
  }

  private heldAgain() {
    if (!finishRegrasp(this.session)) return false
    this.checkHoldAt = undefined
    this.slips.count = 0
    this.act.changed()
    return true
  }

  private see({ state, moves, confirm, regrasp, wrong }: Decision) {
    if (state) {
      const { progress, timeline } = this.session
      const at = timeline[this.index] === state ? this.index : timeline.indexOf(state)
      if (at < 0) return this.act.found(state)
      delete progress.corrections
      if (at > this.index) return this.act.advance(at - this.index)
      progress.index = at
      this.act.changed()
    } else if (confirm && this.turning && this.heldAgain()) return
    else if (regrasp && this.turning && !moves) {
      this.session.progress.regrasp = { index: this.index, hold: regrasp }
      this.checkHoldAt = undefined
      this.act.changed()
    } else if (confirm && this.turning && this.session.turns[this.index]?.targetHold && !this.task) {
      this.act.advance(1)
    } else if (moves && this.turning) this.made(moves, wrong, regrasp)
    else if (confirm && !this.turning && !this.stay) {
      this.act.advance(0)
      if (moves && this.turning) this.made(moves)
    }
  }

  // The button says that the turn on the screen is done.
  did() {
    const { task } = this
    this.live.leaving('button or key')
    if (this.heldAgain()) return true
    this.live.confirm(!task && this.turning ? this.session.turns[this.index]?.targetHold ?? this.grip : this.grip)
    if (task) this.made([task.move])
    return !!task
  }

  // Their cube stays as it is: show how to turn it back.
  back() {
    this.live.leaving('back')
    this.checkHoldAt = undefined
    this.slips.count = 0
    stepBack(this.session)
  }

  showDone(container: Element, session: Session) {
    const screen: Screen = { state: session.timeline.at(-1)!, hold: currentHold(session), phase: 'done' }
    this.live.show(container, this.readerScreen(screen, 'done'), 'done')
  }

  show(container: Element) {
    const camera = this.cameraStep()
    camera.live.show(container, camera.screen, camera.address)
  }

  cameraStep(step = turnStep(this.session, this.turning), finish?: () => void): CameraStep {
    const { turning } = this
    const { state, hold, task, realign, target } = step
    const screen: Screen = { state, hold, phase: turning ? 'turn' : 'grasp', idle: this.stay }
    if (target) {
      screen.phase = 'grasp'
      screen.target = target
      if (realign) screen.realign = true
    } else if (!turning) {
      screen.target = hold
      if (bigSize() && !task) screen.nextMoves = this.ahead.slice(0, 1)
    } else {
      const [wanted, ...later] = this.ahead
      screen.move = task?.move ?? wanted
      if (!task && this.checkHoldAt === this.index) screen.checkHold = true
      // Never back to the cube as it is now: that looks like turns already made.
      const right = this.returning || !wanted ? [] : [wanted]
      screen.nextMoves = task?.undo ? [...this.slip.slice(0, -1).reverse().map(inverseOf), ...right].slice(0, 3) : later.slice(0, 3)
      if (task?.undo && this.slip.length < 3 && right[0]?.endsWith('2')) screen.halves = [base(wanted), base(wanted) + "'"]
    }
    const address = `turn ${this.index + 1}${turning ? '' : this.stay ? ' watch' : ' hold'} ${this.slip.join(' ')}`.trim()
    return { live: this.live, screen: this.readerScreen(screen, address), address, finish }
  }

  // The big reader follows the local turn on an oriented cube. The 3x3
  // reader keeps the cube and its moves in center notation.
  private readerScreen(screen: Screen, address: string): BigScreen | undefined {
    if (this.n === 3) return screen
    const hold = screen.target ?? screen.hold, state = inHold(screen.state, hold)
    if (this.frame?.address === address && this.frame.screen?.state === state && this.frame.screen?.realign === screen.realign)
      return this.frame.screen
    const move = screen.move && local(hold, screen.move)
    const [next] = screen.nextMoves ?? []
    const nextMoves = next && base(next) !== (screen.move && base(screen.move))
      ? [local(move ? afterHold(this.n, hold, move) : hold, next)] : undefined
    const before = hold === screen.hold ? undefined : inHold(screen.state, screen.hold)
    const localScreen: BigScreen | undefined = screen.idle ? undefined :
      { ...screen, state, before, hold: 'UF', move, nextMoves, shuffle: this.session.progress.route?.shuffle ? true : undefined }
    this.frame = { address, hold, screen: localScreen }
    return localScreen
  }

  action(name: string) {
    return this.live.action(name)
  }
  flip() {
    this.live.flip()
  }
  stop() {
    this.live.dispose()
  }
}
