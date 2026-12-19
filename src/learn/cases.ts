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

// Where to look from, instead of the front right. The hold stays the same.
export const views = { left: [0, 1.16], back: [0, 2.85] } satisfies Record<string, [number, number]>
export type Step = {
  move: string
  title: string
  text?: string // instead of the plain words for the turn
  note?: string
  view?: keyof typeof views
  mark?: string // another edge than the one this case is about
}
export type Case = {
  hold: string
  placed: string[] // edges that are home already
  edge: string // white first
  at: string // the places of its two colors in this hold
  steps: Step[]
  done: string
  view?: Step['view'] // once it is done
}
const tilt = 'Tilt your cube a little to see the red center on the left.'
const peek = 'Peek at the back left of your cube.'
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
    hold: 'DF',
    placed: ['UF'],
    edge: 'UR',
    at: 'FR',
    steps: [
      {
        move: 'R',
        title: 'Bring the white-red edge up to the top',
        note: 'From there it goes over the red center, then down into place.',
      },
      {
        move: 'U2',
        title: 'Turn the top until the red side is over the red center',
        text: 'Either direction is fine. Here it takes two turns.',
        note: tilt,
        view: 'left',
      },
      {
        move: 'L2',
        title: 'Now turn the red side halfway around',
        text: 'White goes down, next to the white center.',
        note: tilt,
        view: 'left',
      },
    ],
    done: 'Red matches its center, so white is in the right place too.',
    view: 'left',
  },
  {
    hold: 'DF',
    placed: ['UF', 'UR'],
    edge: 'UB',
    at: 'LU',
    // Seen from the back, left and right swap and "toward you" points away.
    // Say where the edge goes instead.
    steps: [
      {
        move: "L'",
        title: 'Connect the white-blue edge to the blue center',
        text: 'Turn the left side so the white-blue edge goes to the back.',
        note: `${peek} White-red moves out for a moment. You’ll put it back in two turns.`,
        view: 'back',
      },
      {
        move: 'B',
        title: 'Connected! Now turn the blue side so white goes down',
        text: 'Turn the back side so the white-blue edge goes to the bottom.',
        note: peek,
        view: 'back',
      },
      { move: 'L', title: 'Now put the white-red edge back', view: 'left', mark: 'UR' },
    ],
    done: 'Blue matches its center, and red is back too.',
    view: 'back',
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
