import { faces } from './engine'
import { ring, rotate } from './tracker'

// Turns of any n×n cube, as the 3x3's are in moves.ts. Sheets for the 3x3
// write r for two layers; big cubes use WCA notation: Rw is two layers, 3Rw
// three, and 3R the third layer alone. x, y and z turn the whole cube.
export type Turn = { face: string; depths: number[]; quarters: 1 | 2 | 3 } // depth 0 is the face itself

export const sizeOf = (state: string) => Math.round(Math.sqrt(state.length / 6))

// On real cubes from 6x6 up the outer rows are wider than the inner ones, so
// that the edges hold together. Smaller ones have even rows.
export const outerRow = (n: number) => (n >= 6 ? 1.5 : 1)

export function parse(move: string, n: number): Turn | undefined {
  const [, count, letter, wide, tail] = /^(\d*)([URFDLBxyz])(w?)('|2'?)?$/.exec(move) ?? []
  if (!letter) return
  const quarters = !tail ? 1 : tail === "'" ? 3 : 2
  const first = (k: number) => Array.from({ length: k }, (_, i) => i)
  const whole = 'xyz'.indexOf(letter)
  if (whole >= 0) return count || wide ? undefined : { face: 'RUF'[whole], depths: first(n), quarters }
  const k = count ? Number(count) : wide ? 2 : 1
  if (k < 1 || k > n) return
  return { face: letter, depths: wide ? first(k) : [k - 1], quarters }
}

// Where each sticker comes from in a clockwise quarter turn of one layer.
const cache = new Map<string, number[]>()
function quarter(n: number, face: string, depth: number) {
  const key = `${n}${face}${depth}`
  const known = cache.get(key)
  if (known) return known
  const count = n * n
  const perm = Array.from({ length: 6 * count }, (_, i) => i)
  const side = (f: string) => Array.from({ length: count }, (_, i) => faces.indexOf(f) * count + i)
  const spin = (f: string, turns: number) => {
    const from = rotate(side(f), turns)
    side(f).forEach((to, i) => (perm[to] = from[i]))
  }
  if (depth === 0) spin(face, 1)
  if (depth === n - 1) spin(faces[(faces.indexOf(face) + 3) % 6], 3)
  // Orient the four neighbors so the turning face is above each one, then
  // pass their rows on clockwise.
  const strips = [...ring[face]].map((f) =>
    rotate(side(f), (4 - ring[f].indexOf(face)) % 4).slice(n * depth, n * (depth + 1)),
  )
  strips.forEach((row, i) => strips[(i + 1) % 4].forEach((to, j) => (perm[to] = row[j])))
  cache.set(key, perm)
  return perm
}

export function turnBig(state: string, ...moves: string[]): string {
  const n = sizeOf(state)
  let tiles = [...state]
  for (const move of moves) {
    const turn = parse(move, n)
    if (!turn) throw Error(`No such turn on a ${n}x${n}: ${move}`)
    for (const depth of turn.depths) {
      const perm = quarter(n, turn.face, depth)
      for (let k = 0; k < turn.quarters; k++) {
        const from = tiles
        tiles = perm.map((i) => from[i])
      }
    }
  }
  return tiles.join('')
}

// Every position along a list of moves, starting position included.
export function traceBig(state: string, moves: string[]): string[] {
  const states = [state]
  for (const move of moves) states.push((state = turnBig(state, move)))
  return states
}

export const inverseOf = (move: string) =>
  /2'?$/.test(move) ? move : move.endsWith("'") ? move.slice(0, -1) : move + "'"

// Each side shows one color, whichever way the cube is held.
export const isSolved = (state: string) => {
  const count = state.length / 6
  return [...state].every((c, i) => c === state[i - (i % count)])
}
