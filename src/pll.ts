import { faces, solved, startOf } from './engine'
import { defaultPalette, hex } from './palette'
import { ring, rotate } from './tracker'

export type PLL = {
  id: string
  family: number
  videoStart: number // Seconds into CubeHead’s video, from cube.academy/pll-algs.
  groups: string[]
  auf: string
  spot: [string, string]
  tip: [string, string]
}

// CubeHead PLL 1.1, individual case pages. A half turn is always written
// as 2, regardless of which hand does it. Keep the final U adjustment
// separate: it depends on how the last layer lines up with the centers.
// Choose setups that isolate the named cycles: corners solved for EPLL,
// edges solved for CPLL, two swaps for families 2 and 3, and two 3-cycles
// with the matching pair solved for G.
export const cases: PLL[] = [
  {
    id: 'Ua', family: 0, videoStart: 21,
    groups: ["R U R' U R'", "U' R2 U'", "R' U R' U R"], auf: 'U2',
    spot: [
      'Full row in front. On the left, the edge is the opposite color to both corners.',
      'Volle Reihe vorne. Links hat die Kante die Gegenfarbe der beiden Ecken.',
    ],
    tip: [
      'Keep your grip through the R2. Use your left index finger for both U′ turns.',
      'Greif beim R2 nicht um. Dreh beide U′ mit dem linken Zeigefinger.',
    ],
  },
  {
    id: 'Ub', family: 0, videoStart: 55,
    groups: ["R' U", "R' U'", "R' U'", "R' U", 'R U R2'], auf: '',
    spot: [
      'Full row in front. On the right, the edge is the opposite color to both corners.',
      'Volle Reihe vorne. Rechts hat die Kante die Gegenfarbe der beiden Ecken.',
    ],
    tip: [
      'Practice the two R′ U′ pairs together. Let your left index finger take both U′ turns.',
      'Übe die beiden R′ U′ als Paar. Dreh beide U′ mit dem linken Zeigefinger.',
    ],
  },
  {
    id: 'H', family: 0, videoStart: 96,
    groups: ["M2 U'", 'M2 U2', "M2 U'", 'M2'], auf: '',
    spot: [
      'All four edges show the opposite color to their corners. Any side can face you.',
      'Alle vier Kanten haben die Gegenfarbe ihrer Ecken. Jede Seite kann nach vorne.',
    ],
    tip: [
      'Use your right hand for M2 and flick U2 with two fingers of your left hand.',
      'Dreh M2 mit rechts und schnipp U2 mit zwei Fingern der linken Hand.',
    ],
  },
  {
    id: 'Z', family: 0, videoStart: 124,
    groups: ["M' U'", "M2 U'", "M2 U'", "M' U2 M2"], auf: 'U',
    spot: [
      'Front and right form a checkerboard of the same two colors. They’re not opposites.',
      'Vorne und rechts bilden zwei Farben ein Schachbrett. Es sind keine Gegenfarben.',
    ],
    tip: [
      'Flick the middle slice up for M′. Keep your left hand free for the three U′ turns.',
      'Schnipp die Mitte bei M′ nach oben. Lass die linke Hand für die drei U′ frei.',
    ],
  },
  {
    id: 'Aa', family: 1, videoStart: 164,
    groups: ['x', "R' U R'", 'D2', "R U' R'", 'D2 R2', "x'"], auf: '',
    spot: [
      'Block at the front left. The two matching corners (headlights) face back.',
      'Block vorne links. Die gleichfarbigen Ecken (Scheinwerfer) zeigen nach hinten.',
    ],
    tip: [
      'Combine x and R′: hold the right layer still and roll the other two up together.',
      'Verbinde x und R′: Halte die rechte Ebene fest und dreh die beiden anderen zusammen hoch.',
    ],
  },
  {
    id: 'Ab', family: 1, videoStart: 201,
    groups: ['x', 'R2 D2', "R U R'", 'D2', "R U' R", "x'"], auf: '',
    spot: ['Block at the front left, headlights on the right.', 'Block vorne links, Scheinwerfer rechts.'],
    tip: [
      'Try a ring finger flick followed by a pinky flick for each D2.',
      'Schnipp bei jedem D2 erst mit dem Ringfinger, dann mit dem kleinen Finger.',
    ],
  },
  {
    id: 'E', family: 1, videoStart: 229,
    groups: ["x'", "R U' R' D", "R U R' D'", "R U R' D", "R U' R' D'", 'x'], auf: '',
    spot: [
      'No bars or headlights. The right edge matches the front sticker of the front-right corner.',
      'Keine Balken oder Scheinwerfer. Die rechte Kante passt zur Vorderseite der Ecke vorne rechts.',
    ],
    tip: [
      'Alternate D and D′ after each group of three. Push D′ with your left ring finger.',
      'Wechsle nach jeder Dreiergruppe zwischen D und D′. Schieb D′ mit dem linken Ringfinger.',
    ],
  },
  {
    id: 'T', family: 2, videoStart: 289,
    groups: ["R U R' U'", "R' F R2 U'", "R' U'", "R U R' F'"], auf: '',
    spot: [
      'Headlights on the left with a short bar touching each end, one in front and one behind.',
      'Scheinwerfer links. An jedem Ende liegt ein kurzer Balken, einer vorne und einer hinten.',
    ],
    tip: [
      'Use your left index finger for U′ so your right wrist is ready for the next R′.',
      'Dreh U′ mit dem linken Zeigefinger. So ist das rechte Handgelenk fürs nächste R′ frei.',
    ],
  },
  {
    id: 'F', family: 2, videoStart: 332,
    groups: ["R' U' F'", "R U R' U'", "R' F R2 U'", "R' U' R U", "R' U R"], auf: '',
    spot: [
      'Full row on the left. The other three sides each show three different colors.',
      'Volle Reihe links. Auf den anderen drei Seiten siehst du je drei verschiedene Farben.',
    ],
    tip: [
      'Drill the opening R′ U′ F′ into the familiar first two groups of T.',
      'Übe den Übergang von R′ U′ F′ zu den ersten beiden Gruppen von T.',
    ],
  },
  {
    id: 'Ja', family: 2, videoStart: 413,
    groups: ["R' U L' U2", "R U' R' U2", 'R L'], auf: "U'",
    spot: [
      'Full row in front. On each other side the matching pair is on the left as you face it.',
      'Volle Reihe vorne. Auf jeder anderen Seite bilden die beiden linken Felder ein Paar.',
    ],
    tip: [
      'Finish R and L together. Turn your wrists in opposite directions.',
      'Dreh R und L zum Schluss gleichzeitig. Beweg die Handgelenke in entgegengesetzte Richtungen.',
    ],
  },
  {
    id: 'Jb', family: 2, videoStart: 370,
    groups: ["R U R' F'", "R U R' U'", "R' F", "R2 U' R'"], auf: "U'",
    spot: [
      'Full row on the left. On each other side the matching pair is on the right as you face it.',
      'Volle Reihe links. Auf jeder anderen Seite bilden die beiden rechten Felder ein Paar.',
    ],
    tip: [
      'Start with R U R′ twice. Finish it with F′ the first time and U′ the second.',
      'Starte zweimal mit R U R′. Häng beim ersten Mal F′ an, beim zweiten Mal U′.',
    ],
  },
  {
    id: 'Ra', family: 2, videoStart: 443,
    groups: ["R U' R' U'", 'R U R', 'D', "R' U' R", "D'", "R' U2 R'"], auf: "U'",
    spot: [
      'Headlights on the left. Only one bar touches them, at the front.',
      'Scheinwerfer links. Nur vorne schließt ein Balken an.',
    ],
    tip: [
      'Push D′ with your left ring finger. Your right hand can go straight into R′ U2 R′.',
      'Schieb D′ mit dem linken Ringfinger. Rechts kannst du direkt mit R′ U2 R′ weitermachen.',
    ],
  },
  {
    id: 'Rb', family: 2, videoStart: 485,
    groups: ["R' U2 R U2", "R' F", "R U R' U'", "R' F' R2"], auf: "U'",
    spot: [
      'Headlights in front. Only one bar touches them, on the left.',
      'Scheinwerfer vorne. Nur links schließt ein Balken an.',
    ],
    tip: [
      'Double-flick the first U2 with your right hand and the second with your left.',
      'Schnipp das erste U2 mit zwei Fingern rechts, das zweite mit zwei Fingern links.',
    ],
  },
  {
    id: 'Y', family: 3, videoStart: 528,
    groups: ['F', "R U' R' U'", "R U R' F'", "R U R' U'", "R' F R F'"], auf: '',
    spot: [
      'Two bars point toward the front-right corner. Its stickers show the opposite colors to the bars.',
      'Zwei Balken zeigen zur Ecke vorne rechts. Beide Farben der Ecke sind Gegenfarben der Balken.',
    ],
    tip: [
      'Practice up to the first F′, then drill the last two groups as a separate rhythm.',
      'Übe bis zum ersten F′. Spiel die letzten beiden Gruppen in einem eigenen Rhythmus durch.',
    ],
  },
  {
    id: 'V', family: 3, videoStart: 654,
    groups: ["R' U R' U'", 'y', "R' F' R2 U'", "R' U R' F", 'R F'], auf: '',
    spot: [
      'Block at the front left, like Aa or Ab, but there are no headlights anywhere.',
      'Block vorne links wie bei Aa oder Ab, aber nirgends Scheinwerfer.',
    ],
    tip: [
      'Bring the right face to the front for y. Use your right index finger for the last two F turns.',
      'Hol bei y die rechte Seite nach vorne. Dreh die letzten beiden F mit dem rechten Zeigefinger.',
    ],
  },
  {
    id: 'Na', family: 3, videoStart: 567,
    groups: ["R U R' U", "R U R' F'", "R U R' U'", "R' F", "R2 U' R'", "U2 R U' R'"], auf: '',
    spot: [
      'Every side has a bar on the right. The lone corner always shows the opposite color.',
      'Auf jeder Seite sitzt rechts ein Balken. Die einzelne Ecke hat immer die Gegenfarbe.',
    ],
    tip: [
      'Only learn the first and last groups. Your hands can play Jb in between.',
      'Lern nur die erste und letzte Gruppe neu. Dazwischen steckt der ganze Jb.',
    ],
  },
  {
    id: 'Nb', family: 3, videoStart: 609,
    groups: ["R' U R U'", "R' F' U' F", "R U R' F", "R' F'", "R U' R"], auf: '',
    spot: [
      'Every side has a bar on the left. The lone corner always shows the opposite color.',
      'Auf jeder Seite sitzt links ein Balken. Die einzelne Ecke hat immer die Gegenfarbe.',
    ],
    tip: [
      'Drill F′ U′ F slowly. Use your left index finger for U′ and your right for F.',
      'Übe F′ U′ F langsam. Nimm für U′ den linken Zeigefinger und für F den rechten.',
    ],
  },
  {
    id: 'Ga', family: 4, videoStart: 710,
    groups: ['R2 U', "R' U R' U'", "R U' R2", "D U'", "R' U R D'"], auf: 'U',
    spot: [
      'Headlights on the left. A single bar sits at the right end of the front row.',
      'Scheinwerfer links. Der einzige Balken sitzt vorne am rechten Ende der Reihe.',
    ],
    tip: [
      'Start with your right thumb underneath. Use your left ring finger for the final D′.',
      'Starte mit dem rechten Daumen unten. Dreh das letzte D′ mit dem linken Ringfinger.',
    ],
  },
  {
    id: 'Gb', family: 4, videoStart: 740,
    groups: ['D', "R' U' R U", "D'", "R2 U R' U", "R U' R U'", 'R2'], auf: "U'",
    spot: [
      'Headlights on the left. The only bar is on the right face, toward the back.',
      'Scheinwerfer links. Der einzige Balken sitzt auf der rechten Seite ganz hinten.',
    ],
    tip: [
      'Practice the first six moves together. Undo the opening D before starting R2.',
      'Übe die ersten sechs Züge zusammen. Nimm das D vom Anfang noch vor dem R2 zurück.',
    ],
  },
  {
    id: 'Gc', family: 4, videoStart: 775,
    groups: ['R2 F2', 'R U2 R U2', "R' F", "R U R' U'", "R' F R2"], auf: '',
    spot: [
      'Headlights on the right. A single bar sits at the left end of the front row.',
      'Scheinwerfer rechts. Der einzige Balken sitzt vorne am linken Ende der Reihe.',
    ],
    tip: [
      'Play R U2 twice in the same rhythm. Try double flicks with alternating hands.',
      'Dreh zweimal R U2 im selben Takt. Schnipp U2 mit zwei Fingern, erst rechts, dann links.',
    ],
  },
  {
    id: 'Gd', family: 4, videoStart: 808,
    groups: ["R U R' U'", 'D', "R2 U' R U'", "R' U R' U", "R2 D'"], auf: 'U',
    spot: [
      'Headlights on the left. The only bar is on the right face, toward the front.',
      'Scheinwerfer links. Der einzige Balken sitzt auf der rechten Seite ganz vorne.',
    ],
    tip: [
      'Try turning U′ and D together at the end of the opening four moves.',
      'Versuch beim vierten Zug U′ und D gleichzeitig zu drehen.',
    ],
  },
]

