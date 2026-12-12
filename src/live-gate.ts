import type { LiveMatch } from './live-match'
import type { Move } from './lines'

// One gate per physical turn. The camera may move or lose the cube during
// a turn; only fresh, consecutive observations of its result count.
export class LiveGate {
  phase: 'start' | 'ready' | 'half' | 'undo' | 'advance'
  observed?: Move
  private lastFrame: number
  private lastSeen: number
  private candidate: string | null = null
  private since = 0
  private frames = 0
  private gap = false

  constructor(
    private expected: Move,
    private final: boolean,
    start: number,
    anchored = false,
  ) {
    this.phase = anchored ? 'ready' : 'start'
    this.lastFrame = this.lastSeen = start
  }

  // A return value of false asks the UI for a clearer view. In particular,
  // waiting longer cannot turn a weak view into evidence for a correction.
  read({ move, strong }: LiveMatch, at: number) {
    if (this.phase === 'advance' || at <= this.lastFrame) return false
    if (at - this.lastFrame > 350) this.candidate = null
    this.lastFrame = at
    if (this.phase !== 'start' && at - this.lastSeen > 1500) this.gap = true
    const half = move && this.expected.endsWith('2') && move[0] === this.expected[0] && move !== this.expected
    const wrong = move && move !== this.expected && !half
    const requireStrong = this.gap || wrong || this.phase === 'undo' || (this.final && move === this.expected)
    if (move === null || (this.phase === 'start' && move !== '') || (requireStrong && !strong)) {
      this.candidate = null
      return false
    }
    this.lastSeen = at
    if (this.candidate !== move) {
      this.since = at
      this.frames = 0
      this.candidate = move
    }
    const wait = wrong ? 1100 : half ? 750 : requireStrong ? 500 : 300
    if (++this.frames < 4 || at - this.since < wait) return true
    this.gap = false
    if (move === '') {
      this.phase = 'ready'
      this.observed = undefined
    } else if (this.phase === 'undo') {
      // Never chain guesses. Verify the return to the last known state.
      return move === this.observed
    } else if (move === this.expected) this.phase = 'advance'
    else {
      this.observed = move as Move
      this.phase = half ? 'half' : 'undo'
    }
    return true
  }
}
