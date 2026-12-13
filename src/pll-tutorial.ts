import { type CubeOptions, pieceAt, pieceLocation } from './cube'
import { faces, side, solved, startOf } from './engine'
import { preview } from './patterns'
import { cases, diagram, frames, sequence, yellowUp, type PLL } from './pll'
import { back, btn, colorName, dot, type Icon, icon, next, t, tool } from './ui'

export const twoLook = ['T', 'Y', 'Ua', 'Ub', 'H', 'Z']
const example = (id: string) => frames(cases.find((p) => p.id === id)!)[0]
const opposites = () => `<div class="pll-opposites">
  <span>${dot('R')}${t('Red', 'Rot')} ↔ ${dot('L')}Orange</span>
  <span>${dot('B')}${t('Blue', 'Blau')} ↔ ${dot('F')}${t('Green', 'Grün')}</span></div>`

// Keep the quiz angle and paint. CSS rotates clockwise, so the strip
// currently at the bottom was on the right before a quarter turn.
export function clue(p: PLL, state: string, angle: number) {
  if (p.id === 'H' || p.id === 'Z') {
    const front = 'FRBL'[angle / 90]
    const row = side(yellowUp(state), front).slice(0, 3)
    const strip = [...row].map((c) => `<span>${dot(c)}${colorName(c)}</span>`).join('')
    const why =
      p.id === 'H'
        ? t(
            'Read the bottom strip. Its middle is the opposite color to both ends. Check the other three strips: same rule!',
            'Lies die untere Reihe. Die Mitte hat die Gegenfarbe der beiden Enden. Auf den anderen drei Seiten ist es genauso!',
          )
        : t(
            'Read the bottom strip. Its ends match but the middle is a neighbor, not the opposite color. Find the side where these colors trade places.',
            'Unten sind die Enden gleich. Die Mitte hat eine Nachbarfarbe, nicht die Gegenfarbe. Auf welcher Seite tauschen die Farben die Plätze?',
          )
    return {
      focus: 'F0 F1 F2 L0 L1 L2 B0 B1 B2 R0 R1 R2',
      text: `<div class="pll-strip">${strip}</div><p>${why}</p>${opposites()}`,
    }
  }
  if (p.family === 0)
    return {
      focus: p.id === 'Ua' ? 'F0 F1 F2 L0 L1 L2' : 'F0 F1 F2 R0 R1 R2',
      text: `<p>${t('All four strips have matching ends. Imagine the solid strip at the bottom. Now find the one with an opposite color in the middle: left means Ua, right means Ub.', 'Alle vier Reihen haben gleiche Enden. Stell dir die einfarbige Reihe unten vor. Wo sitzt die Gegenfarbe in der Mitte? Links heißt Ua, rechts Ub.')}</p>${opposites()}`,
    }
  // Mark the pairs directly from the stickers, not from the case name.
  const marks: string[] = []
  let headlights = false
  for (const face of 'FRBL') {
    const [a, b, c] = side(state, face)
    if (a === c) headlights = true
    if (a === b || a === c) marks.push(face + 0)
    if (a === b || b === c) marks.push(face + 1)
    if (b === c || a === c) marks.push(face + 2)
  }
  const text = !marks.length
    ? t(
        'Check each strip. All three stickers are different, every time. Only E has no matching pair anywhere.',
        'Schau jede Reihe an. Immer sind alle drei Farben verschieden. Nur bei E gibt es nirgends ein Paar.',
      )
    : headlights
      ? t(
          'Find the one strip with matching ends (headlights). Now look for bars: two stickers of the same color side by side. Their position tells you the case.',
          'Suche die eine Reihe mit gleichen Enden (Scheinwerfer). Wo sind die Balken, also zwei gleiche Farben nebeneinander? Ihre Lage verrät den Fall.',
        )
      : t(
          'No strip has matching ends. Look at the bars: two stickers of the same color side by side. Do the bars meet around a corner to make a block?',
          'Keine Reihe hat gleiche Enden. Suche die Balken: zwei gleiche Farben nebeneinander. Treffen sie sich an einer Ecke und bilden einen Block?',
        )
  return { focus: marks.join(' ') || undefined, text: `<p>${text}</p>` }
}

// ---- the tutorial ---------------------------------------------------------
// A newcomer has solved the cube layer by layer and has never seen an
// algorithm sheet. Borrow the form of the lessons: one picture, one
// sentence, one button. Six chapters go from “why” to “what to practice”.
export const learnOrder = ['Ub', 'Ua', 'H', 'Z', 'T', 'Y']
export const chapterNames = () => [
  t('The idea', 'Die Idee'),
  t('The last step', 'Der letzte Schritt'),
  t('Reading moves', 'Züge lesen'),
  t('First algorithm', 'Erster Algorithmus'),
  t('Two looks', 'Zwei Blicke'),
  t('Practice', 'Üben'),
]

type CubeView = {
  states: string[] // painted as shown, one more than moves
  moves?: string[]
  play?: [from: number, to: number] // animate these moves once
  rate?: number
  loop?: string // a single move, repeated with its arrow
  marks?: string[]
}
type Ask = {
  pictures?: string[] // tap one of these cases; otherwise the options are words
  focus?: string
  named?: boolean
  options?: string[]
  answer: string
  right: string
  wrong: (pick: string) => string
}
type Step = {
  title: string
  text: string
  cube?: CubeView
  figure?: string
  list?: string // what to do, in order; the sentence follows it
  below?: string // belongs to the sentence: move chunks, a color key
  ask?: Ask
  find?: boolean
  drill?: boolean
  links?: string
  forward?: string
}

