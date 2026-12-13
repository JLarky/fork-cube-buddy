import type { Course } from './course'
import { f2lCases, f2lFamilies, f2lFirst, f2lFrames, f2lStart, f2lVideo, leftHanded } from './f2l'
import { type Case, trace } from './moves'
import { ollCases, ollFamilies, ollFirst, ollFrames, ollStart, ollVideo } from './oll'
import { preview } from './patterns'
import { cases as pllCases, diagram, frames as pllFrames, vary, yellowUp } from './pll'
import { clue, learnOrder, pllCourse } from './pll-tutorial'
import { f2lCourse, ollCourse } from './speed-courses'
import { looks } from './teach'
import { t } from './ui'

export type Drill = 'recognize' | 'recall' | 'execute'

// One step of CFOP as an algorithm sheet: its cases, how to draw them and
// what the pages around them say. PLL was first: its storage keys and
// addresses keep their old names.
export type CaseSet = {
  id: 'f2l' | 'oll' | 'pll'
  title: string
  cases: Case[]
  first: string[] // learn these first, in this order
  drills: Drill[]
  video: string
  credit: [href: string, label: string]
  course: Course
  families: () => string[]
  name: (c: Case) => string // on a card: Ua, Sune, Apart 3
  label: (c: Case) => string // as a heading: Ua perm
  frames: (c: Case) => string[] // solver coordinates, painted for the 3D cube
  start: (c: Case) => string // the real position, for setting up a cube
  picture: (c: Case, tint?: number, focus?: string) => string
  look?: (c: Case) => [number, number]
  clue?: (c: Case, state: string, angle: number) => { focus?: string; text: string }
  words: () => {
    intro: string
    lesson: string // what the tutorial covers
    first: [title: string, text: string]
    rest: [title: string, text: string]
    preset: string // tick the first cases
    question: string // recognition drill
    reading: string // notation help on a case page
  }
}

const letters = () =>
  t(
    'R, L, U, D, F, B turn the right, left, top, bottom, front and back faces clockwise as you look at each one. ′ reverses a turn. 2 means twice.',
    'R, L, U, D, F, B drehen die rechte, linke, obere, untere, vordere und hintere Seite im Uhrzeigersinn, wenn du darauf schaust. ′ kehrt die Richtung um, 2 heißt zweimal.',
  )
const named = (c: Case) => t(...c.name!)

export const pll: CaseSet = {
  id: 'pll',
  title: 'PLL',
  cases: pllCases,
  first: learnOrder,
  drills: ['recognize', 'recall', 'execute'],
  video: 'QVXKNAjl_0k',
  credit: ['https://www.cube.academy/pll-algs', 'CubeHead’s PLL Algs v1.1'],
  course: pllCourse,
  // The six 2-look cases head the list. The rest follow by what moves.
  families: () => [
    t('Edges only', 'Nur Kanten'),
    t('Corners only', 'Nur Ecken'),
    t('Adjacent swap', 'Benachbarte Ecken'),
    t('Diagonal swap', 'Diagonale Ecken'),
    t('G perms', 'G-Perms'),
  ],
  name: (c) => c.id,
  label: (c) => `${c.id} ${t('perm', 'Perm')}`,
  frames: pllFrames,
  start: (c) => pllFrames(c)[0],
  picture: (c, tint = 0, focus) => diagram(vary(pllFrames(c)[0], tint), focus),
  clue,
  words: () => ({
    intro: t(
      'The last step. The top is yellow: spot the case, then play its algorithm from memory.',
      'Der letzte Schritt. Oben ist alles gelb: Erkenne den Fall und spiel seinen Algorithmus auswendig.',
    ),
    lesson: t(
      'Six short chapters: what speedcubing is, how to read the pictures and moves, and your first algorithm.',
      'Sechs kurze Kapitel: was Speedcubing ist, wie du Bilder und Züge liest, und dein erster Algorithmus.',
    ),
    first: [
      t('Your first six', 'Deine ersten sechs'),
      t(
        'Learn them in this order. Tap a picture to study its case.',
        'Lern sie in dieser Reihenfolge. Tippe auf ein Bild, um den Fall zu lernen.',
      ),
    ],
    rest: [
      t('The other 15', 'Die anderen 15'),
      t(
        'For later. Once you know all 21, one look is enough.',
        'Für später. Wer alle 21 kennt, braucht nur noch einen Blick.',
      ),
    ],
    preset: t('First six', 'Erste sechs'),
    question: t('Which PLL is this?', 'Welcher PLL ist das?'),
    reading: `${letters()} ${t('M turns the middle slice like L. For x or y, turn the whole cube like R or U.', 'M dreht die Mitte wie L. Für x oder y drehst du den ganzen Würfel wie R oder U.')}`,
  }),
}

