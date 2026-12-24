import type { plan } from './lessons'
import { BigLive } from './learn/big-live'
import type { BigScreen } from './learn/big-follow'
import { bigSize, type Big } from './size'

type Session = ReturnType<typeof plan>

// Live for the turns of a 5x5 or 7x7, with the matcher of the center lesson.
export class LiveBig {
  readonly observed = undefined
  readonly phase = undefined
  private live?: BigLive
  private screen?: BigScreen
  private palette: Session['progress']['palette']
  private index = -1
  private rewound = false

  constructor(private render: () => void, private advance: (count: number) => void) {}

  get fix() {
    return this.screen && this.live?.shown === this.screen ? this.live.fix : undefined
  }

  hold({ progress: { index, palette }, timeline }: Session) {
    const state = timeline[index]
    if (this.screen?.phase === 'grasp' && this.screen.state === state) return
    this.palette = palette
    this.screen = { phase: 'grasp', state, hold: 'UF' }
  }

  prepare({ progress: { index, palette }, timeline, turns }: Session) {
    if (this.screen?.phase === 'turn' && index === this.index) return
    // Going back must not count a turn that is still in view.
    if (this.index >= 0 && index !== this.index) this.rewound = index < this.index
    this.index = index
    this.palette = palette
    const following = turns[index + 1]
    this.screen = {
      phase: 'turn', state: timeline[index], hold: 'UF', move: turns[index].move, rewound: this.rewound,
      // Don't skip the screen between two stages.
      nextMoves: following?.stage === turns[index].stage ? [following.move] : undefined,
    }
  }

  // Keep the picture, without looking for a turn.
  watch() {
    this.screen = undefined
  }

  reset() {
    this.watch()
    this.index = -1
    this.rewound = true
  }

  show(container: HTMLElement) {
    this.live ??= new BigLive(bigSize() as Big, this.palette, this.advance, 'turns', this.render)
    this.live.show(container, this.screen, `turn ${this.index + 1}`)
  }

  action(name: string) {
    if (name === 'learn-log') this.live?.save()
    else if (name === 'learn-record') this.live?.record()
    else if (name === 'learn-undone') this.live?.undone()
    else if (name === 'learn-flip') this.live?.flip()
    else return false
    return true
  }

  flip() {
    this.live?.flip()
  }

  stop() {
    this.live?.dispose()
    this.live = undefined
    this.watch()
  }
}
