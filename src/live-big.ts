import type { RGB } from './engine'
import { BigLive } from './learn/big-live'
import type { BigScreen } from './learn/big-follow'
import type { Decision, Screen } from './learn/follow-camera'
import { inHold } from './learn/in-hold'
import { byCenter, local } from './learn/method'
import type { Eyes } from './live-turns'
import type { Big } from './size'

// The big cubes' reader, sides only, in the words of the 3x3 one: turns go by
// center here and as the learner sees them there.
export class BigEyes implements Eyes {
  readonly rescan = false // that is another page
  private live: BigLive
  private address?: string
  private hold = 'UF'
  private screen?: BigScreen

  constructor(n: Big, palette: RGB[] | undefined, see: (decision: Decision) => void, redraw: () => void) {
    this.live = new BigLive(n, palette, (count) => {
      const { move, nextMoves = [] } = this.screen!
      if (move) see({ status: 'got', moves: this.seen([move, ...nextMoves].slice(0, count)) })
      else see({ status: 'got', confirm: true, moves: count > 1 ? this.seen(nextMoves) : undefined })
    }, 'turns', () => {
      const { fix } = this.live
      if (fix && fix.kind !== 'back') see({ status: 'got', moves: this.seen([fix.made]) })
      else redraw()
    })
  }

  private seen(moves: string[]) {
    return moves.map((move) => byCenter(this.hold, move))
  }
  // Twice the same turn at once is a half turn, which the reader knows anyway.
  private after({ move, nextMoves: [next] = [] }: Screen) {
    const layers = (move?: string) => move?.replace(/['2]$/, '')
    return next && layers(next) !== layers(move) ? [next] : undefined
  }

  leaving() {}
  confirm() {}
  show(container: Element, screen: Screen, address: string) {
    // A screen drawn again goes on with what it has seen.
    const state = inHold(screen.state, screen.hold)
    if (address !== this.address || state !== this.screen?.state) {
      this.hold = screen.hold
      const turned = (move: string) => local(screen.hold, move)
      this.screen = screen.idle ? undefined :
        { ...screen, state, hold: 'UF', move: screen.move && turned(screen.move), nextMoves: this.after(screen)?.map(turned) }
    }
    this.address = address
    this.live.show(container, this.screen, address)
  }

  showHands(container: Element) {
    if (this.screen) this.live.showHands(container)
  }

  action(name: string) {
    if (name === 'learn-log') this.live.save()
    else if (name === 'learn-record') this.live.record()
    else if (name === 'learn-flip') this.live.flip()
    else return false
    return true
  }
  flip() {
    this.live.flip()
  }
  dispose() {
    this.live.dispose()
  }
}
