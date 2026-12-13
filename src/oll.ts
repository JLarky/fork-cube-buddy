import { side, solved, startOf } from './engine'
import { type Case, chunks, recenter, sequence, trace, undo } from './moves'

// CubeHead’s 2-look OLL and OLL sheets (cube.academy), in the order of his
// videos. Every picture is the algorithm walked backward from solved, so a
// case is always shown from the angle its algorithm starts from.
export const twoLookVideo = '6PSBaxlBqRg'
export const ollVideo = 'Q947zZRYMdg'

// Family 0 only looks at the edges. Family 1 has the yellow cross already.
export const ollFamilies: { name: [string, string]; short: [string, string]; shape: [string, string] }[] = [
  { name: ['Make the cross', 'Kreuz bauen'], short: ['', ''], shape: ['', ''] },
  { name: ['Cross done', 'Kreuz fertig'], short: ['', ''], shape: ['', ''] },
  {
    name: ['T shapes', 'T-Formen'],
    short: ['T', 'T'],
    shape: ['The yellow on top makes a T.', 'Oben bildet Gelb ein T.'],
  },
  {
    name: ['Blocks', 'Blöcke'],
    short: ['Block', 'Block'],
    shape: [
      'A yellow 2×2 block sits in one corner of the top.',
      'Oben sitzt ein gelber 2×2-Block in einer Ecke.',
    ],
  },
  {
    name: ['Edges only', 'Nur Kanten'],
    short: ['Edges', 'Kanten'],
    shape: [
      'All four corners are yellow on top. Only edges need flipping.',
      'Alle vier Ecken sind oben gelb. Nur Kanten müssen gekippt werden.',
    ],
  },
  {
    name: ['Lightning bolts', 'Blitze'],
    short: ['Lightning', 'Blitz'],
    shape: ['The yellow on top makes a lightning bolt.', 'Oben bildet Gelb einen Blitz.'],
  },
  {
    name: ['P shapes', 'P-Formen'],
    short: ['P', 'P'],
    shape: [
      'The yellow on top makes a P: a block with a stem.',
      'Oben bildet Gelb ein P: ein Block mit Stiel.',
    ],
  },
  {
    name: ['C shapes', 'C-Formen'],
    short: ['C', 'C'],
    shape: ['The yellow on top makes a C.', 'Oben bildet Gelb ein C.'],
  },
  {
    name: ['Fish', 'Fische'],
    short: ['Fish', 'Fisch'],
    shape: ['The yellow on top makes a fish.', 'Oben bildet Gelb einen Fisch.'],
  },
  {
    name: ['W shapes', 'W-Formen'],
    short: ['W', 'W'],
    shape: ['The yellow on top makes a W, like a staircase.', 'Oben bildet Gelb ein W, wie eine Treppe.'],
  },
  {
    name: ['Hooks', 'Haken'],
    short: ['Hook', 'Haken'],
    shape: [
      'Only a small yellow hook on top: the center and two edges.',
      'Oben ist nur ein kleiner gelber Haken: die Mitte und zwei Kanten.',
    ],
  },
  {
    name: ['Lines', 'Balken'],
    short: ['Line', 'Balken'],
    shape: ['Only a yellow line on top.', 'Oben ist nur ein gelber Balken.'],
  },
  {
    name: ['L shapes', 'L-Formen'],
    short: ['L', 'L'],
    shape: [
      'A yellow line on top with one extra corner.',
      'Oben ein gelber Balken mit einer zusätzlichen Ecke.',
    ],
  },
  {
    name: ['Awkward shapes', 'Schräge Formen'],
    short: ['Awkward', 'Schräg'],
    shape: ['A yellow hook on top and two more corners.', 'Oben ein gelber Haken und zwei weitere Ecken.'],
  },
  {
    name: ['Dots', 'Punkte'],
    short: ['Dot', 'Punkt'],
    shape: ['No yellow edge on top.', 'Oben ist keine Kante gelb.'],
  },
]

