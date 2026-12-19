import { faces } from '../engine'

// The white edges, one by one, straight into the cross around white on the bottom.
// Turns are saved by center (D'), and listed and told as the learner sees
// them in their hold (U', the top layer).
const opposite: Record<string, string> = { U: 'D', D: 'U', R: 'L', L: 'R', F: 'B', B: 'F' }
const around: Record<string, string> = { U: 'BRFL', D: 'FRBL', F: 'URDL', B: 'ULDR', R: 'UBDF', L: 'UFDB' }

// The center at each of the learner's places, in URFDLB order.
export function centers(hold: string) {
  const [top, front] = hold
  const right = around[top][(around[top].indexOf(front) + 3) % 4]
  return [top, right, front, opposite[top], opposite[right], opposite[front]].join('')
}
export const placeOf = (hold: string, face: string) => faces[centers(hold).indexOf(face)]
export const byCenter = (hold: string, move: string) => centers(hold)[faces.indexOf(move[0])] + move.slice(1)

export type Step = {
  move: string
  title: string
  text?: string // instead of the plain words for the turn
  note?: string
  mark?: string // another edge than the one this case is about
}
export type Case = {
  hold: string
  placed: string[] // edges that are home already
  edge: string // white first
  at: string // the places of its two colors in this hold
  why?: string // turn the whole cube to this hold first
  steps: Step[]
  done: string
}
// The cases the user has shown us so far, not yet a general method.
export const cases: Case[] = [
  {
    hold: 'DF',
    placed: [],
    edge: 'UF',
    at: 'FU',
    steps: [
      { move: "U'", title: 'Connect the white-green edge to the green center' },
      { move: "R'", title: 'Connect the white-green edge to the green center' },
      { move: 'F', title: 'Connected! Now turn the green side so white goes down' },
    ],
    done: 'Green matches its center, so white is in the right place too.',
  },
  {
    hold: 'DR', // green is on the right
    placed: ['UF'],
    edge: 'UR',
    at: 'RB',
    why: 'Now you can see the red center.',
    steps: [
      {
        move: 'B',
        title: 'Bring the white-red edge up to the top',
        text: 'Turn the back side so the edge goes from the right side up to the top, at the back.',
      },
      {
        move: 'U2',
        title: 'Turn the top until the red side is over the red center',
        text: 'Either direction is fine. Here it takes two turns.',
      },
      {
        move: 'F2',
        title: 'Now turn the red side halfway around',
        text: 'White goes down, next to the white center.',
      },
    ],
    done: 'Red matches its center, so white is in the right place too.',
  },
  {
    hold: 'DB', // red is on the right
    placed: ['UF', 'UR'],
    edge: 'UB',
    at: 'RU',
    why: 'Now you can see the white-blue edge and its center.',
    steps: [
      {
        move: "R'",
        title: 'Connect the white-blue edge to the blue center',
        note: 'White-red moves out for a moment. You’ll put it back in two turns.',
      },
      { move: 'F', title: 'Connected! Now turn the blue side so white goes down' },
      { move: 'R', title: 'Now put the white-red edge back', mark: 'UR' },
    ],
    done: 'Blue matches its center, and red is back too.',
  },
  {
    hold: 'DB',
    placed: ['UF', 'UR'],
    edge: 'UB',
    at: 'RF',
    why: 'Now you can see the white-blue edge and its center.',
    steps: [{ move: 'F', title: 'It’s already connected. Turn the blue side so white goes down' }],
    done: 'Blue matches its center, so white is in the right place too.',
  },
  {
    hold: 'DF', // orange is on the right
    placed: ['UF', 'UR', 'UB'],
    edge: 'UL',
    at: 'RF',
    why: 'Now you can see the white-orange edge, with the orange center next to it.',
    steps: [
      {
        move: "F'",
        title: 'Bring the white-orange edge up to the top',
        note: 'White-green moves out for a moment. You’ll put it back in two turns.',
      },
      { move: "U'", title: 'Turn the top until the orange side is over the orange center' },
      { move: 'F', title: 'Now put the white-green edge back', mark: 'UF' },
      {
        move: 'R2',
        title: 'Now turn the orange side halfway around',
        text: 'White goes down, next to the white center.',
      },
    ],
    done: 'All four edges match their centers.',
  },
]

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
