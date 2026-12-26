import './learn.css'
import type { CubeOptions } from '../cube'
import type { Engine } from '../engine'
import type { plan } from '../lessons'
import { didIt, dock, ready, turnedBack } from '../turn-view'
import { back, icon, next } from '../ui'
import { PlaceEdge, letter, say } from './edge'
import type { Decision, Screen } from './follow-camera'
import { color, cubes, smallViews } from './hold'
import { letterKey } from './learn'
import { LearnLive } from './live'
import { local } from './method'

type Session = ReturnType<typeof plan>
type Act = {
  advance: (count: number) => void // as many turns are done
  redraw: () => void
  found: (state: string) => void // they hold another cube
}

const quarters = (move: string) => (move.endsWith('2') ? 2 : move.endsWith("'") ? 3 : 1)
const inverse = (move: string) => move[0] + ["'", '2', ''][quarters(move) - 1]
// Turns of the same side in a row are one turn, or none.
function together(moves: string[]) {
  const all: string[] = []
  for (const move of moves) {
    const last = all.at(-1)
    if (last?.[0] !== move[0]) {
      all.push(move)
      continue
    }
    all.pop()
    const sum = (quarters(last) + quarters(move)) % 4
    if (sum) all.push(move[0] + ['', '2', "'"][sum - 1])
  }
  return all
}

// The shuffle of a 3x3 that Learn v2 started looks and works like the lesson.
// The session, its keys and pages are those of every shuffle.
export function mountShuffle(engine: Engine, session: Session, turning: boolean, live: ShuffleLive | undefined, show: (state: string, options: CubeOptions) => void) {
  const { progress: { index, route }, timeline, turns } = session
  const hold = route!.hold ?? 'UF'
  live?.follow(session, turning)
  const { move, undo, text, state = timeline[index] } = live?.task ?? { move: turns[index].move as string }
  const shown = local(hold, move)
  const [top, front] = [...hold].map(color)
  const title = turning ? say(shown) + letter(shown) : 'Hold it like this'
  const words = turning ? text : `Look at the centers. Keep ${top} on top and ${front} in front.`
  document.querySelector('main')!.innerHTML = `<section class="work learn shuffle">
    ${back(turning ? 'prev' : 'leave-shuffle')}
    <div class="learn-live">
      <button class="btn link" data-action="learn-rescan" aria-pressed="${!!live?.rescan}">${icon('ScanLine')} Re-scan</button>
      <button class="btn link" data-action="live" aria-pressed="${!!live}">${icon('Camera')} Live</button></div>
    <div class="lesson-steps"><span>${icon('Shuffle', 16)}Shuffle · ${turning ? `turn ${index + 1} of ${turns.length}` : `${turns.length - index} turns`}</span></div>
    <h2>${title}</h2>${words ? `<p>${words}</p>` : ''}
    ${cubes(true)}
    ${dock(turning ? next('advance', undo ? turnedBack() : didIt()) : next('play', ready()))}
    ${letterKey}</section>`
  live?.show(document.querySelector('.cubes')!)
  const turn = new PlaceEdge({ title, move: shown, pair: {} }, hold, { did() {}, back() {}, next() {} })
  show(state, { orientation: hold, heads: true, ...(turning ? turn.options(!!live) : { steady: true, ...smallViews() }) })
}

// The lesson's Live for these turns.
export class ShuffleLive {
  readonly observed = undefined
  readonly phase = undefined
  private live: LearnLive
  private session?: Session
  private index = -1
  private turning = false
  private slip: string[] = [] // turns they made since this one's start that aren't in the shuffle
  private returning = false // they went back to an earlier turn
  private stay = false

  constructor(private engine: Engine, palette: Session['progress']['palette'], private act: Act) {
    this.live = new LearnLive(engine, palette, (decision) => this.see(decision), act.redraw)
  }

  get rescan() {
    return this.live.rescan
  }
  private get grip() {
    return this.session!.progress.route!.hold ?? 'UF'
  }
  private get ahead() {
    return this.session!.turns.slice(this.session!.progress.index).map((turn) => turn.move as string)
  }