const prime = (moves: string) => moves.replaceAll("'", '′')
const color = (c: string) => `<span class="swatch">${dot(c)}${colorName(c)}</span>`
const center = (state: string, face: string) => state[startOf(face) + 4]
const topRow = (state: string, face: string) => [...side(state, face).slice(0, 3)].map(color).join(', ')
const stage = `<div class="stage"><div id="model"></div></div>`
const named = (id: string) => `<figure>${diagram(example(id))}<figcaption>${id}</figcaption></figure>`
const steps = (items: string[], icons?: Icon[]) =>
  `<ol class="teach-steps">${items.map((s, i) => `<li><b>${icons ? icon(icons[i], 16) : i + 1}</b><span>${s}</span></li>`).join('')}</ol>`
const chunks = (p: PLL) =>
  `<div class="pll-chunks">${p.groups.map((group) => `<code>${prime(group)}</code>`).join('')}</div>`

// Last-layer edges whose side color differs from the side below them.
function strayEdges(state: string) {
  return ['UF', 'UR', 'UB', 'UL']
    .map((at) => [at, pieceAt(state, at)])
    .filter(([at, piece]) => piece[1] !== center(state, at[1]))
    .map(([, piece]) => piece)
}

// What a fast solve has finished after each of its steps, yellow on top.
// The cross is underneath: only its side stickers show from above.
function built(level: 'cross' | 'layers' | 'yellowCross' | 'top' | 'all') {
  const painted = yellowUp(solved)
  if (level === 'all') return painted
  return [...painted]
    .map((c, i) => {
      const face = faces[Math.floor(i / 9)]
      const at = i % 9
      if (at === 4) return c
      if (face === 'D') return level !== 'cross' || at % 2 ? c : '?'
      if (face === 'U') return level === 'top' || (level === 'yellowCross' && at % 2) ? c : '?'
      return level === 'cross' ? (at === 7 ? c : '?') : at > 2 ? c : '?'
    })
    .join('')
}
// Numbered pictures show the result of each step. Otherwise name the way
// from one picture to the next on its arrow.
function strip(
  items: [level: Parameters<typeof built>[0], caption: string, by?: string][],
  now: number[] = [],
) {
  const numbered = items.every(([, , by]) => by === undefined)
  return `<div class="pll-stages">${items
    .map(
      ([level, caption, by], i) =>
        `${i ? `<span>${by ?? ''}${icon('ArrowRight', 18)}</span>` : ''}<figure class="${now.includes(i) ? 'now' : ''}">${preview(built(level))}<figcaption>${numbered ? `<b>${i + 1}</b> ` : ''}${caption}</figcaption></figure>`,
    )
    .join('')}</div>`
}
const method = (...now: number[]) =>
  strip(
    [
      ['cross', t('Cross', 'Kreuz')],
      ['layers', t('Two layers', 'Zwei Ebenen')],
      ['top', t('Yellow top', 'Gelbe Fläche')],
      ['all', t('Solved', 'Gelöst')],
    ],
    now,
  )
const six = (ids: string[], numbered = false, focus?: string) =>
  `<div class="pll-six" data-count="${ids.length}">${ids.map((id, i) => `<figure>${diagram(example(id), focus)}<figcaption>${numbered ? `<b>${i + 1}</b> ` : ''}${id}</figcaption></figure>`).join('')}</div>`

