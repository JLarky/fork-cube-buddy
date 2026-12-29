import type { RGB } from '../engine'
import { clear, settle, tiles, type Box } from './box'
import { paint } from './box-colors'
import { normal, type Frame, type Pose } from './geometry'

// An outline one tile off still lies on real lines, all but one row of them.
// What tells is where the cube ends: tiles left outside it, and a hand or a
// shirt inside. So compare each position with its six neighbors. This goes by
// the cube's six colors, never by where they should be.
export type Check = (box: Box) => { box: Box; sure: boolean }

// How much less a neighbor must fit, in rows of tiles.
const clearly = .25

export const neighbors = (image: ImageData, light: Uint8Array, frame: Pick<Frame, 'n' | 'outer' | 'camera'>, palette: RGB[]): Check => box => {
  const { n, outer = 1 } = frame, step = 2 / (n - 2 + 2 * outer)
  // The area of cube colors under the outline, and how well the lines lie on it.
  const fits = (pose: Pose) => tiles(image, frame, pose, .16)
    .reduce((sum, t) => sum + (paint(t, palette) ? t.facing : 0), 0) / n + 5 * clear(image, frame, pose)
  let now = fits(box), rival = -Infinity
  for (let round = 0; round < 3; round++) {
    let best: Box | undefined
    const back = box.q.clone().invert()
    rival = -Infinity
    for (const v of normal) {
      const guess = { q: box.q, t: box.t.clone().addScaledVector(v.clone().applyQuaternion(box.q), step) }
      if (fits(guess) < now - 1.5) continue
      const next = settle(image, light, frame, guess)
      // It may slide back to where it was.
      if (!next || next.t.clone().sub(box.t).applyQuaternion(back).dot(v) < .3 * step) continue
      const value = fits(next)
      if (value <= rival) continue
      rival = value
      best = next
    }
    if (!best || rival <= now) break
    box = { ...best, score: clear(image, frame, best) }
    now = rival
  }
  return { box, sure: rival < now - clearly }
}