export function sequence(p: PLL): string[] {
  const moves = p.groups.join(' ').split(' ')
  if (p.auf) moves.push(p.auf)
  return moves
}

function inverse(p: PLL) {
  return sequence(p)
    .reverse()
    .map((m) => (m.endsWith('2') ? m : m.endsWith("'") ? m[0] : m + "'"))
}

export function setup(p: PLL): string {
  return inverse(p).join(' ')
}

// The engine uses fixed centers. Here even centers move (M, x, y), so
// build quarter-turn permutations of all 54 stickers in solver coordinates.
function quarter(move: string) {
  const axis = move === 'M' ? 'L' : move === 'x' ? 'R' : move === 'y' ? 'U' : move
  const whole = move === 'x' || move === 'y'
  const indices = Array.from({ length: 54 }, (_, i) => i)
  const grid = (f: string) => indices.slice(startOf(f), startOf(f) + 9)
  const perm = indices.slice()
  if (move !== 'M') perm.splice(startOf(axis), 9, ...rotate(grid(axis), 1))
  if (whole) {
    const opposite = axis === 'R' ? 'L' : 'D'
    perm.splice(startOf(opposite), 9, ...rotate(grid(opposite), 3))
  }
  // Orient the four neighboring grids so the turning face is above each
  // one. Move their top rows clockwise, middle rows for M, all rows for x/y.
  const strips = [...ring[axis]].map((f) => {
    const aligned = rotate(grid(f), (4 - ring[f].indexOf(axis)) % 4)
    return whole ? aligned : move === 'M' ? aligned.slice(3, 6) : aligned.slice(0, 3)
  })
  strips.forEach((row, i) => {
    const next = strips[(i + 1) % 4]
    row.forEach((from, j) => (perm[next[j]] = from))
  })
  return perm
}