function script(): (() => Step)[][] {
  const ub = cases.find((p) => p.id === 'Ub')!
  const states = frames(ub).map(yellowUp)
  const moves = sequence(ub)
  const [start] = states
  const marks = strayEdges(start)
  const plain = yellowUp(solved)
  const letter = (move: string, text: string): (() => Step) => {
    return () => ({ title: `<code>${prime(move)}</code>`, text, cube: { states: [plain], loop: move } })
  }
  const ends = 'F0 F2 L0 L2 B0 B2 R0 R2'
  const again = btn('tutorial-replay', t('Watch again', 'Nochmal ansehen'), 'RotateCcw', 'link')
  return [
    [
      () => ({
        title: t('Solving without stopping', 'Lösen ohne Pause'),
        text: t(
          'Watch this cube get solved in one go: eleven moves, no stopping to think. That’s what speedcubing is about.',
          'Schau zu, wie dieser Würfel in einem Rutsch gelöst wird: elf Züge, ohne anzuhalten und nachzudenken. Darum geht es beim Speedcubing.',
        ),
        cube: { states, moves, play: [0, moves.length], rate: 270 },
        links: again,
      }),
      () => ({
        title: t('Same layers, fewer stops', 'Dieselben Ebenen, weniger Pausen'),
        text: t(
          'You solve the cube in many small steps, and after each one you stop and look. Speedcubers build the same layers in just four big steps. Their method is called <b>CFOP</b>.',
          'Du löst den Würfel in vielen kleinen Schritten und schaust nach jedem neu hin. Speedcuber bauen dieselben Ebenen in nur vier großen Schritten. Ihre Methode heißt <b>CFOP</b>.',
        ),
        figure: method(),
      }),
      () => ({
        title: t('We start with the last step', 'Wir beginnen mit dem letzten Schritt'),
        text: t(
          'Step 4 is called <b>PLL</b>. It’s the best place to start: you need it in every solve, and six move sequences are enough to begin.',
          'Schritt 4 heißt <b>PLL</b>. Mit ihm fängt man am besten an: Du brauchst ihn bei jedem Würfel, und für den Anfang reichen sechs Zugfolgen.',
        ),
        figure: method(3),
      }),
      () => ({
        title: t('The first two layers stay as they are', 'Die ersten zwei Ebenen bleiben, wie sie sind'),
        text: t(
          'Build the cross, the corners and the middle row exactly as in the lessons. Speedcubers are quicker there too, but through practice, not through new move sequences. One thing at a time!',
          'Kreuz, Ecken und mittlere Reihe baust du genau wie in den Lektionen. Auch da sind Speedcuber schneller, aber durch Übung und nicht durch neue Zugfolgen. Eins nach dem anderen!',
        ),
        figure: method(0, 1),
      }),
    ],
    [
      () => ({
        title: t('Almost solved', 'Fast gelöst'),
        text: t(
          'This is where PLL begins. The top is all yellow and the two layers below are finished. Only the top row is still mixed up. Drag the cube to look around!',
          'Hier beginnt PLL. Oben ist alles gelb, und die zwei Ebenen darunter sind fertig. Nur die oberste Reihe ist noch durcheinander. Zieh am Würfel und schau ihn dir von allen Seiten an!',
        ),
        cube: { states: [start] },
      }),
      () => ({
        title: t('Which pieces are wrong?', 'Welche Steine sitzen falsch?'),
        text: t(
          'A piece in the top row is home when its side color matches the side below it. Tap one that isn’t home yet.',
          'Ein Stein der obersten Reihe sitzt richtig, wenn seine Seitenfarbe zur Seite darunter passt. Tippe auf einen, der noch falsch sitzt.',
        ),
        cube: { states: [start] },
        find: true,
      }),
      () => ({
        title: t('They only trade places', 'Sie tauschen nur die Plätze'),
        text: t(
          'Nothing needs flipping: yellow already faces up everywhere. The three edges just have to move around in a circle. That’s what PLL stands for: <b>p</b>ermute the <b>l</b>ast <b>l</b>ayer. Permute means rearrange.',
          'Nichts muss mehr gekippt werden: Gelb zeigt überall nach oben. Die drei Kanten müssen nur im Kreis weiterwandern. Dafür steht PLL: <i>Permute the Last Layer</i>, also die Steine der letzten Ebene umsortieren.',
        ),
        cube: { states: [start], marks },
      }),
      () => ({
        title: t('The picture from above', 'Das Bild von oben'),
        text: t(
          'Cubers draw this as a flat picture. You look down on the yellow top. The thin strips are the top rows of the four sides, folded up. The bottom strip is the front.',
          'Cuber zeichnen das als flaches Bild. Du schaust von oben auf die gelbe Fläche. Die schmalen Streifen sind die obersten Reihen der vier Seiten, nach oben geklappt. Der untere Streifen ist vorne.',
        ),
        figure: `<div class="pll-above">${preview(start)}${icon('ArrowRight', 30)}${diagram(frames(ub)[0])}</div>`,
      }),
      () => ({
        title: t('Which picture shows this cube?', 'Welches Bild zeigt diesen Würfel?'),
        text: t(
          'Compare the right side of the cube with the right strip of each picture.',
          'Vergleiche die rechte Seite des Würfels mit dem rechten Streifen der Bilder.',
        ),
        cube: { states: [start] },
        ask: {
          pictures: ['Ua', 'Ub'],
          answer: 'Ub',
          right: t(
            `Exactly! The right strip is the top row of the right side: ${topRow(start, 'R')}.`,
            `Genau! Der rechte Streifen ist die oberste Reihe der rechten Seite: ${topRow(start, 'R')}.`,
          ),
          wrong: () =>
            t(
              `Not quite. The cube’s right side reads ${topRow(start, 'R')} on top. Which right strip shows that?`,
              `Nicht ganz. Rechts am Würfel steht oben ${topRow(start, 'R')}. Welcher rechte Streifen zeigt das?`,
            ),
        },
      }),
      () => ({
        title: t('Every mix-up has a name', 'Jedes Durcheinander hat einen Namen'),
        text: t(
          'The top row can be mixed up in 21 ways. Each one is a <b>case</b> with a letter for a name. This one is <b>Ub</b>. Every case has a fixed sequence of moves that solves it: its <b>algorithm</b>.',
          'Die oberste Reihe kann auf 21 Arten durcheinander sein. Jede Art ist ein <b>Fall</b> mit einem Buchstaben als Namen. Dieser hier heißt <b>Ub</b>. Zu jedem Fall gehört eine feste Zugfolge, die ihn löst: sein <b>Algorithmus</b>.',
        ),
        figure: named('Ub'),
      }),
    ],
    [
      () => ({
        title: t('Moves are written in letters', 'Züge schreibt man mit Buchstaben'),
        text: t(
          'An algorithm looks like this: <code>R′ U R′ U′</code>. Each letter is a side of the cube: <b>R</b> right, <b>L</b> left, <b>U</b> up, <b>D</b> down, <b>F</b> front, <b>B</b> back.',
          'Ein Algorithmus sieht so aus: <code>R′ U R′ U′</code>. Jeder Buchstabe steht für eine Seite, nach dem englischen Wort: <b>R</b> rechts (right), <b>L</b> links (left), <b>U</b> oben (up), <b>D</b> unten (down), <b>F</b> vorne (front), <b>B</b> hinten (back).',
        ),
        cube: { states: [plain] },
        links: btn('tutorial-skip', t('I can read moves', 'Ich kann Züge lesen'), 'ListOrdered', 'link'),
      }),
      letter(
        'R',
        t(
          'A letter on its own means a quarter turn clockwise, as if you were looking straight at that side. For <b>R</b>, the right side turns away from you.',
          'Ein Buchstabe allein heißt: eine Vierteldrehung im Uhrzeigersinn, so als würdest du direkt auf diese Seite schauen. Bei <b>R</b> dreht sich die rechte Seite von dir weg.',
        ),
      ),
      letter(
        "R'",
        t(
          'The little stroke means the other way round. Say “R prime”. The right side turns toward you.',
          'Der kleine Strich heißt: andersherum. Man sagt „R Strich“. Die rechte Seite dreht sich zu dir her.',
        ),
      ),
      letter(
        'R2',
        t(
          'A 2 means twice: a half turn. The direction doesn’t matter.',
          'Eine 2 heißt zweimal: eine halbe Drehung. Die Richtung ist dabei egal.',
        ),
      ),
      letter(
        'U',
        t(
          '<b>U</b> is the top layer. Clockwise as seen from above: the front row moves to the left.',
          '<b>U</b> ist die obere Ebene. Im Uhrzeigersinn von oben gesehen: Die vordere Reihe wandert nach links.',
        ),
      ),
      () => ({
        title: t('Which move is this?', 'Welcher Zug ist das?'),
        text: t(
          'Watch the cube, then pick the matching move.',
          'Schau dem Würfel zu und wähl den passenden Zug.',
        ),
        cube: { states: [plain], loop: "U'" },
        ask: {
          options: ['U', 'U′', 'R′'],
          answer: 'U′',
          right: t(
            'Yes, <b>U′</b>: the top layer, the other way round.',
            'Genau, <b>U′</b>: die obere Ebene, andersherum.',
          ),
          wrong: (pick) =>
            pick === 'U'
              ? t(
                  'With U the front row moves to the left. Here it moves to the right.',
                  'Bei U wandert die vordere Reihe nach links. Hier wandert sie nach rechts.',
                )
              : t(
                  'R′ turns the right side. Here the top layer is turning.',
                  'R′ dreht die rechte Seite. Hier dreht sich die obere Ebene.',
                ),
        },
      }),
      letter(
        'F',
        t(
          '<b>F</b> is the front, the side facing you. Clockwise: its top row moves to the right.',
          '<b>F</b> ist die Vorderseite, die zu dir zeigt. Im Uhrzeigersinn: Ihre obere Reihe wandert nach rechts.',
        ),
      ),
      letter(
        'M',
        t(
          'One special letter: <b>M</b> is the middle slice between left and right. With <b>M</b> its front moves down, with <b>M′</b> up. That’s all you need for your first six algorithms.',
          'Ein besonderer Buchstabe: <b>M</b> ist die mittlere Scheibe zwischen links und rechts. Bei <b>M</b> wandert sie vorne nach unten, bei <b>M′</b> nach oben. Mehr brauchst du für deine ersten sechs Algorithmen nicht.',
        ),
      ),
    ],
    [
      () => ({
        title: t('Your first algorithm: Ub', 'Dein erster Algorithmus: Ub'),
        text: t(
          'Back to our case. Hold the finished side in front. The three outlined edges have to go round in a circle. You may have met this one in the lessons as the Ub perm.',
          'Zurück zu unserem Fall. Halte die fertige Seite nach vorne. Die drei markierten Kanten müssen im Kreis weiterwandern. Vielleicht kennst du ihn aus den Lektionen als Ub-Perm (LRRL).',
        ),
        cube: { states: [start], marks },
      }),
      () => ({
        title: t('Eleven moves in small chunks', 'Elf Züge in kleinen Happen'),
        text: t(
          'Eleven moves look like a lot. Nobody learns them letter by letter. Cut them into small chunks that your fingers can remember.',
          'Elf Züge sehen nach viel aus. Niemand lernt sie Buchstabe für Buchstabe. Teile sie in kleine Happen, die sich deine Finger merken können.',
        ),
        below: chunks(ub),
        cube: { states: [start], marks },
      }),
      () => ({
        title: t('Four pairs', 'Vier Paare'),
        text: t(
          'Every pair starts with R′. Then the top turns: <b>left, right, right, left</b>.',
          'Jedes Paar beginnt mit R′. Dann dreht sich oben: <b>links, rechts, rechts, links</b>.',
        ),
        below: chunks(ub),
        cube: { states, moves, marks, play: [0, 8], rate: 850 },
        links: again,
      }),
      () => ({
        title: t('The ending', 'Der Schluss'),
        text: t(
          'Then <code>R U R2</code>, and the cube is solved!',
          'Dann noch <code>R U R2</code>, und der Würfel ist gelöst!',
        ),
        below: chunks(ub),
        cube: { states, moves, marks, play: [8, moves.length], rate: 850 },
        links: again,
      }),
      () => ({
        title: t('Now on your own cube', 'Jetzt mit deinem Würfel'),
        text: t(
          'Watching isn’t enough: your fingers have to learn it. Take a solved cube and hold it like this: yellow on top.',
          'Zuschauen reicht nicht: Deine Finger müssen es lernen. Nimm einen gelösten Würfel und halte ihn so: Gelb nach oben.',
        ),
        cube: { states: [plain] },
      }),
      () => ({
        title: t('Three times in a row', 'Dreimal hintereinander'),
        text: t(
          'Play the algorithm slowly, three times. After the third time the cube must be solved again.',
          'Spiel den Algorithmus langsam, dreimal. Nach dem dritten Mal muss der Würfel wieder gelöst sein.',
        ),
        below: chunks(ub),
        cube: { states: [plain] },
        drill: true,
      }),
    ],
    [
      () => ({
        title: t('Six cases are enough', 'Sechs Fälle reichen'),
        text: t(
          'You don’t need all 21 yet. These six finish every cube in two looks: first you fix the corners, then the edges. Cubers call that <b>2-look PLL</b>.',
          'Du brauchst noch nicht alle 21. Mit diesen sechs löst du jeden Würfel in zwei Blicken: erst die Ecken, dann die Kanten. Das nennt man <b>2-Look-PLL</b>.',
        ),
        figure: six(twoLook),
      }),
      () => ({
        title: t('Look 1: the corners', 'Blick 1: die Ecken'),
        text: t(
          'Look only at the two ends of each strip. They belong to the corners. When both ends of a strip have the same color, they’re called <b>headlights</b>.',
          'Schau nur auf die beiden Enden jedes Streifens. Sie gehören zu den Ecken. Haben beide Enden eines Streifens dieselbe Farbe, heißen sie <b>Scheinwerfer</b>.',
        ),
        figure: diagram(example('T'), 'L0 L2'),
      }),
      () => ({
        title: t('Where are no headlights?', 'Wo gibt es keine Scheinwerfer?'),
        text: t(
          'The middles are faded: only the ends count now. Tap the picture without headlights on any side.',
          'Die Mitten sind blass: Jetzt zählen nur die Enden. Tippe auf das Bild, das auf keiner Seite Scheinwerfer hat.',
        ),
        ask: {
          pictures: ['T', 'Y'],
          focus: ends,
          named: true,
          answer: 'Y',
          right: t(
            'Right, that’s case <b>Y</b>. The other picture has headlights on the left: that’s <b>T</b>.',
            'Richtig, das ist der Fall <b>Y</b>. Das andere Bild hat links Scheinwerfer: Das ist <b>T</b>.',
          ),
          wrong: () =>
            t(
              'Look at its left strip: both ends have the same color. Those are headlights.',
              'Schau auf den linken Streifen: Beide Enden haben dieselbe Farbe. Das sind Scheinwerfer.',
            ),
        },
      }),
      () => ({
        title: t('Corners: T, Y or nothing', 'Ecken: T, Y oder nichts'),
        text: t('After that, every side has headlights.', 'Danach hat jede Seite Scheinwerfer.'),
        figure: six(['T', 'Y'], false, ends),
        list: steps([
          t(
            'Headlights on <b>one</b> side: hold them on the left and play <b>T</b>.',
            'Scheinwerfer auf <b>einer</b> Seite: Halte sie links und spiel <b>T</b>.',
          ),
          t('<b>No</b> headlights: play <b>Y</b>.', '<b>Keine</b> Scheinwerfer: Spiel <b>Y</b>.'),
          t(
            'Headlights on <b>all four</b> sides: the corners are fine.',
            'Scheinwerfer auf <b>allen vier</b> Seiten: Die Ecken passen schon.',
          ),
        ]),
      }),
      () => ({
        title: t('Look 2: the edges', 'Blick 2: die Kanten'),
        text: t(
          'Now look at the middle of each strip. Is one whole side a single color? Then three edges are left. Hold the finished side in front.',
          'Schau jetzt auf die Mitte jedes Streifens. Ist eine ganze Seite einfarbig? Dann fehlen noch drei Kanten. Halte die fertige Seite nach vorne.',
        ),
        figure: diagram(example('Ub'), 'F0 F1 F2 L1 B1 R1'),
      }),
      () => ({
        title: t('Ua or Ub?', 'Ua oder Ub?'),
        text: t(
          'One strip has a middle in the opposite color of its ends. Is it on the left, the case is <b>Ua</b>. On the right it’s <b>Ub</b>. Tap Ua.',
          'Bei einem Streifen hat die Mitte die Gegenfarbe der Enden. Liegt er links, heißt der Fall <b>Ua</b>, rechts <b>Ub</b>. Tippe auf Ua.',
        ),
        below: opposites(),
        ask: {
          pictures: ['Ub', 'Ua'],
          named: true,
          answer: 'Ua',
          right: t(
            'Yes, that’s <b>Ua</b>: the opposite colors meet on the left.',
            'Ja, das ist <b>Ua</b>: Die Gegenfarben treffen sich links.',
          ),
          wrong: () =>
            t(
              'Here the opposite colors meet on the right. That makes it Ub.',
              'Hier treffen sich die Gegenfarben rechts. Das ist also Ub.',
            ),
        },
      }),
      () => ({
        title: t('No finished side: H or Z', 'Keine fertige Seite: H oder Z'),
        text: t(
          'Then all four edges are wrong. In <b>H</b> every middle is the opposite color of its ends. In <b>Z</b> it’s a neighbor color. Tap H.',
          'Dann sitzen alle vier Kanten falsch. Bei <b>H</b> hat jede Mitte die Gegenfarbe ihrer Enden. Bei <b>Z</b> ist es eine Nachbarfarbe. Tippe auf H.',
        ),
        below: opposites(),
        ask: {
          pictures: ['Z', 'H'],
          named: true,
          answer: 'H',
          right: t(
            'Yes, that’s <b>H</b>: opposite colors on every side.',
            'Genau, das ist <b>H</b>: auf jeder Seite Gegenfarben.',
          ),
          wrong: () =>
            t(
              'That’s Z. Its middles show neighbor colors, not opposites.',
              'Das ist Z. Seine Mitten zeigen Nachbarfarben, keine Gegenfarben.',
            ),
        },
      }),
      () => {
        const turned = frames({ ...ub, groups: ["U'"], auf: '' }).map(yellowUp)
        return {
          title: t('Last: line up the top', 'Zum Schluss: oben ausrichten'),
          text: t(
            'Sometimes every piece fits, but the whole top layer is turned. One last turn of the top finishes the cube. Cubers call this turn <b>AUF</b>.',
            'Manchmal passt jeder Stein, aber die ganze obere Ebene ist verdreht. Eine letzte Drehung oben, und der Würfel ist fertig. Diese Drehung heißt <b>AUF</b>.',
          ),
          cube: { states: turned, moves: ["U'"], play: [0, 1], rate: 1100 },
          links: again,
        }
      },
      () => ({
        title: t('Two looks, then done', 'Zwei Blicke, dann fertig'),
        text: '',
        figure: six(twoLook),
        list: steps([
          t('<b>Corners:</b> T, Y or nothing.', '<b>Ecken:</b> T, Y oder nichts.'),
          t('<b>Edges:</b> Ua, Ub, H, Z or nothing.', '<b>Kanten:</b> Ua, Ub, H, Z oder nichts.'),
          t('<b>Line up</b> the top.', 'Oben <b>ausrichten</b>.'),
        ]),
      }),
    ],
    [
      () => ({
        title: t('One at a time', 'Immer nur einer'),
        text: t(
          'Learn one algorithm at a time, in this order. The first four are short. T and Y are longer, but they share many moves.',
          'Lern immer nur einen Algorithmus, in dieser Reihenfolge. Die ersten vier sind kurz. T und Y sind länger, haben aber viele Züge gemeinsam.',
        ),
        figure: six(learnOrder, true),
      }),
      () => ({
        title: t('How to learn one', 'So lernst du einen'),
        text: t(
          '“Set up my cube” turns a solved cube into the case you’re learning.',
          '„Würfel vorbereiten“ macht aus einem gelösten Würfel genau den Fall, den du lernst.',
        ),
        list: steps([
          t('Watch it in chunks.', 'Schau ihn dir in Happen an.'),
          t(
            'Set up your cube and play it slowly, reading along.',
            'Bau den Fall auf und spiel ihn langsam mit Ablesen.',
          ),
          t('Play it without reading.', 'Spiel ihn, ohne abzulesen.'),
          t(
            'Try again tomorrow. Speed comes by itself.',
            'Versuch es morgen wieder. Schnell wirst du von allein.',
          ),
        ]),
      }),
      () => ({
        title: t('Three ways to train', 'Drei Arten zu üben'),
        text: t(
          'Tick the cases you’re learning. Then pick a game at the bottom of the list.',
          'Hake die Fälle an, die du gerade lernst. Dann wähl unten in der Liste ein Spiel.',
        ),
        list: steps(
          [
            t(
              '<b>Recognize:</b> which case does the picture show?',
              '<b>Erkennen:</b> Welchen Fall zeigt das Bild?',
            ),
            t('<b>Recall:</b> do you still know the moves?', '<b>Abrufen:</b> Kennst du die Züge noch?'),
            t(
              '<b>Time it:</b> play it on your cube against the clock.',
              '<b>Stoppen:</b> Spiel ihn auf deinem Würfel gegen die Uhr.',
            ),
          ],
          ['ScanLine', 'Lightbulb', 'Timer'],
        ),
      }),
      () => ({
        title: t('And in a whole solve?', 'Und beim ganzen Würfel?'),
        text: '',
        figure: strip([
          ['layers', t('Two layers', 'Zwei Ebenen')],
          ['top', t('Yellow top', 'Gelbe Fläche'), 'Sune'],
          ['all', t('Solved', 'Gelöst'), t('2 looks', '2 Blicke')],
        ]),
        list: steps([
          t(
            'Build the <b>first two layers</b> as in the lessons.',
            'Bau die <b>ersten zwei Ebenen</b> wie in den Lektionen.',
          ),
          t(
            'Make the yellow cross. Then use <b>Sune</b> (the fish) until the whole top is yellow.',
            'Mach das gelbe Kreuz. Nimm dann <b>Sune</b> (den Fisch), bis oben alles gelb ist.',
          ),
          t(
            'PLL needs that yellow top. Now finish with your <b>two looks</b>.',
            'PLL braucht die gelbe Fläche. Jetzt lösen deine <b>zwei Blicke</b> den Rest.',
          ),
        ]),
      }),
      () => ({
        title: t('You’re ready!', 'Du bist startklar!'),
        text: t(
          'Start with Ub: you already know how it goes. Mark it as learned once it works without reading.',
          'Fang mit Ub an: Du weißt ja schon, wie er geht. Markiere ihn als gelernt, sobald er ohne Ablesen klappt.',
        ),
        figure: six(learnOrder, true),
        links: btn(
          'tutorial-practice',
          t('Quiz me on the six pictures', 'Die sechs Bilder abfragen'),
          'ScanLine',
          'link',
        ),
        forward: next('speed/Ub', t('Start with Ub', 'Mit Ub anfangen')),
      }),
    ],
  ]
}