type Words = [string, string]
const first: [
  id: string,
  name: Words,
  family: number,
  video: number,
  sheet: string,
  spot: Words,
  tip: Words,
][] = [
  [
    'Line',
    ['Line', 'Balken'],
    0,
    48,
    "F (R U R' U') F'",
    [
      'Two yellow edges and the center make a line. Hold it flat, from left to right.',
      'Zwei gelbe Kanten und die Mitte bilden einen Balken. Halte ihn quer, von links nach rechts.',
    ],
    [
      'You know this one: it’s the Line algorithm from the lessons. Open the front, R U R′ U′, close the front.',
      'Den kennst du: Das ist der Balken-Move aus den Lektionen. Vorne öffnen, R U R′ U′, vorne schließen.',
    ],
  ],
  [
    'Hook',
    ['Hook', 'Haken'],
    0,
    68,
    "f (R U R' U') f'",
    [
      'Two yellow edges and the center make a hook. Hold its arms toward you and to the right.',
      'Zwei gelbe Kanten und die Mitte bilden einen Haken. Halte seine Arme zu dir und nach rechts.',
    ],
    [
      'Like Line, but the first and last move take two layers: f is the front together with the slice behind it.',
      'Wie beim Balken, nur nehmen der erste und der letzte Zug zwei Ebenen mit: f ist die Vorderseite samt der Scheibe dahinter.',
    ],
  ],
  [
    'Dot',
    ['Dot', 'Punkt'],
    0,
    88,
    "F (R U R' U') F' | f (R U R' U') f'",
    [
      'No yellow edge on top, only the center. Any side can face you.',
      'Oben ist keine Kante gelb, nur die Mitte. Jede Seite kann nach vorne.',
    ],
    [
      'Nothing new to learn: play Line, then Hook right after it.',
      'Nichts Neues zu lernen: Spiel den Balken und gleich danach den Haken.',
    ],
  ],
  [
    'Sune',
    ['Sune', 'Sune'],
    1,
    113,
    "R U R' U (R U2 R')",
    [
      'One yellow corner on top: a fish. Hold that corner at the front left. A yellow sticker faces you at the front right.',
      'Eine gelbe Ecke oben: ein Fisch. Halte diese Ecke vorne links. Vorne rechts zeigt ein gelbes Feld zu dir.',
    ],
    [
      'You know Sune from the lessons. Right side up and down twice, with the top turning the same way each time.',
      'Sune kennst du aus den Lektionen. Rechts zweimal hoch und runter, und oben dreht dabei immer in dieselbe Richtung.',
    ],
  ],
  [
    'AntiSune',
    ['Anti-Sune', 'Anti-Sune'],
    1,
    133,
    "(R U2 R') U' R U' R'",
    [
      'A fish again, but hold its yellow corner at the back right. A yellow sticker faces you at the front left.',
      'Wieder ein Fisch, aber halte seine gelbe Ecke hinten rechts. Vorne links zeigt ein gelbes Feld zu dir.',
    ],
    [
      'It’s Sune played backward: start with R U2 R′, then U′ R U′ R′.',
      'Das ist Sune rückwärts: erst R U2 R′, dann U′ R U′ R′.',
    ],
  ],
  [
    'DoubleSune',
    ['Double Sune', 'Doppel-Sune'],
    1,
    218,
    "R U R' U (R U' R' U) R U2 R'",
    [
      'No yellow corner on top. Yellow headlights on two opposite sides: hold them left and right.',
      'Oben ist keine Ecke gelb. Gelbe Scheinwerfer auf zwei gegenüberliegenden Seiten: Halte sie links und rechts.',
    ],
    [
      'Sune with an extra loop in the middle: R U R′ U, then R U′ R′ U, then R U2 R′.',
      'Sune mit einer Extraschleife in der Mitte: R U R′ U, dann R U′ R′ U, dann R U2 R′.',
    ],
  ],
  [
    'Pi',
    ['Pi', 'Pi'],
    1,
    239,
    "R U2 (R2 U') (R2 U') R2 U2 R",
    [
      'No yellow corner on top. Yellow headlights on one side only: hold them on the left.',
      'Oben ist keine Ecke gelb. Gelbe Scheinwerfer nur auf einer Seite: Halte sie links.',
    ],
    [
      'Only the right side and the top move. In the middle the right side makes three half turns with U′ between them.',
      'Nur rechts und oben bewegen sich. In der Mitte dreht rechts dreimal halb herum, mit U′ dazwischen.',
    ],
  ],
  [
    'Chameleon',
    ['Chameleon', 'Chamäleon'],
    1,
    266,
    "(r U R' U') (r' F R F')",
    [
      'Two yellow corners on top, side by side: hold them on the right. On the left, yellow faces front and back.',
      'Zwei gelbe Ecken oben nebeneinander: Halte sie rechts. Links zeigt Gelb nach vorne und nach hinten.',
    ],
    [
      'The small r takes two layers: the right side and the middle slice. CubeHead’s big sheet solves this case from another side with R U R D R′ U′ R D′ R2.',
      'Das kleine r nimmt zwei Ebenen mit: die rechte Seite und die mittlere Scheibe. CubeHeads großes Blatt löst diesen Fall von einer anderen Seite mit R U R D R′ U′ R D′ R2.',
    ],
  ],
  [
    'Kite',
    ['Kite', 'Drachen'],
    1,
    297,
    "F' (r U R' U') (r' F R)",
    [
      'Two yellow corners on top, diagonally: front left and back right. A yellow sticker faces you at the front right.',
      'Zwei gelbe Ecken oben, schräg gegenüber: vorne links und hinten rechts. Vorne rechts zeigt ein gelbes Feld zu dir.',
    ],
    [
      'Almost Chameleon: the F′ moves from the end to the start. CubeHead’s big sheet solves this case from another side with R2 D′ R U′ R′ D R U R.',
      'Fast wie das Chamäleon: Das F′ wandert vom Ende an den Anfang. CubeHeads großes Blatt löst diesen Fall von einer anderen Seite mit R2 D′ R U′ R′ D R U R.',
    ],
  ],
  [
    'Headlights',
    ['Headlights', 'Scheinwerfer'],
    1,
    327,
    "R2 D (R' U2 R) D' (R' U2 R')",
    [
      'Two yellow corners on top, side by side at the back. In front, two yellow headlights face you.',
      'Zwei gelbe Ecken oben nebeneinander: Halte sie hinten. Vorne zeigen zwei gelbe Scheinwerfer zu dir.',
    ],
    [
      'Push D with your left ring finger and pull it back for D′. R′ U2 R comes twice, but the second time it ends with R′.',
      'Schieb D mit dem linken Ringfinger und zieh es bei D′ zurück. R′ U2 R kommt zweimal, endet beim zweiten Mal aber mit R′.',
    ],
  ],
]

