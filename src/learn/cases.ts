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
  title?: string // instead of the plain words for the turn
  text?: string
  mark?: string // another edge than the one this case is about, which this turn puts back
}
export type Case = {
  hold: string
  placed: string[] // edges that are home already
  edge: string // white first
  at: string // the places of its two colors in this hold
  why?: string // turn the whole cube to this hold first
  plan: string[] // one sentence, with a part for that and for each step
  steps: Step[]
  done: string
  // A side that stays turned, unlike one that gets put back: which step turned
  // it, and at which one to say so.
  skip?: { turn: number; at: number }
}
const movesOut = (edge: string) => `${edge} moves out for a moment. You’ll put it back in two turns.`
// The cases the user has shown us so far, not yet a general method.
export const cases: Case[] = [
  {
    hold: 'DF',
    placed: [],
    edge: 'UF',
    at: 'FU',
    plan: [
      'Move the edge to the right,',
      'bring it next to the green center,',
      'then turn the green side so white goes down.',
    ],
    steps: [{ move: "U'" }, { move: "R'" }, { move: 'F' }],
    done: 'Green matches its center, so white is in the right place too.',
    skip: { turn: 1, at: 3 },
  },
  {
    hold: 'DR', // green is on the right
    placed: ['UF'],
    edge: 'UR',
    at: 'RB',
    why: 'Now you can see the red center.',
    plan: [
      'Turn the cube to see red,',
      'lift the edge to the top,',
      'bring it over the red center,',
      'then turn the red side to bring it down.',
    ],
    steps: [
      {
        move: 'B',
        title: 'Turn the back side so the edge goes up',
        text: 'It goes from the right side up to the top, at the back.',
      },
      { move: 'U2', text: 'Either direction is fine. Here it takes two turns.' },
      { move: 'F2' },
    ],
    done: 'Red matches its center, so white is in the right place too.',
    skip: { turn: 0, at: 2 },
  },
  {
    hold: 'DB', // red is on the right
    placed: ['UF', 'UR'],
    edge: 'UB',
    at: 'RU',
    why: 'Now you can see the white-blue edge and its center.',
    plan: [
      'Turn the cube to see blue,',
      'bring the edge next to the blue center,',
      'turn the blue side so white goes down,',
      'then put red back.',
    ],
    steps: [{ move: "R'", text: movesOut('White-red') }, { move: 'F' }, { move: 'R', mark: 'UR' }],
    done: 'Blue matches its center, and red is back too.',
  },
  {
    hold: 'DB',
    placed: ['UF', 'UR'],
    edge: 'UB',
    at: 'RF',
    why: 'Now you can see the white-blue edge and its center.',
    plan: ['Turn the cube to see blue,', 'then turn the blue side so white goes down.'],
    steps: [{ move: 'F', text: 'The edge is already connected to the blue center.' }],
    done: 'Blue matches its center, so white is in the right place too.',
  },
  {
    hold: 'DF', // orange is on the right
    placed: ['UF', 'UR', 'UB'],
    edge: 'UL',
    at: 'RF',
    why: 'Now you can see the white-orange edge, with the orange center next to it.',
    plan: [
      'Turn the cube to see orange,',
      'lift the edge to the top,',
      'bring it over the orange center,',
      'put green back,',
      'then turn the orange side to bring it down.',
    ],
    steps: [{ move: "F'", text: movesOut('White-green') }, { move: "U'" }, { move: 'F', mark: 'UF' }, { move: 'R2' }],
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