// Remember where a learner stopped, and which chapters they have read to
// the end. Opening a later chapter from the list doesn't finish the others.
function saved() {
  const [step, read = ''] = (localStorage.pllTutorial ?? '').split(' ')
  return { step: Number(step) || 0, read: chapterNames().map((_, i) => read[i] === '1') }
}
export function tutorialProgress() {
  const { step, read } = saved()
  let end = 0
  const chapter = script().findIndex((steps) => (end += steps.length) > step)
  return {
    started: localStorage.pllTutorial !== undefined,
    done: read.every(Boolean),
    chapter: Math.max(0, chapter),
    finished: read,
  }
}

export class Tutorial {
  private step = 0
  private read: boolean[]
  private pick = ''
  private missed: string[] = []
  private note = ''
  private found = false
  private watched = false
  private drilled = ''
  private timer?: number

  constructor(
    private redraw: () => void,
    chapter?: number,
  ) {
    const { step, read } = saved()
    const starts = this.starts
    this.read = read
    // A finished tutorial starts over. An unfinished one continues.
    this.go(chapter !== undefined ? (starts[chapter] ?? 0) : step < starts.at(-1)! - 1 ? step : 0)
  }

  private get starts() {
    let n = 0
    return [0, ...script().map((chapter) => (n += chapter.length))]
  }

