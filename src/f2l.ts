import { faces, solved, startOf } from './engine'
import { type Case, chunks, recenter, sequence, trace, undo } from './moves'

// CubeHead’s Intuitive F2L sheet (cube.academy), in the order of his video.
// Every case is solved into a front slot: the right one with the right
// hand, the left one with the mirrored moves.
export const f2lVideo = '3tYj-9f4dA0'

type Words = [string, string]
export const f2lFamilies: { name: Words; short: Words }[] = [
  { name: ['Easy inserts', 'Einfach rein'], short: ['Easy', 'Einfach'] },
  { name: ['Pieces apart', 'Steine getrennt'], short: ['Apart', 'Getrennt'] },
  { name: ['Corner in the slot', 'Ecke in der Lücke'], short: ['Corner', 'Ecke'] },
  { name: ['Edge in the slot', 'Kante in der Lücke'], short: ['Edge', 'Kante'] },
  { name: ['Pieces touching', 'Steine verbunden'], short: ['Touching', 'Verbunden'] },
  { name: ['Both in the slot', 'Beide in der Lücke'], short: ['Both', 'Beide'] },
]

// [family, seconds into the video, sheet notation]
const sheet: [number, number, string][] = [
  [0, 171, "U (R U' R')"],
  [0, 223, "U' (L' U L)"],
  [0, 238, "(R U R')"],
  [0, 248, "(L' U' L)"],
  [1, 289, "U' (R U R') [U2 R U' R']"],
  [1, 306, "U (L' U' L) [U2' L' U L]"],
  [1, 322, "U' (R U2' R') [U2 R U' R']"],
  [1, 336, "U (L' U2 L) [U2' L' U L]"],
  [1, 346, "U' (R U R') [U R U R']"],
  [1, 364, "U (L' U' L) [U' L' U' L]"],
  [1, 375, "U (R U2' R') [U R U' R']"],
  [1, 391, "U' (L' U2 L) [U' L' U L]"],
  [1, 399, "U2 (R U R') [U R U' R']"],
  [1, 409, "U2 (L' U' L) [U' L' U L]"],
  [2, 428, "U' (R' F R F') [R U R']"],
  [2, 451, "U (L F' L' F) [L' U' L]"],
  [2, 461, "(R U' R') [U R U' R']"],
  [2, 481, "(L' U L) [U' L' U L]"],
  [2, 489, "(R U R') [U' R U R']"],
  [2, 511, "(L' U' L) [U L' U' L]"],
  [3, 539, "(U R U' R')*3"],
  [3, 555, "U' (R' F R F') [R U' R']"],
  [3, 574, "U' (R U' R') [U2 R U' R']"],
  [3, 592, "U (R U R') [U2' R U R']"],
  [3, 608, "U2 (R U R') [F R' F' R]"],
  [3, 657, "U2 (F' U' F) [U R U' R']"],
  [4, 707, "(R U' R') (U R U' R') [U2 R U' R']"],
  [4, 724, "(L' U L) (U' L' U L) [U2' L' U L]"],
  [4, 733, "U' (R U' R') [U R U R']"],
  [4, 747, "U (L' U L) [U' L' U' L]"],
  [4, 755, "(R U R') (U2 R U' R') [U R U' R']"],
  [4, 783, "(L' U' L) (U2' L' U L) [U' L' U L]"],
  [4, 793, "(R U2' R') [U' R U R']"],
  [4, 810, "(L' U2 L) [U L' U' L]"],
  [4, 819, "U' (L' U L) (U L' U L) [U' L' U L]"],
  [4, 847, "U (R U' R') (U' R U' R') [U R U' R']"],
  [5, 866, "(R U' R') (U' R U R') [U2 R U' R']"],
  [5, 880, "(R U' R') (U R U2' R') [U R U' R']"],
  [5, 888, "(R U' R') (U' R U' R') [d R' U' R]"],
  [5, 935, "(R U R') (U' R U' R') [U2 y' R' U' R]"],
  [5, 962, "(R U' R') (d R' U2' R) [U R' U2' R]"],
]

// The first four are the two inserts every other case ends with, for each hand.
const easy: Words[] = [
  [
    'The pair is already joined. Move it aside, open the slot, bring the pair back and close the slot. CubeHead also likes R′ F R F′ here.',
    'Das Paar hängt schon zusammen. Schieb es zur Seite, öffne die Lücke, hol das Paar zurück und schließ die Lücke. CubeHead nimmt hier auch gern R′ F R F′.',
  ],
  [
    'The mirror image for your left hand: aside, open, back, close. CubeHead also likes L F′ L′ F here.',
    'Das Spiegelbild für die linke Hand: zur Seite, öffnen, zurück, schließen. CubeHead nimmt hier auch gern L F′ L′ F.',
  ],
  [
    'You know this one: it’s the Right Trigger from the lessons. On its way down the corner picks up the edge.',
    'Den kennst du: Das ist der Burger rechts aus den Lektionen. Auf dem Weg nach unten nimmt die Ecke die Kante mit.',
  ],
  [
    'You know this one: it’s the Left Trigger from the lessons. On its way down the corner picks up the edge.',
    'Den kennst du: Das ist der Burger links aus den Lektionen. Auf dem Weg nach unten nimmt die Ecke die Kante mit.',
  ],
]

export const leftHanded = (c: Case) => c.groups.join(' ').includes('L')

// Color the cross, the slots and the pair. The last layer doesn't matter
// yet, so its pieces stay gray wherever the moves carry them.
const gray = [...solved]
  .map((c, i) => (i === 4 ? c : i < 9 || (i % 9 < 3 && !'UD'.includes(faces[Math.floor(i / 9)])) ? '?' : c))
  .join('')
