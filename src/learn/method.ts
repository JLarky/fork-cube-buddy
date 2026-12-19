import { faces } from '../engine'

// The white edges, one by one, straight into the cross around white on the bottom.
// Turns are saved by center (D'), and listed and told as the learner sees
// them in their hold (U', the top layer).
const opposite: Record<string, string> = { U: 'D', D: 'U', R: 'L', L: 'R', F: 'B', B: 'F' }
const around: Record<string, string> = { U: 'BRFL', D: 'FRBL', F: 'URDL', B: 'ULDR', R: 'UBDF', L: 'UFDB' }

// The center at each of the learner's places, in URFDLB order.
function centers(hold: string) {
  const [top, front] = hold
  const right = around[top][(around[top].indexOf(front) + 3) % 4]
  return [top, right, front, opposite[top], opposite[right], opposite[front]].join('')
}
export const placeOf = (hold: string, face: string) => faces[centers(hold).indexOf(face)]
export const byCenter = (hold: string, move: string) => centers(hold)[faces.indexOf(move[0])] + move.slice(1)
export const local = (hold: string, move: string) => placeOf(hold, move[0]) + move.slice(1)

export const sides = [...around.D]
export const holds = sides.map((side) => 'D' + side)
export type Places = Record<string, string> // side center -> locations of white and the side color
type Kind = 'lift' | 'over' | 'down' | 'aside' | 'next' | 'in' | 'back' | 'out'
export type Step = { move: string; kind: Kind }
export type Plan = { center: string; from: string; hold: string; steps: Step[]; placed: string[]; flipped: boolean }

const top = 'D'
const bottom = 'U'
const suffix = ['', '', '2', "'"]
const distance = (face: string, a: string, b: string) =>
  (around[face].indexOf(b) - around[face].indexOf(a) + 4) % 4

export function turn(place: string, move: string) {
  const face = move[0]
  if (!place.includes(face)) return place
  const ring = around[face]
  const n = move[1] === '2' ? 2 : move[1] === "'" ? 3 : 1
  return [...place].map((f) => f === face ? f : ring[(ring.indexOf(f) + n) % 4]).join('')
}

// Build the routes for just one edge. A displaced neighbor only needs
// restoring if it was already home before we started this edge.
function ways([white, color]: string, center: string, placed: string[]): Step[][] {
  const step = (kind: Kind, face: string, n: number): Step => ({ kind, move: face + suffix[n] })
  const restore = (face: string, n: number) => placed.includes(face) ? [step('back', face, 4 - n)] : []
  function over(face: string, start: Step[], lift?: number): Step[] {
    const n = distance(top, face, center)
    return [
      ...start,
      ...(n ? [step('over', top, n)] : []),
      ...(n && lift ? restore(face, lift) : []),
      step('down', center, 2),
    ]
  }
  function middle(face: string, start: Step[]) {
    if (face === center) return [...start, step('in', center, distance(center, white, bottom))]
    const n = distance(face, white, top)
    return over(face, [...start, step('lift', face, n)], n)
  }
  function next(face: string, start: Step[]) {
    const n = distance(face, top, center)
    return [...start, step('next', face, n), step('in', center, distance(center, face, bottom)), ...restore(face, n)]
  }

  if (white === top) return [over(color, [])]
  if (white === bottom) return [over(color, [step('lift', color, 2)])]
  const neighbors = sides.filter((side) => side !== center && side !== opposite[center])
  if (color === top) {
    if (neighbors.includes(white)) return [next(white, [])]
    return neighbors.map((side) => next(side, [step('aside', top, distance(top, white, side))]))
  }
  if (color === bottom) {
    if (neighbors.includes(white)) {
      const next = step('next', white, distance(white, bottom, center))
      return [[next, step('in', center, distance(center, white, bottom))]]
    }
    return neighbors.map((side) => middle(side, [step('out', white, distance(white, bottom, side))]))
  }
  return [middle(color, [])]
}

const strain: Record<string, number> = { U: 0, R: 0, F: 0, L: 1, D: 3, B: 3 }
const seen = (hold: string, place: string) => [...place].filter((f) => 'UFR'.includes(placeOf(hold, f))).length
const visible = (hold: string, center: string) => 'FR'.includes(placeOf(hold, center))
const compare = (a: number[], b: number[]) => a.map((v, i) => v - b[i]).find(Boolean) ?? 0

export function plan(at: Places, from: string): Plan | undefined {
  const placed = sides.filter((c) => at[c] === bottom + c)
  const choices = sides.filter((c) => !placed.includes(c)).flatMap((center) => {
    const options = visible(from, center) ? [from] : holds.filter((h) => visible(h, center))
    const routes = ways(at[center], center, placed)
    return options.flatMap((hold) => routes.map((steps) => ({
      center, hold, steps,
      // Pick the edge first, then the view and turns. Preserve side order on ties.
      rank: [
        seen(from, at[center]) === 2 ? 0 : 1,
        from[1] === center ? 0 : 1,
        steps.length,
        -seen(hold, at[center]),
        steps.reduce((sum, s) => sum + strain[placeOf(hold, s.move[0])], 0),
      ],
    })))
  })
  const best = choices.sort((a, b) => compare(a.rank, b.rank))[0]
  if (!best) return
  const { center, hold, steps } = best
  return { center, hold, steps, from, placed, flipped: at[center] === center + bottom }
}

// Turns that take a cube from one list of turns to another, in this hold.
export function between(from: string[], to: string[], hold: string) {
  let same = 0
  while (same < from.length && from[same] === to[same]) same++
  const undo = from
    .slice(same)
    .reverse()
    .map((m) => (m.endsWith('2') ? m : m.endsWith("'") ? m[0] : `${m}'`))
  const turns: [face: string, quarters: number][] = []
  for (const move of [...undo, ...to.slice(same)]) {
    const quarters = move.endsWith('2') ? 2 : move.endsWith("'") ? 3 : 1
    const last = turns.at(-1)
    if (last?.[0] !== move[0]) turns.push([move[0], quarters])
    else if ((last[1] + quarters) % 4) last[1] = (last[1] + quarters) % 4
    else turns.pop()
  }
  return turns.map(([face, quarters]) => placeOf(hold, face) + ['', '', '2', "'"][quarters]).join(' ')
}