  private get chapter() {
    return this.starts.filter((start) => start <= this.step).length - 1
  }

  private get current() {
    return script().flat()[this.step]()
  }

  snapshot() {
    return Object.assign(Object.create(Tutorial.prototype) as Tutorial, this, {
      timer: undefined,
      read: [...this.read],
    })
  }

  dispose() {
    clearTimeout(this.timer)
  }

  private go(step: number, skipped = false) {
    const starts = this.starts
    if (skipped) this.read[this.chapter] = true
    this.step = Math.max(0, Math.min(step, starts.at(-1)! - 1))
    if (this.step === starts[this.chapter + 1] - 1) this.read[this.chapter] = true
    this.pick = this.note = this.drilled = ''
    this.missed = []
    this.found = this.watched = false
    localStorage.pllTutorial = `${this.step} ${this.read.map(Number).join('')}`
  }

  action(action: string) {
    const { ask } = this.current
    if (action === 'tutorial-next') this.go(this.step + 1)
    else if (action === 'tutorial-prev') this.go(this.step - 1)
    else if (action === 'tutorial-skip') this.go(this.starts[this.chapter + 1], true)
    else if (action === 'tutorial-replay') this.watched = false
    else if (action === 'tutorial-reveal') {
      this.found = true
      this.note = t(
        'These three edges aren’t home yet. Each one shows a different color than the side below it.',
        'Diese drei Kanten sitzen noch falsch. Jede zeigt eine andere Farbe als die Seite unter ihr.',
      )
    } else if (action.startsWith('tutorial-drill-')) this.drilled = action.slice('tutorial-drill-'.length)
    else if (action.startsWith('tutorial-pick-') && ask && this.pick !== ask.answer) {
      this.pick = action.slice('tutorial-pick-'.length)
      if (this.pick !== ask.answer) this.missed = [...this.missed, this.pick]
    }
  }

