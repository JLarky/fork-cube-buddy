import type { LiveMatch } from './live-match'
import type { Move } from './lines'

// One gate per physical turn. The camera may move or lose the cube during
// a turn; only fresh observations of its result count.
export class LiveGate {
  phase: 'start' | 'ready' | 'half' | 'undo' | 'advance'
  observed?: Move
  private lastFrame: number
  private lastSeen: number
  private candidate: string | null = null
  private since = 0
  private frames = 0
  private gap = false
  progress = 0

  constructor(
    private expected: Move,
    private final: boolean,
    start: number,
    anchored = false,
    private rewound = false,
  ) {
    this.phase = anchored ? 'ready' : 'start'
    this.lastFrame = this.lastSeen = start
  }

  // Only surface a check that has held for more than a single frame.
  // Keep the meter steady during the same brief gaps as the candidate.
  get checking() {
    return this.candidate === this.expected && this.frames >= 2 && this.phase !== 'undo'
  }

  // Tracking a partial result keeps contact across regrips, but is not
  // a vote for the turn and cannot recover from an earlier loss.
  read({ move, strong, faces, tracking, corroborated }: LiveMatch, at: number) {
    if (this.phase === 'advance' || at <= this.lastFrame) return false
    if (at - this.lastFrame > 350) this.candidate = null
    this.lastFrame = at
    if (this.phase !== 'start' && at - this.lastSeen > 1500) this.gap = true
    if (tracking && !this.gap) this.lastSeen = at
    // A hand may briefly obscure the whole cube. Don't count those frames
    // or throw away a clean observation on either side of one missed frame.
    if (!faces && move === null && at - this.lastSeen <= 225) return false
    const half = move && this.expected.endsWith('2') && move[0] === this.expected[0] && move !== this.expected
    const wrong = move && move !== this.expected && !half
    // A child may finish before the camera starts or while hands cover it.
    // A unique multi-face result can recover the expected step, never a
    // guessed correction. A single side or merely waiting isn't evidence.
    // After Back the result is still in view. Don't undo the child's navigation.
    const recovering = ((this.phase === 'start' && !this.rewound) || this.gap) && move === this.expected
    // A briefly covered neighbor can leave the same unique result with
    // too little support for recovery. Pause, but don't count that frame.
    if (
      recovering &&
      !this.final &&
      !strong &&
      !corroborated &&
      this.candidate === move &&
      at - this.lastSeen <= 225
    )
      return false
    const requireStrong =
      wrong ||
      this.phase === 'undo' ||
      (this.final && move === this.expected) ||
      (this.gap && !recovering && (move !== '' || faces < 2))
    if (
      move === null ||
      (this.phase === 'start' && move !== '' && !recovering) ||
      (recovering && (faces < 2 || (!strong && !corroborated))) ||
      (requireStrong && !strong)
    ) {
      this.candidate = null
      return false
    }
    this.lastSeen = at
    if (this.candidate !== move) {
      this.since = at
      this.frames = 0
      this.candidate = move
    }
    // Show the arrow promptly. Only confirming a turn changes the solve.
    const baseline = this.phase === 'start' && move === ''
    const required = baseline ? 2 : recovering ? 5 : 4
    const wait = baseline ? 80 : wrong ? 1100 : half ? 750 : recovering || requireStrong ? 500 : 300
    this.frames++
    this.progress = Math.min(1, this.frames / required, (at - this.since + 80) / (wait + 80))
    if (this.frames < required || at - this.since < wait) return true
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