  follow(session: Session, turning: boolean) {
    const { index } = session.progress
    if (session.timeline !== this.session?.timeline || index !== this.index || !turning) {
      this.slip = []
      this.returning = false
    }
    this.session = session
    this.index = index
    this.turning = turning
  }

  // What to turn now, if that isn't simply the next turn of the shuffle.
  get task(): { move: string; undo?: boolean; text?: string; state?: string } | undefined {
    const last = this.slip.at(-1)
    if (!last) return
    const state = this.engine.apply(this.session!.timeline[this.index], this.slip.join(' '))
    const [wanted] = this.ahead
    if (this.slip.length === 1 && wanted === last[0] + '2' && !this.returning)
      return { move: last, state, text: 'One more quarter turn in the same direction.' }
    const text = this.returning ? 'Undo this turn to go back on your cube.' : 'That was a different turn. Turn it back, and we go on.'
    return { move: inverse(last), undo: true, state, text }
  }

  // These turns were made, on top of what we knew.
  private made(moves: string[]) {
    let rest = together([...this.slip, ...moves]), count = 0
    const { ahead } = this
    while (rest.length && rest[0] === ahead[count]) {
      rest = rest.slice(1)
      count++
    }
    if (!rest.length) this.returning = false
    this.slip = rest
    this.index += count
    if (count) this.act.advance(count)
    else this.act.redraw()
  }

  private see({ state, moves, confirm }: Decision) {
    if (state) {
      const { timeline } = this.session!
      const at = timeline.indexOf(state)
      if (at < 0) return this.act.found(state)
      this.slip = []
      if (at > this.index) return this.act.advance(at - this.index)
      this.session!.progress.index = at
      this.act.redraw()
    } else if (moves && this.turning) this.made(moves)
    else if (confirm && !this.turning && !this.stay) this.act.advance(0)
  }

  // The button says that the turn on the screen is done.
  did() {
    const { task } = this
    this.live.leaving('button or key')
    this.live.confirm(this.grip)
    if (task) this.made([task.move])
    return !!task
  }

  // Their cube stays as it is: show how to turn it back.
  back() {
    const { progress, turns } = this.session!
    this.live.leaving('back')
    if (!progress.index) return
    this.returning = true
    this.slip = together([turns[progress.index - 1].move, ...this.slip])
    this.index = progress.index - 1
  }

  show(container: Element) {
    const { session, turning, grip: hold, task } = this, { timeline } = session!
    const state = task?.state ?? timeline[this.index]
    const [wanted, ...later] = this.ahead
    const screen: Screen = { state, hold, phase: turning ? 'turn' : 'grasp' }
    if (!turning) screen.target = hold
    else if (task?.undo) {
      const right = this.slip.length === 1 ? wanted : undefined
      Object.assign(screen, { move: task.move, nextMoves: right ? [right] : [], halves: right?.endsWith('2') ? [right[0], right[0] + "'"] : [] })
    } else Object.assign(screen, { move: task?.move ?? wanted, nextMoves: later.slice(0, 3) })
    this.live.show(container, screen, `shuffle/${this.index}/${this.slip.join('')}`)
  }

  action(name: string) {
    if (name === 'learn-log') this.live.save()
    else if (name === 'learn-record') this.live.record()
    else if (name === 'learn-flip') {
      this.live.flip()
      this.act.redraw()
    } else if (name === 'learn-rescan' || name === 'learn-cancel-scan') {
      const { scanning } = this.live
      if (name === 'learn-cancel-scan' && !scanning) return true
      this.live.leaving('button or key')
      this.live.rescan = name === 'learn-rescan' && !scanning
      this.act.redraw()
    } else return false
    return true
  }

  // The rest is what every Live has. This one takes its screens from follow().
  hold() { this.stay = false }
  prepare() { this.stay = false }
  watch() { this.stay = true }
  reset() {}
  flip() { this.live.flip() }
  stop() { this.live.dispose() }
}