  // A tap names what the learner touched, the way the lessons do.
  private tap(state: string, piece: string) {
    if (this.found) return
    const top = center(state, 'U')
    const at = pieceLocation(state, piece)
    const where = [...piece].findIndex((c) => c !== top)
    const shown = piece[where]
    const below = center(state, at[where])
    if (piece.length === 1)
      this.note = t(
        'That’s a center. Centers never move: they show which color belongs on each side.',
        'Das ist eine Mitte. Mitten bewegen sich nie: Sie zeigen, welche Farbe auf ihre Seite gehört.',
      )
    else if (!piece.includes(top))
      this.note = t(
        'That piece is finished. Only the top row, the pieces with yellow, is still mixed up.',
        'Dieser Stein ist fertig. Nur die oberste Reihe, die Steine mit Gelb, ist noch durcheinander.',
      )
    else if (piece.length === 3)
      this.note = t(
        'That corner is home: both of its side colors match the sides below. Try an edge.',
        'Diese Ecke sitzt richtig: Ihre beiden Seitenfarben passen zu den Seiten darunter. Probier eine Kante.',
      )
    else if (shown === below)
      this.note = t(
        `That edge is home: ${color(shown)} sits above ${color(below)}.`,
        `Diese Kante sitzt richtig: ${color(shown)} liegt über ${color(below)}.`,
      )
    else {
      this.found = true
      this.note = t(
        `Yes! It shows ${color(shown)} but sits above ${color(below)}. Two more edges are wrong as well. I’ve outlined all three.`,
        `Ja! Sie zeigt ${color(shown)}, sitzt aber über ${color(below)}. Zwei weitere Kanten sitzen auch falsch. Ich habe alle drei markiert.`,
      )
    }
    this.redraw()
  }

