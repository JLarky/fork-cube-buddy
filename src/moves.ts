import { faces, startOf } from './engine'
import { ring, rotate } from './tracker'

// One entry of an algorithm sheet: the case, how to spot it, the moves in
// chunks, and where its demonstration starts in the sheet's video.
export type Case = {
  id: string
  name?: [string, string]
  family: number
  video?: string // another YouTube video than the rest of its set
  videoStart: number // seconds
  groups: string[]
  auf: string
  spot: [string, string]
  tip: [string, string]
}

export function sequence(c: Case): string[] {
  const moves = c.groups.join(' ').split(' ')
  if (c.auf) moves.push(c.auf)
  return moves
}

// The engine uses fixed centers. Algorithm sheets also turn slices, two
// layers at once and the whole cube, so build quarter-turn permutations of
// all 54 stickers in solver coordinates. Each letter names a face and how
// many layers turn with it, counted from that face.
const layers: Record<string, [face: string, rows: number[]]> = {
  M: ['L', [1]],
  E: ['D', [1]],
  S: ['F', [1]],
  x: ['R', [0, 1, 2]],
  y: ['U', [0, 1, 2]],
  z: ['F', [0, 1, 2]],
}
for (const face of faces) {
  layers[face] = [face, [0]]
  layers[face.toLowerCase()] = [face, [0, 1]]
}

function quarter(move: string) {
  const [axis, rows] = layers[move]
  const indices = Array.from({ length: 54 }, (_, i) => i)
  const grid = (f: string) => indices.slice(startOf(f), startOf(f) + 9)
  const perm = indices.slice()
  if (rows.includes(0)) perm.splice(startOf(axis), 9, ...rotate(grid(axis), 1))
  if (rows.includes(2)) {
    const opposite = faces[(faces.indexOf(axis) + 3) % 6]
    perm.splice(startOf(opposite), 9, ...rotate(grid(opposite), 3))
  }
  // Orient the four neighboring grids so the turning face is above each
  // one, then move the chosen rows clockwise.
  const strips = [...ring[axis]].map((f) => {
    const aligned = rotate(grid(f), (4 - ring[f].indexOf(axis)) % 4)
    return rows.flatMap((row) => aligned.slice(3 * row, 3 * row + 3))
  })
  strips.forEach((row, i) => {
    const next = strips[(i + 1) % 4]
    row.forEach((from, j) => (perm[next[j]] = from))
  })
  return perm
}

const turns = Object.fromEntries(Object.keys(layers).map((m) => [m, quarter(m)]))
export const letters = Object.keys(layers).join('')

export function turn(state: string, move: string) {
  return turns[move].map((i) => state[i]).join('')
}

// Every position along a sequence, starting position included.
export function trace(state: string, moves: string[]): string[] {
  const states = [state]
  for (const move of moves) {
    const count = move.endsWith('2') ? 2 : move.endsWith("'") ? 3 : 1
    for (let n = 0; n < count; n++) state = turn(state, move[0])
    states.push(state)
  }
  return states
}

export function undo(moves: string[]): string[] {
  return moves
    .slice()
    .reverse()
    .map((m) => (m.endsWith('2') ? m : m.endsWith("'") ? m[0] : m + "'"))
}

// An algorithm that turns the whole cube ends in another grip, so walking
// it backward from solved starts with the centers out of place. Keep the
// grip and rename the colors by where their centers sit.
export function recenter(state: string): string {
  const centers = [...faces].map((f) => state[startOf(f) + 4])
  return [...state].map((c) => faces[centers.indexOf(c)] ?? c).join('')
}

// A sheet groups moves with brackets: “U' (R U2' R') [U2 R U' R']”. Keep the
// groups as chunks to learn. A half turn is always written as 2, whichever
// way the hand turns it, and “(…)*3” repeats its chunk.
export function chunks(sheet: string): string[] {
  const groups: string[] = []
  for (const [, inside, times, loose] of sheet.matchAll(/[([]([^)\]]*)[)\]](?:\*(\d))?|([^()[\]|]+)/g)) {
    const moves = (inside ?? loose).replaceAll("2'", '2').trim().replace(/\s+/g, ' ')
    if (moves) for (let n = 0; n < Number(times ?? 1); n++) groups.push(moves)
  }
  return groups
}