// [family, seconds into the OLL video, sheet notation]
const rest: [number, number, string][] = [
  [2, 160, "F (R U R' U') F'"],
  [2, 162, "(R U R' U') (R' F R F')"],
  [3, 193, "(r U2 R') U' R U' r'"],
  [3, 225, "(r' U2 R) U R' U r"],
  [4, 247, "(r U R' U') M (U R U' R')"],
  [4, 264, "(R U R' U') M' (U R U' r')"],
  [5, 283, "r U R' U (R U2 r')"],
  [5, 298, "R' F' (r U' r') F2 R"],
  [5, 317, "r' (R2 U R' U R U2 R') U M'"],
  [5, 342, "r (R2 U' R U' R' U2 R) U' M"],
  [5, 369, "(f R' F' R) (U R U' R') S'"],
  [5, 392, "f' (r U r' U') (r' F r S)"],
  [6, 415, "F (U R U' R') F'"],
  [6, 436, "R' (U' F' U F) R"],
  [6, 451, "R' U' F (U R U' R') F' R"],
  [6, 477, "S (R U R' U') (R' F R f')"],
  [7, 496, "R' U' (R' F R F') U R"],
  [7, 517, "(f R f') (U' r' U') (R U M')"],
  [8, 560, "(F R' F' R) (U R U' R')"],
  [8, 577, "R U2 R2' (F R F' R) U2 R'"],
  [8, 599, "(R U R' U') R' F (R2 U R' U') F'"],
  [8, 623, "R U R' U (R' F R F') R U2 R'"],
  [9, 648, "(R U R' U) R U' R' U' (R' F R F')"],
  [9, 670, "(L' U' L U') L' U L U (r U' r' F)"],
  [10, 690, "F (R U R' U') (R U R' U') F'"],
  [10, 703, "(F R' F' R) U2 (R U' R' U) R U2 R'"],
  [10, 723, "r U R' U (R U' R' U) R U2 r'"],
  [10, 741, "r' U' R U' (R' U R U') R' U2 r"],
  [10, 766, "r U' (r2' U) (r2 U) r2' U' r"],
  [10, 789, "r' U (r2 U') (r2' U') r2 U r'"],
  [11, 814, "F (U R U' R') (U R U' R') F'"],
  [11, 844, "R' (F' U' F U') R U R' U R"],
  [11, 864, "r U r' (U R U' R') (U R U' R') r U' r'"],
  [11, 887, "R' F (R U R U') R2 F' R2 U' R' U (R U R')"],
  [12, 921, "r U r' (R U R' U') r U' r'"],
  [12, 944, "R' F' R (L' U' L U) R' F R"],
  [12, 964, "(F U R U') R2 F' R (U R U' R')"],
  [12, 983, "R' F (R U R') F' R (F U' F')"],
  [13, 1006, "r2 D' (r U r') D r2 U' (r' U' r)"],
  [13, 1026, "F U (R U2 R' U') (R U2 R' U') F'"],
  [13, 1047, "(R U R' U R U2 R') F (R U R' U') F'"],
  [13, 1071, "R' U' F2 u' (R U R') D R2 B"],
  [14, 1107, "R U2 (R2 F R F') U2 (R' F R F')"],
  [14, 1125, "f (U R U' R') S' (U R U' R') F'"],
  [14, 1144, "(F R' F' R) U S' (R U' R') S"],
  [14, 1161, "S' (R U R') S U' (R' F R F')"],
  [14, 1187, "(r U R' U R U2 r') (r' U' R U' R' U2 r)"],
  [14, 1202, "(R' F2 R2 U2 R') F' (R U2 R2 F2 R)"],
  [14, 1232, "S R' U' (R U) (R U) R U' R' S'"],
  [14, 1254, "(R' F2 R2 U2 R') F (R U2 R2 F2 R)"],
]

