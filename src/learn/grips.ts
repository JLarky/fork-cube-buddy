import { inverseOf, turnBig } from '../big-moves'
import { faces } from '../engine'
import { centerOf } from './big-visibility'

// Where each sticker of an n×n cube goes.
const maps = new Map<string, Uint16Array>()
export function goes(n: number, ...moves: string[]) {
  const key = n + ' ' + moves.join(' ')
  const known = maps.get(key)
  if (known) return known
  const labels = Array.from({ length: 6 * n * n }, (_, i) => String.fromCharCode(i)).join('')
  const map = Uint16Array.from(turnBig(labels, ...moves.slice().reverse().map(inverseOf)), c => c.charCodeAt(0))
  maps.set(key, map)
  return map
}

// How to turn the whole cube, with as few quarter turns as possible.
export const quarters = (grip: string[]) => grip.reduce((sum, m) => sum + (m.endsWith('2') ? 3 : 2), 0)
export const grips = [[], ['x'], ["x'"], ['x2'], ['z'], ["z'"], ['z2']]
  .flatMap(tip => [[], ['y'], ["y'"], ['y2']].map(spin => [...tip, ...spin]))
  .sort((a, b) => quarters(a) - quarters(b))
export function regrip(state: string, top: string, front: string) {
  const n = Math.sqrt(state.length / 6), count = n * n, middle = count >> 1
  const [up, forward] = [top, front].map(c => [...faces].findIndex(f => centerOf(state, f) === c) * count + middle)
  return grips.find(grip => goes(n, ...grip)[up] === middle && goes(n, ...grip)[forward] === 2 * count + middle)!
}

// A slide moves layers around the cube and leaves the top as it was: turn one
// layer more than you want to move, down to layer `deep`, then all but those
// back. The bottom layer lies in our hand and never takes part.
const wide = (k: number) => (k > 2 ? k : '') + (k > 1 ? 'Uw' : 'U')
// All turns of the top and more layers below it, except the bottom.
export const tops = (n: number) => Array.from({ length: n - 2 }, (_, i) => wide(i + 2))
export function slides(n: number, most: number) {
  const list: string[][] = []
  for (let deep = 2; deep < n; deep++) for (let keep = Math.max(1, deep - most); keep < deep; keep++)
    for (const tail of ['', "'", '2']) list.push([wide(deep) + tail, inverseOf(wide(keep) + tail)])
  return list
}

// A slide that ends by turning the top back, and then a turn of the top: that
// looks like doing and undoing. Turn the top first, it comes to the same.
export function topFirst<T extends { moves: string[] }>(path: T[], together: (a: T, b: T) => boolean = () => true) {
  const list = path.slice()
  for (let i = 1; i < list.length; i++) {
    const [a, b] = [list[i - 1], list[i]]
    if (a.moves.length === 2 && a.moves[1][0] === 'U' && a.moves[1][1] !== 'w' && b.moves.length === 1 && b.moves[0][0] === 'U' && together(a, b))
      [list[i - 1], list[i]] = [b, a]
  }
  return list
}
