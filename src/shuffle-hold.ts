import { sizeOf, turnBig } from './big-moves'
import { steady } from './learn/big-visibility'
import { byCenter } from './learn/method'

export const rotation = (move: string) => /^[xyz]['2]?$/.test(move)

// The new top and front in the old frame. Layer turns stay in center notation.
const axes: Record<string, string> = {
  x: 'FD', "x'": 'BU', x2: 'DB',
  y: 'UR', "y'": 'UL', y2: 'UB',
  z: 'LF', "z'": 'RF', z2: 'DF',
}
export function rotated(hold: string, move: string) {
  return [...axes[move]].map(f => byCenter(hold, f)).join('')
}
export const rotations = Object.keys(axes)

// A wide turn across the middle takes the centers with it. In the frame
// fixed to the centers, 4Uw on a 5x5 is D, with the same suffix.
export const widthOf = (move: string) => move.includes('w') ? Number(move[0]) || 2 : 1
export const wide = (face: string, width: number) => width === 1 ? face : (width > 2 ? width : '') + face + 'w'
export function complementary(n: number, move: string) {
  const face = move.match(/[URFDLB]/)![0]
  return wide('DLBURF'['URFDLB'.indexOf(face)], n - widthOf(move)) + (move.match(/['2]$/)?.[0] ?? '')
}
const middleSlice = (n: number, move: string) =>
  /^[34][URFDLB]['2]?$/.test(move) && 2 * Number(move[0]) === n + 1

export function fixed(n: number, move: string) {
  const width = widthOf(move)
  if (width <= n / 2) return move
  return complementary(n, move)
}

// A lone middle slice can also move the centers. Store the resulting stickers
// in the old center frame, just as for a wide turn.
export function turnFixed(state: string, move: string) {
  const n = sizeOf(state), after = turnBig(state, fixed(n, move))
  return middleSlice(n, move) ? steady(after, state) : after
}

export function afterHold(n: number, hold: string, shown: string) {
  if (rotation(shown)) return rotated(hold, shown)
  if (widthOf(shown) <= n / 2 && !middleSlice(n, shown)) return hold
  const side = 'RUFLDB'.indexOf(shown[1])
  const tail = shown.match(/['2]$/)?.[0] ?? ''
  const spin = side < 3 || tail === '2' ? tail : tail ? '' : "'"
  return rotated(hold, 'xyz'[side % 3] + spin)
}

// Changing an angle can change the hold for every subsequent turn.
export function byCenters(n: number, hold: string, moves: string[]) {
  return moves.map(shown => {
    const move = byCenter(hold, shown)
    hold = afterHold(n, hold, shown)
    return move
  })
}