const blank = { auf: '', spot: ['', ''] as Words, tip: ['', ''] as Words }

// The case as it sits on a real cube: first two layers solved, colors and all.
export function ollStart(c: Case): string {
  return recenter(trace(solved, undo(sequence(c))).at(-1)!)
}

// Only yellow matters here. Paint the other stickers of the last layer
// gray, and leave the corners open while a case only looks at the edges.
export function ollFrames(c: Case): string[] {
  const start = [...ollStart(c)]
  const corner = (i: number) => i % 2 === 0
  for (let i = 0; i < 9; i++) if (c.family === 0 && i !== 4 && corner(i)) start[i] = '-'
  for (const face of 'FRBL')
    for (let i = 0; i < 3; i++) {
      const at = startOf(face) + i
      start[at] = c.family === 0 && corner(i) ? '-' : start[at] === 'U' ? 'U' : '?'
    }
  for (let i = 0; i < 9; i++) if (start[i] !== 'U' && start[i] !== '-') start[i] = '?'
  return trace(start.join(''), sequence(c))
}

// Yellow stickers on the front, right, back and left of the top layer.
export function yellowSides(c: Case): number[] {
  const [start] = ollFrames(c)
  return [...'FRBL'].map((face) => [...side(start, face).slice(0, 3)].filter((s) => s === 'U').length)
}

function hints(c: Case): Pick<Case, 'spot' | 'tip'> {
  const moves = sequence(c)
  const [f, r, b, l] = yellowSides(c)
  const { shape } = ollFamilies[c.family]
  const tip: Words = [
    `${moves.length} moves in ${c.groups.length} chunks.`,
    `${moves.length} Züge in ${c.groups.length} Happen.`,
  ]
  const add = (en: string, de: string) => ((tip[0] += ' ' + en), (tip[1] += ' ' + de))
  const letters = moves.join('')
  if (/[rlfud]/.test(letters))
    add(
      'A small letter turns two layers at once: the side and the slice next to it.',
      'Ein kleiner Buchstabe dreht zwei Ebenen auf einmal: die Seite und die Scheibe daneben.',
    )
  if (letters.includes('M'))
    add('M is the middle slice, turned like L.', 'M ist die mittlere Scheibe, gedreht wie L.')
  if (letters.includes('S'))
    add(
      'S is the slice between front and back, turned like F.',
      'S ist die Scheibe zwischen vorne und hinten, gedreht wie F.',
    )
  return {
    spot: [
      `${shape[0]} Yellow on the sides: ${f} in front, ${r} right, ${b} at the back, ${l} left.`,
      `${shape[1]} Gelb an den Seiten: vorne ${f}, rechts ${r}, hinten ${b}, links ${l}.`,
    ],
    tip,
  }
}

const numbers: Record<number, number> = {}
export const ollCases: Case[] = [
  ...first.map(([id, name, family, videoStart, sheet, spot, tip]) => ({
    ...blank,
    id,
    name,
    family,
    video: twoLookVideo,
    videoStart,
    groups: chunks(sheet),
    spot,
    tip,
  })),
  ...rest.map(([family, videoStart, sheet]) => {
    const n = (numbers[family] = (numbers[family] ?? 0) + 1)
    const [en, de] = ollFamilies[family].short
    const c: Case = {
      ...blank,
      id: en + n,
      name: [`${en} ${n}`, `${de} ${n}`],
      family,
      videoStart,
      groups: chunks(sheet),
    }
    return { ...c, ...hints(c) }
  }),
]

// Edges first, then corners: with these ten the top turns yellow in two looks.
export const ollFirst = first.map(([id]) => id)