export const oll: CaseSet = {
  id: 'oll',
  title: 'OLL',
  cases: ollCases,
  first: ollFirst,
  drills: ['recognize', 'recall', 'execute'],
  video: ollVideo,
  credit: ['https://www.cube.academy/oll-algs', 'CubeHead’s 2 Look OLL and OLL Algs'],
  course: ollCourse,
  families: () => ollFamilies.map(({ name }) => t(...name)),
  name: named,
  label: named,
  frames: ollFrames,
  start: ollStart,
  picture: (c) => diagram(ollFrames(c)[0]),
  words: () => ({
    intro: t(
      'The third step. Two layers are done: spot the yellow shape on top, then play the algorithm that turns the whole top yellow.',
      'Der dritte Schritt. Zwei Ebenen sind fertig: Erkenne die gelbe Form oben und spiel den Algorithmus, der oben alles gelb macht.',
    ),
    lesson: t(
      'Four short chapters: the yellow shapes, the cross, the corners, and how to practice.',
      'Vier kurze Kapitel: die gelben Formen, das Kreuz, die Ecken und wie du übst.',
    ),
    first: [
      t('Your first ten', 'Deine ersten zehn'),
      t(
        'With these the top is yellow in two looks: first the cross, then the corners. You know three of them already.',
        'Mit ihnen ist oben in zwei Blicken alles gelb: erst das Kreuz, dann die Ecken. Drei davon kennst du schon.',
      ),
    ],
    rest: [
      t('The other 50', 'Die anderen 50'),
      t(
        'For much later. Every shape gets its own algorithm, and one look is enough.',
        'Für viel später. Jede Form bekommt ihren eigenen Algorithmus, und ein Blick reicht.',
      ),
    ],
    preset: t('First ten', 'Erste zehn'),
    question: t('Which OLL is this?', 'Welcher OLL ist das?'),
    reading: `${letters()} ${t('A small letter (r, f, u) takes the slice next to that side along. M is the middle slice, turned like L. S is the slice behind the front, turned like F.', 'Ein kleiner Buchstabe (r, f, u) nimmt die Scheibe neben dieser Seite mit. M ist die mittlere Scheibe, gedreht wie L. S ist die Scheibe hinter der Vorderseite, gedreht wie F.')}`,
  }),
}

export const f2l: CaseSet = {
  id: 'f2l',
  title: 'F2L',
  cases: f2lCases,
  first: f2lFirst,
  drills: ['recall', 'execute'],
  video: f2lVideo,
  credit: ['https://www.cube.academy/intuitive-f2l-algs', 'CubeHead’s Intuitive F2L'],
  course: f2lCourse,
  families: () => f2lFamilies.map(({ name }) => t(...name)),
  name: named,
  label: named,
  frames: f2lFrames,
  start: f2lStart,
  // Look at a left slot from the left: the left side takes the front's place.
  picture: (c) => {
    const [start] = f2lFrames(c)
    return preview(yellowUp(leftHanded(c) ? trace(start, ["y'"]).at(-1)! : start))
  },
  look: (c) => (leftHanded(c) ? looks.left : looks.right),
  words: () => ({
    intro: t(
      'The second step. A corner and its edge go into their slot together, as a pair. Understand the moves, don’t memorize them.',
      'Der zweite Schritt. Eine Ecke und ihre Kante wandern zusammen in ihre Lücke, als Paar. Die Züge musst du verstehen, nicht auswendig lernen.',
    ),
    lesson: t(
      'Five short chapters: what a pair is, the two ways in, how to join a pair, and what to do with stuck pieces.',
      'Fünf kurze Kapitel: was ein Paar ist, die zwei Wege hinein, wie du ein Paar baust und was bei festsitzenden Steinen hilft.',
    ),
    first: [
      t('The four ways in', 'Die vier Wege hinein'),
      t(
        'Every other case ends with one of these. The gray pieces belong to the last layer and don’t matter yet.',
        'Jeder andere Fall endet mit einem von ihnen. Die grauen Steine gehören zur letzten Ebene und sind noch egal.',
      ),
    ],
    rest: [
      t('The other 37', 'Die anderen 37'),
      t(
        'Each one first sets the pair up, then uses a way in. Try them yourself before you look.',
        'Jeder baut erst das Paar auf und nimmt dann einen der Wege hinein. Probier selbst, bevor du nachschaust.',
      ),
    ],
    preset: t('First four', 'Erste vier'),
    question: '',
    reading: `${letters()} ${t('The small d turns the two lower layers together. For y, turn the whole cube like U.', 'Das kleine d dreht die beiden unteren Ebenen zusammen. Für y drehst du den ganzen Würfel wie U.')}`,
  }),
}

export const sets = [f2l, oll, pll]