  mount(show: (state: string, options?: CubeOptions) => void) {
    const { cube, find } = this.current
    if (!cube) return
    const { states, moves = [], play, rate = 700 } = cube
    const marked = find ? (this.found ? strayEdges(states[0]) : []) : (cube.marks ?? [])
    const marks = marked.map((piece) => ({ piece }))
    if (cube.loop) {
      const { loop } = cube
      if (!loop.startsWith('M')) return show(states[0], { marks, move: loop })
      // The repeating arrow sits on an outer layer. Replay a slice without it.
      const again = () => {
        show(states[0], { marks, move: loop, duration: 1250 })
        this.timer = window.setTimeout(again, 3000)
      }
      return again()
    }
    if (find) return show(states[0], { marks, onTap: (piece) => this.tap(states[0], piece) })
    if (!play || this.watched) return show(states[play ? play[1] : 0], { marks })
    // Highlight the chunk being played. Leave a moment to read first.
    const ends: number[] = []
    for (const code of document.querySelectorAll('.pll-chunks code'))
      ends.push((ends.at(-1) ?? 0) + code.textContent!.split(' ').length)
    let i = play[0]
    const turn = () => {
      if (i === play[1]) {
        this.watched = true
        return this.redraw()
      }
      show(states[i], { marks, move: moves[i], duration: rate * 0.85 })
      document
        .querySelectorAll('.pll-chunks code')
        .forEach((code, n) => code.classList.toggle('now', i < ends[n] && i >= (ends[n - 1] ?? 0)))
      i++
      this.timer = window.setTimeout(turn, rate)
    }
    show(states[i], { marks })
    this.timer = window.setTimeout(turn, 900)
  }

