import type { RGB } from './engine'
import { BigLive } from './learn/big-live'
import type { BigScreen } from './learn/big-follow'
import type { Decision, Screen } from './learn/follow-camera'
import type { Eyes } from './live-turns'
import type { Big } from './size'

// The big cubes' reader, sides only, in the words of the 3x3 one.
export class BigEyes implements Eyes {
  readonly rescan = false // that is another page
  private live: BigLive
  private address?: string
  private screen?: BigScreen

  constructor(n: Big, palette: RGB[] | undefined, see: (decision: Decision) => void, redraw: () => void) {
    this.live = new BigLive(n, palette, (count) => {
      const { move, nextMoves = [] } = this.screen!
      see(move ? { status: 'got', moves: [move, ...nextMoves].slice(0, count) } : { status: 'got', confirm: true })
    }, 'turns', () => {
      const { fix } = this.live
      if (fix && fix.kind !== 'back') see({ status: 'got', moves: [fix.made] })
      else redraw()
    })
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
    if (address !== this.address || screen.state !== this.screen?.state)
      this.screen = screen.idle ? undefined : { ...screen, nextMoves: this.after(screen) }
    this.address = address
    this.live.show(container, this.screen, address)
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
