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
export const byCenter = (hold: string, move: string) => move.replace(/[URFDLB]/, (f) => centers(hold)[faces.indexOf(f)])
export const local = (hold: string, move: string) => move.replace(/[URFDLB]/, (f) => placeOf(hold, f)) // 3Rw' too

export const sides = [...around.D]
export const holds = sides.map((side) => 'D' + side)
export type Places = Record<string, string> // side center -> locations of white and the side color
// An edge is solved in one to three parts. Each has its own hold, so the
// whole cube may turn over in the middle of an edge.
type Part = 'top' | 'one' | 'out' | 'up' | 'flip' | 'flipup'
type Kind = 'line' | 'down' | 'home' | 'up' | 'aside' | 'back' | 'beside' | 'trick'
type Step = { move: string; kind: Kind }
export type Plan = { center: string; white: string; part: Part; from: string; hold: string; steps: Step[]; placed: string[] }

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

// How the user solves it, from recordings: which hold a part needs, its turns there.
type Way = { part: Part; rank: number; fits: (hold: string) => boolean; make: (hold: string) => Step[] }
function way([white, color]: string, center: string): Way {
  const step = (kind: Kind, face: string, n: number): Step[] => (n ? [{ kind, move: face + suffix[n] }] : [])
  const beside = (face: string) => (hold: string) => 'RL'.includes(placeOf(hold, face))
  const inFront = (hold: string) => hold[1] === center
  // White is on top: line it up over its color and send it down.
  if (white === top) {
    const n = distance(top, color, center)
    return { part: 'top', rank: 0, fits: beside(center), make: () => [...step('line', top, n), ...step('down', center, 2)] }
  }
  if (color === center && white !== bottom) {
    const n = distance(center, white, bottom)
    return { part: 'one', rank: 1, fits: beside(center), make: () => step('home', center, n) }
  }
  // In the middle row: R U R'. Up, aside, and the side goes back.
  if (white !== bottom && color !== bottom && color !== top) {
    const n = distance(color, white, top)
    const aside = distance(top, color, center) === 3 ? 3 : 1
    return {
      part: 'out', rank: 2, fits: beside(color),
      make: () => [...step('up', color, n), ...step('aside', top, aside), ...step('back', color, 4 - n)],
    }
  }
  if (white === bottom) return { part: 'up', rank: 2, fits: beside(color), make: () => step('up', color, 2) }
  // On top with white on the side: R' F R, or L F' L' from the left.
  if (color === top) {
    const near = white !== center && white !== opposite[center]
    return {
      part: 'flip', rank: 3, fits: inFront,
      make: (hold) => {
        const right = byCenter(hold, 'R')
        const side = near ? white : right
        const [a, b] = side === right ? [3, 1] : [1, 3]
        return [
          ...step('beside', top, distance(top, white, side)),
          ...step('trick', side, a), ...step('trick', center, b), ...step('trick', side, 4 - a),
        ]
      },
    }
  }
  return { part: 'flipup', rank: 4, fits: white === center ? inFront : beside(white), make: () => step('up', white, 2) }
}

export const compare = (a: number[], b: number[]) => a.map((v, i) => v - b[i]).find(Boolean) ?? 0

// Finish the current edge first. For the next edge, prefer seeing both
// stickers on the top and front, then seeing white on either face.
export function plan(at: Places, from: string, last?: string): Plan | undefined {
  const placed = sides.filter((c) => at[c] === bottom + c)
  const turned = (hold: string) => [hold === from ? 0 : 1, hold[1] === opposite[from[1]] ? 1 : 0]
  const choices = sides.filter((c) => !placed.includes(c)).map((center) => {
    const { part, rank, fits, make } = way(at[center], center)
    const white = at[center][0]
    const hidden = (hold: string) => (hold.includes(white) ? 0 : 1)
    const hold = holds.filter(fits).sort((a, b) => compare([hidden(a), ...turned(a)], [hidden(b), ...turned(b)]))[0]
    const steps = make(hold)
    const bothVisible = [...at[center]].every(face => 'UF'.includes(placeOf(from, face)))
    const order = [center === last ? 0 : 1, bothVisible ? 0 : 1, hidden(from), rank, hold === from ? 0 : 1, steps.length]
    return { center, white, part, from, hold, steps, placed, rank: order }
  })
  const best = choices.sort((a, b) => compare(a.rank, b.rank))[0]
  if (!best) return
  const { rank, ...next } = best
  return shortcut(at, next) ?? next
}

// An edge that comes up for the opposite side can go there at once, with U2
// instead of U and another U2 later on. But the side then takes another top
// edge down with it, so only do it when the rest of the cross gets shorter.
// This is decided once, when the part begins: the lesson replays its turns
// from the start, and a plan stays fixed until its last turn.
function shortcut(at: Places, next: Plan): Plan | undefined {
  if (next.part !== 'out' || distance(top, at[next.center][1], next.center) !== 2) return
  const steps = next.steps.map(s => s.kind === 'aside' ? { ...s, move: top + '2' } : s)
  const direct = { ...next, steps }
  const [turns, regrasps] = rest(at, direct), [today, held] = rest(at, next)
  if (turns < today && regrasps <= held) return direct
}

// Turns and new holds from this part to the end of the cross. It comes to an
// end: every part brings its edge closer to home, and no edge leaves home.
function rest(at: Places, first: Plan): [turns: number, holds: number] {
  let turns = 0, regrasps = 0
  for (let next: Plan | undefined = first; next; next = plan(at, next.hold, next.center)) {
    turns += next.steps.length
    if (next.hold !== next.from) regrasps++
    for (const { move } of next.steps) at = Object.fromEntries(sides.map(c => [c, turn(at[c], move)]))
  }
  return [turns, regrasps]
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
