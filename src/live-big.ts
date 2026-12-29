import { afterHold, byCenters } from './shuffle-hold'
import type { RGB } from './engine'
import { Live, type Rescan } from './learn/live'
import type { BigScreen } from './learn/big-follow'
import type { Decision, Screen } from './learn/follow-camera'
import { inHold } from './learn/in-hold'
import { local } from './learn/method'
import type { Eyes } from './live-turns'
import type { Big } from './size'
import type { HoldTrouble } from './learn/hold-setup'

// The big cubes' reader, sides only, in the words of the 3x3 one: turns go by
// center here and as the learner sees them there.
export class BigEyes implements Eyes {
  get rescan() { return this.live.rescanning }
  private live: Live
  private address?: string
  private hold = 'UF'
  private screen?: BigScreen

  constructor(private n: Big, palette: RGB[] | undefined, see: (decision: Decision) => void, redraw: () => void,
    private shuffle?: true, holdTrouble?: HoldTrouble, rescan?: Rescan) {
    this.live = new Live({ n, advance: count => {
      const { move, nextMoves = [] } = this.screen!
      if (move) see({ status: 'got', moves: this.seen([move, ...nextMoves].slice(0, count)) })
      else see({ status: 'got', confirm: true, moves: count > 1 ? this.seen(nextMoves) : undefined })
    }, name: 'turns', changed: decision => {
      const { fix } = this.live
      const regrasp = decision?.regrasp
      if (fix && fix.kind !== 'back') see({ status: 'got', moves: this.seen(fix.made), wrong: true, regrasp })
      else if (regrasp) see({ status: 'hold', regrasp })
      else redraw()
    }, holdTrouble, rescan }, palette)
  }

  private seen(moves: string[]) {
    return byCenters(this.n, this.hold, moves)
  }
  // Twice the same turn at once is a half turn, which the reader knows anyway.
  private after({ move, nextMoves: [next] = [] }: Screen) {
    const layers = (move?: string) => move?.replace(/['2]$/, '')
    return next && layers(next) !== layers(move) ? [next] : undefined
  }

  leaving() {}
  confirm() {}
  get canSetUp() { return this.live.canSetUp }
  get recordingActive() { return this.live.recordingActive }

  show(container: Element, screen: Screen, address: string, finishSetup?: () => void) {
    // A screen drawn again goes on with what it has seen.
    const hold = screen.target ?? screen.hold
    const state = inHold(screen.state, hold)
    const before = hold !== screen.hold ? inHold(screen.state, screen.hold) : undefined
    if (address !== this.address || state !== this.screen?.state || screen.realign !== this.screen?.realign) {
      this.hold = hold
      const move = screen.move && local(hold, screen.move)
      const nextHold = move ? afterHold(this.n, hold, move) : hold
      this.screen = screen.idle ? undefined :
        { ...screen, state, before, hold: 'UF', move, nextMoves: this.after(screen)?.map(m => local(nextHold, m)), shuffle: this.shuffle }
    }
    this.address = address
    this.live.show(container, this.screen, address, finishSetup)
  }

  showHands(container: Element) {
    if (this.screen) this.live.showHands(container)
  }

  action(name: string) {
    return this.live.action(name)
  }
  flip() {
    this.live.flip()
  }
  dispose() {
    this.live.dispose()
  }
}