export function f2lFrames(c: Case): string[] {
  const moves = sequence(c)
  return trace(recenter(trace(gray, undo(moves)).at(-1)!), moves)
}
export function f2lStart(c: Case): string {
  return recenter(trace(solved, undo(sequence(c))).at(-1)!)
}

const at = (face: string, i: number) => startOf(face) + i
const places: Record<string, number[]> = {
  UFR: [at('U', 8), at('F', 2), at('R', 0)],
  UFL: [at('U', 6), at('F', 0), at('L', 2)],
  DFR: [at('D', 2), at('F', 8), at('R', 6)],
  DFL: [at('D', 0), at('F', 6), at('L', 8)],
  UF: [at('U', 7), at('F', 1)],
  UR: [at('U', 5), at('R', 1)],
  UB: [at('U', 1), at('B', 1)],
  UL: [at('U', 3), at('L', 1)],
  FR: [at('F', 5), at('R', 3)],
  FL: [at('F', 3), at('L', 5)],
}

// Where the pair of the slot sits, and which way each piece is turned:
// the face the corner's white sticker is on, and the edge's sticker colors
// in the order of its place name.
export function pair(c: Case) {
  const [start] = f2lFrames(c)
  const side = leftHanded(c) ? 'L' : 'R'
  const find = (colors: string) =>
    Object.entries(places).find(
      ([, stickers]) =>
        stickers.length === colors.length && [...colors].every((x) => stickers.some((i) => start[i] === x)),
    )!
  const [corner, cornerAt] = find('DF' + side)
  const [edge, edgeAt] = find('F' + side)
  return {
    side,
    corner,
    white: corner[cornerAt.findIndex((i) => start[i] === 'D')],
    edge,
    edgeColors: edgeAt.map((i) => start[i]).join(''),
  }
}

// Stickers are named as painted: yellow on top, green in front, orange
// on the right and red on the left.
const where: Record<string, Words> = {
  U: ['up', 'oben'],
  D: ['down', 'unten'],
  F: ['front', 'vorne'],
  R: ['right', 'rechts'],
  L: ['left', 'links'],
  B: ['back', 'hinten'],
}
const paint: Record<string, Words> = { F: ['green', 'Grün'], R: ['orange', 'Orange'], L: ['red', 'Rot'] }

function hints(c: Case, n: number): Pick<Case, 'spot' | 'tip'> {
  const { side, corner, white, edge, edgeColors } = pair(c)
  const dir = where[white]
  const cornerWords: Words =
    corner[0] === 'U'
      ? [`Corner above the slot, white facing ${dir[0]}.`, `Ecke über der Lücke, Weiß zeigt nach ${dir[1]}.`]
      : white === 'D'
        ? ['Corner already home in the slot.', 'Ecke sitzt schon richtig in der Lücke.']
        : [`Corner in the slot, white facing ${dir[0]}.`, `Ecke in der Lücke, Weiß zeigt nach ${dir[1]}.`]
  const top = paint[edgeColors[0]]
  const edgeWords: Words =
    edge[0] === 'U'
      ? [
          `Edge on top at the ${where[edge[1]][0]}, ${top[0]} facing up.`,
          `Kante oben ${where[edge[1]][1]}, ${top[1]} zeigt nach oben.`,
        ]
      : edgeColors === 'F' + side
        ? ['Edge already home in the slot.', 'Kante sitzt schon richtig in der Lücke.']
        : ['Edge in the slot, but flipped.', 'Kante in der Lücke, aber gekippt.']
  const spot: Words = [`${cornerWords[0]} ${edgeWords[0]}`, `${cornerWords[1]} ${edgeWords[1]}`]
  if (c.family === 0) return { spot, tip: easy[n] }
  const prime = (moves: string) => moves.replaceAll("'", '′')
  const insert = prime(c.groups.at(-1)!)
  const before = c.groups.slice(0, -1).map(prime).join(' · ')
  const tip: Words = c.groups.every((g) => g === c.groups[0])
    ? [
        `The same four moves, ${c.groups.length} times in a row.`,
        `Dieselben vier Züge, ${c.groups.length}-mal hintereinander.`,
      ]
    : [
        `${before} sets the pair up. ${insert} puts it in.`,
        `${before} bereitet das Paar vor. ${insert} setzt es ein.`,
      ]
  const add = (en: string, de: string) => ((tip[0] += ' ' + en), (tip[1] += ' ' + de))
  const moves = sequence(c)
  if (moves.some((m) => m[0] === 'd'))
    add(
      'The small d turns the two lower layers together.',
      'Das kleine d dreht die beiden unteren Ebenen zusammen.',
    )
  if (moves.some((m) => m[0] === 'y'))
    add(
      'For y′, turn the whole cube like U′: the front goes to the right.',
      'Bei y′ drehst du den ganzen Würfel wie U′: Die Vorderseite wandert nach rechts.',
    )
  return { spot, tip }
}

const numbers: Record<number, number> = {}
export const f2lCases: Case[] = sheet.map(([family, videoStart, notation], i) => {
  const n = (numbers[family] = (numbers[family] ?? 0) + 1)
  const [en, de] = f2lFamilies[family].short
  const c: Case = {
    id: en + n,
    name: [`${en} ${n}`, `${de} ${n}`],
    family,
    videoStart,
    groups: chunks(notation),
    auf: '',
    spot: ['', ''],
    tip: ['', ''],
  }
  return { ...c, ...hints(c, i) }
})

// The four inserts come first: every other case ends with one of them.
export const f2lFirst = f2lCases.filter((c) => c.family === 0).map((c) => c.id)