  private question(ask: Ask) {
    const solved = this.pick === ask.answer
    if (ask.pictures)
      return `<div class="pll-pair">${ask.pictures
        .map((id, i) => {
          const state =
            id === ask.answer ? (solved ? 'correct' : '') : this.missed.includes(id) && !solved ? 'wrong' : ''
          const label = ask.named && solved ? `<b>${id}</b>` : ''
          return `<button class="${state}" data-action="tutorial-pick-${id}" aria-label="${label ? id : i + 1}" aria-pressed="${this.pick === id}">${diagram(example(id), ask.focus)}${label}</button>`
        })
        .join('')}</div>`
    return `<div class="teach-choices" data-count="${ask.options!.length}">${ask
      .options!.map((option) => {
        const state = option === this.pick ? (solved ? ' correct' : ' wrong') : ''
        return `<button class="btn${state}" data-action="tutorial-pick-${option}" ${solved || this.missed.includes(option) ? 'disabled' : ''}><code>${option}</code></button>`
      })
      .join('')}</div>`
  }

  render() {
    const s = this.current
    const names = chapterNames()
    const starts = this.starts
    const chapter = this.chapter
    const length = starts[chapter + 1] - starts[chapter]
    const last = this.step === starts.at(-1)! - 1
    const { ask } = s
    const answered = !!ask && this.pick === ask.answer
    const failed = !!ask && !!this.pick && !answered
    const playing = !!s.cube?.play && !this.watched
    const say = (words: string, tone = '') =>
      words && `<p class="teach-note ${tone}" aria-live="polite">${words}</p>`
    // An answer takes the place of the prompt, so the pictures stay put.
    let text = failed ? say(ask!.wrong(this.pick), 'warn') : answered ? say(ask!.right, 'good') : say(s.text)
    let extra = ''
    let links = playing ? '' : (s.links ?? '')
    let waiting = !!ask && !answered
    if (s.find) {
      if (this.note) text = say(this.note, this.found ? 'good' : 'warn')
      links = this.found ? '' : btn('tutorial-reveal', t('Show me', 'Zeig sie mir'), 'Lightbulb', 'link')
      waiting = !this.found
    }
    if (s.drill) {
      waiting = !this.drilled
      links = this.drilled
        ? ''
        : btn('tutorial-drill-skip', t('No cube at hand', 'Kein Würfel zur Hand'), undefined, 'link')
      if (this.drilled === 'yes')
        text = say(
          t(
            'Well done! You just played a real speedcubing algorithm, three times over.',
            'Stark! Du hast gerade einen echten Speedcubing-Algorithmus gespielt, und das gleich dreimal.',
          ),
          'good',
        )
      else {
        extra = `<div class="teach-choices" data-count="2">${btn('tutorial-drill-no', t('It’s mixed up', 'Durcheinander'))}${btn('tutorial-drill-yes', t('Solved again!', 'Wieder gelöst!'), 'Check')}</div>`
        if (this.drilled === 'no') {
          text = say(
            t(
              'That happens to everyone at first. Solve it again, then go slower: one chunk, a short pause, the next. The last move, R2, is a half turn.',
              'Das passiert am Anfang allen. Lös ihn wieder und mach langsamer: ein Happen, kurze Pause, der nächste. Der letzte Zug, R2, ist eine halbe Drehung.',
            ),
            'warn',
          )
          links = btn('solver', t('Solve my cube', 'Würfel lösen'), 'Zap', 'link')
        }
      }
    }
    // Without a cube, the pictures to choose from are the picture.
    const pictures = ask && this.question(ask)
    const visual = s.cube ? stage : ask?.pictures ? pictures : (s.figure ?? '')
    const forward =
      s.forward ?? next('tutorial-next', last ? t('Done', 'Fertig') : t('Next', 'Weiter'), waiting)
    // A cube with a question below it gives up some of its room.
    const tight = !!s.cube && (!!ask?.pictures || !!s.drill)
    return `<section class="work solve teach pll-course${tight ? ' tight' : ''}">
      ${back('tutorial-exit')}
      <div class="teach-phases" aria-label="${t('Chapters', 'Kapitel')}">
        <span class="now">${chapter + 1}/${names.length} · ${names[chapter]}</span>
        <ol>${names.map((name, i) => `<li class="${i === chapter ? 'now' : i < chapter ? 'done' : ''}" title="${name}">${i === chapter ? `<i style="width:${(100 * (this.step - starts[chapter] + 1)) / length}%"></i>` : ''}</li>`).join('')}</ol>
      </div>
      <div class="split">
        <div class="teach-stage">${visual}</div>
        <div class="instructions">
          <div class="teach-copy">
            <h2>${s.title}</h2>
            ${s.list ?? ''}${text}${s.below ?? ''}${pictures !== visual ? (pictures ?? '') : ''}${extra}
          </div>
          <div class="teach-links">${links}</div>
          <div class="step-buttons teach-nav">${tool(this.step ? 'tutorial-prev' : 'tutorial-exit', t('Back', 'Zurück'), 'ArrowLeft')}${forward}</div>
        </div>
      </div>
    </section>`
  }
}
