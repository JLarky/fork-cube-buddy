import { sizeOf, turnBig } from '../big-moves'
import { faces } from '../engine'
import { centerOf } from './big-visibility'

// Every way to turn a whole cube.
const grips = [[], ['x'], ["x'"], ['x2'], ['z'], ["z'"]].flatMap((tip) => [[], ['y'], ["y'"], ['y2']].map((spin) => [...tip, ...spin]))
const known = new Map<string, string[]>()

// A big cube that we know with white on top and green in front, turned into
// this hold (the centers on top and in front).
export function inHold(state: string, hold: string) {
  const n = sizeOf(state), key = n + hold
  if (!known.has(key)) {
    const solved = [...faces].map((f) => f.repeat(n * n)).join('')
    known.set(key, grips.find((grip) => {
      const turned = turnBig(solved, ...grip)
      return centerOf(turned, 'U') + centerOf(turned, 'F') === hold
    })!)
  }
  return turnBig(state, ...known.get(key)!)
}