const turns = Object.fromEntries([...(faces + 'Mxy')].map((m) => [m, quarter(m)]))

function turn(state: string, move: string) {
  return turns[move].map((i) => state[i]).join('')
}

export function frames(p: PLL): string[] {
  const states = [solved]
  let state = solved
  for (const move of inverse(p)) {
    // Walk backward from solved, so each diagram and its setup agree.
    const count = move.endsWith('2') ? 2 : move.endsWith("'") ? 3 : 1
    for (let n = 0; n < count; n++) state = turn(state, move[0])
    states.push(state)
  }
  return states.reverse()
}

export function vary(state: string, n: number): string {
  const sides = 'FRBL'
  return state.replace(/[FRBL]/g, (c) => sides[(sides.indexOf(c) + n) % 4])
}

// A half turn around the front-to-back axis puts yellow on top and
// orange on the right, with green still in front. Repaint, don't move.
export function yellowUp(state: string): string {
  return [...state].map((c) => 'DLFURB'[faces.indexOf(c)]).join('')
}

// The solver requires fixed centers. Keep the final grip, then rotate the
// entire pictured cube back to white up, green front. V includes a y rotation.
export function pllTarget(p: PLL) {
  let state = yellowUp(frames(p)[0])
  const front = startOf('F') + 4
  const hold = state[4] + state[front]
  for (let i = 0; i < 3 && state[front] !== 'F'; i++) state = turn(state, 'y')
  for (const move of 'xxyy') state = turn(state, move)
  return { state, hold }
}

const colors = Object.fromEntries([...faces].map((face, i) => [face, hex(defaultPalette[i])]))

// Side strip positions are numbered left to right as seen facing that side.
// A lesson can keep just the named stickers in color, e.g. L0 L2 for headlights.
export function diagram(state: string, focus?: string): string {
  const painted = yellowUp(state)
  const marks = focus?.split(' ')
  const tile = (color: string, x: number, y: number, h: number, id = '') =>
    `<rect x="${x}" y="${y}" width="30" height="${h}" rx="4" fill="${colors[color]}"${marks && !marks.includes(id) ? ' opacity=".23"' : ''}/>`
  const top = [...painted.slice(0, 9)].map((c, i) => tile(c, 15 + (i % 3) * 30, 15 + Math.floor(i / 3) * 30, 30))
  const sides = [...'FLBR'].map((face, i) => {
    const row = [0, 1, 2].map((j) => tile(painted[startOf(face) + j], 15 + j * 30, 105, 13, face + j))
    return `<g transform="rotate(${90 * i} 60 60)">${row.join('')}</g>`
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" aria-hidden="true" stroke="#1b2c47" stroke-width="2.5">${sides.join('')}${top.join('')}</svg>`
}
