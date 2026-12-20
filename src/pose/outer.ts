import { outerRow } from '../big-moves'
import type { Detection } from '../engine'
import type { Frame, Pose } from './geometry'

const likely = [outerRow(7), 1, 1.25]

// How wide are the outer rows of this cube, in inner ones? The detector
// measures it whenever it finds a whole side. Until then try likely widths
// until a tracker holds on, then compare slightly different ones.
export class Outer {
  width = 1
  private found: number[] = []
  private lost = 0
  private turn = 0
  private gains = new Map<number, number[]>()

  constructor(n: number) {
    this.width = outerRow(n)
  }

  // True if the width is new.
  detected(detections: Detection[] = []) {
    for (const { outer, points } of detections) if (outer && points.length >= 36) this.found.push(outer)
    if (!this.found.length) return false
    this.found = this.found.slice(-9)
    return this.set([...this.found].sort((a, b) => a - b)[this.found.length >> 1])
  }

  // `borders` scores how well the colors change at the seams.
  tracked(frame: Frame, pose: Pose | undefined, borders: (frame: Frame, pose: Pose) => number) {
    if (frame.n < 6 || this.found.length) return
    if (!pose) {
      // A tracker needs a few frames to settle on a new cube.
      if (++this.lost % 8 === 0) this.set(likely[(this.lost / 8) % likely.length])
      return
    }
    this.lost = 0
    const other = this.width + [0.08, -0.08, 0.16, -0.16][this.turn++ % 4]
    if (other < 0.96 || other > 1.75) return
    const gain = borders({ ...frame, outer: other }, pose) - borders(frame, pose)
    const gains = [...(this.gains.get(other) ?? []), gain].slice(-8)
    this.gains.set(other, gains)
    if (gains.length === 8 && gains.reduce((a, b) => a + b) > 8 * 0.08) this.set(Math.max(1, other))
  }

  private set(width: number) {
    if (Math.abs(width - this.width) < 0.02) return false
    this.width = width
    this.gains.clear()
    return true
  }
}
