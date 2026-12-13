import { again, chunked, color, type Course, type CubeView, type Step, steps } from './course'
import { pieceAt } from './cube'
import { solved } from './engine'
import { f2lCases, f2lFrames, leftHanded } from './f2l'
import { type Case, sequence, trace, undo } from './moves'
import { ollCases, ollFirst, ollFrames } from './oll'
import { preview } from './patterns'
import { diagram, yellowUp } from './pll'
import { built, method, strip } from './pll-tutorial'
import { looks } from './teach'
import { btn, icon, next, t } from './ui'

// The other three steps of CFOP, each opened the way PLL is: a few short
// chapters that bridge from what the lessons taught. Every cube shown is
// an algorithm walked backward, so the pictures can't disagree with the moves.
type Words = [string, string]
const figure = (svg: string, caption = '') => `<figure>${svg}<figcaption>${caption}</figcaption></figure>`
const gallery = (items: [svg: string, caption: string][]) =>
  `<div class="pll-six" data-count="${items.length}">${items.map(([svg, caption]) => figure(svg, caption)).join('')}</div>`
const arrow = (by = '') => `<span>${by}${icon('ArrowRight', 18)}</span>`
const plain = yellowUp(solved)

// ---- OLL -------------------------------------------------------------------
const oll = (id: string) => ollCases.find((c) => c.id === id)!
const ollName = (id: string) => t(...oll(id).name!)
const ollPicture = (id: string) => diagram(ollFrames(oll(id))[0])
const ollCube = (id: string, rate = 800): CubeView => {
  const c = oll(id)
  const moves = sequence(c)
  return { states: ollFrames(c).map(yellowUp), moves, play: [0, moves.length], rate }
}
const ollPics = (ids: string[]) => ids.map((id) => ({ id, svg: ollPicture(id), name: ollName(id) }))

function ollScript(): (() => Step)[][] {
  const yellowCross = diagram(ollFrames(oll('Line')).at(-1)!)
  const yellowTop = diagram(ollFrames(oll('Sune')).at(-1)!)
  const [sune] = ollFrames(oll('Sune'))
  const upright = diagram(trace(ollFrames(oll('Line'))[0], ['y']).at(-1)!)
  return [
    [
      () => ({
        title: t('The whole top turns yellow', 'Oben wird alles gelb'),
        text: t(
          'Two layers are done. Now one algorithm turns every yellow sticker to the top. Watch: seven moves, and you know them already.',
          'Zwei Ebenen sind fertig. Jetzt dreht ein Algorithmus alle gelben Felder nach oben. Schau zu: sieben Züge, und du kennst sie schon.',
        ),
        cube: ollCube('Sune', 500),
        links: again(),
      }),
      () => ({
        title: t('Step 3 is called OLL', 'Schritt 3 heißt OLL'),
        text: t(
          '<b>OLL</b> means <b>o</b>rient the <b>l</b>ast <b>l</b>ayer: turn its pieces until yellow faces up everywhere. Where they sit doesn’t matter yet. That’s what PLL is for.',
          '<b>OLL</b> steht für <i>Orient the Last Layer</i>: Dreh die Steine der letzten Ebene, bis überall Gelb nach oben zeigt. Wo sie sitzen, ist noch egal. Dafür gibt es danach PLL.',
        ),
        figure: method(2),
      }),
      () => ({
        title: t('Only yellow counts', 'Nur Gelb zählt'),
        text: t(
          'So the pictures show yellow and nothing else. You look down on the top. The thin strips are yellow stickers that face sideways.',
          'Darum zeigen die Bilder nur Gelb. Du schaust von oben auf den Würfel. Die schmalen Streifen sind gelbe Felder, die zur Seite zeigen.',
        ),
        figure: `<div class="pll-above">${preview(yellowUp(sune))}${icon('ArrowRight', 30)}${ollPicture('Sune')}</div>`,
      }),
      () => ({
        title: t('Two looks instead of 57 shapes', 'Zwei Blicke statt 57 Formen'),
        text: t(
          'Yellow can make 57 shapes on top. Ten algorithms are enough for all of them: first make the yellow cross, then turn the corners. Cubers call that <b>2-look OLL</b>.',
          'Gelb kann oben 57 Formen bilden. Zehn Algorithmen reichen für alle: Bau erst das gelbe Kreuz und dreh dann die Ecken. Das nennt man <b>2-Look-OLL</b>.',
        ),
        figure: `<div class="pll-stages">${figure(ollPicture('Dot'), t('Any shape', 'Irgendeine Form'))}${arrow(t('Look 1', 'Blick 1'))}${figure(yellowCross, t('Cross', 'Kreuz'))}${arrow(t('Look 2', 'Blick 2'))}${figure(yellowTop, t('Yellow top', 'Gelbe Fläche'))}</div>`,
      }),
    ],
    [
      () => ({
        title: t('Look 1: the edges', 'Blick 1: die Kanten'),
        text: t(
          'Look only at the four edges around the center. Which ones are yellow? The corners don’t count yet: they’re faded in these pictures.',
          'Schau nur auf die vier Kanten um die Mitte. Welche sind gelb? Die Ecken zählen noch nicht: In diesen Bildern sind sie blass.',
        ),
        figure: gallery(['Line', 'Hook', 'Dot'].map((id) => [ollPicture(id), ollName(id)])),
      }),
      () => ({
        title: t('A line: you know this one', 'Ein Balken: Den kennst du'),
        text: t(
          'Hold the line flat, from left to right. Then play the Line algorithm from the lessons: open the front, four moves, close the front.',
          'Halte den Balken quer, von links nach rechts. Dann spielst du den Balken-Move aus den Lektionen: vorne öffnen, vier Züge, vorne schließen.',
        ),
        below: chunked(oll('Line').groups),
        cube: ollCube('Line'),
        links: again(),
      }),
      () => ({
        title: t('How do you hold the line?', 'Wie hältst du den Balken?'),
        text: t(
          'Tap the picture that’s ready for the Line algorithm.',
          'Tippe auf das Bild, das bereit für den Balken-Move ist.',
        ),
        ask: {
          pictures: [
            { id: 'upright', svg: upright },
            { id: 'flat', svg: ollPicture('Line') },
          ],
          answer: 'flat',
          right: t(
            'Yes! The line lies flat in front of you, from left to right.',
            'Ja! Der Balken liegt quer vor dir, von links nach rechts.',
          ),
          wrong: () =>
            t(
              'Here the line points at you. Turn the top a quarter turn first.',
              'Hier zeigt der Balken auf dich. Dreh die obere Ebene erst eine Vierteldrehung.',
            ),
        },
      }),
      () => ({
        title: `<code>f</code>`,
        text: t(
          'One new letter. A small letter means two layers at once: <b>f</b> turns the front together with the slice behind it.',
          'Ein neuer Buchstabe. Ein kleiner Buchstabe heißt: zwei Ebenen auf einmal. <b>f</b> dreht die Vorderseite zusammen mit der Scheibe dahinter.',
        ),
        cube: { states: [plain], loop: 'f' },
      }),
      () => ({
        title: t('A hook: almost the same', 'Ein Haken: fast dasselbe'),
        text: t(
          'Turn the top until the hook’s arms point at you and to the right. Then play Line again, but open and close with the small f.',
          'Dreh die obere Ebene, bis die Arme des Hakens zu dir und nach rechts zeigen. Dann spielst du wieder den Balken, öffnest und schließt aber mit dem kleinen f.',
        ),
        below: chunked(oll('Hook').groups),
        cube: ollCube('Hook'),
        links: again(),
      }),
      () => ({
        title: t('A dot: both in a row', 'Ein Punkt: beide nacheinander'),
        text: t(
          'No yellow edge at all? Play Line, then Hook. You don’t even have to turn the top in between.',
          'Gar keine gelbe Kante? Spiel erst den Balken und dann den Haken. Dazwischen musst du oben nicht einmal drehen.',
        ),
        figure: `<div class="pll-stages">${figure(ollPicture('Dot'), ollName('Dot'))}${arrow(ollName('Line'))}${figure(ollPicture('Hook'), ollName('Hook'))}${arrow(ollName('Hook'))}${figure(yellowCross, t('Cross', 'Kreuz'))}</div>`,
      }),
      () => ({
        title: t('Which one is the hook?', 'Welches ist der Haken?'),
        text: t(
          'Count the yellow edges around the center. Tap the hook.',
          'Zähl die gelben Kanten um die Mitte. Tippe auf den Haken.',
        ),
        ask: {
          pictures: ollPics(['Dot', 'Hook']),
          named: true,
          answer: 'Hook',
          right: t(
            'Right: two yellow edges that meet around a corner.',
            'Richtig: zwei gelbe Kanten, die über Eck liegen.',
          ),
          wrong: () =>
            t(
              'That’s the dot: only the center is yellow, no edge.',
              'Das ist der Punkt: Nur die Mitte ist gelb, keine Kante.',
            ),
        },
      }),
    ],
    [
      () => ({
        title: t('Look 2: the corners', 'Blick 2: die Ecken'),
        text: t(
          'The cross is there. Now count the yellow corners on top.',
          'Das Kreuz steht. Zähl jetzt die gelben Ecken oben.',
        ),
        figure: gallery(['Sune', 'Pi', 'Headlights'].map((id) => [ollPicture(id), ''])),
        list: steps([
          t('<b>One</b> corner: a fish.', '<b>Eine</b> Ecke: ein Fisch.'),
          t('<b>No</b> corner: look for headlights.', '<b>Keine</b> Ecke: Such Scheinwerfer.'),
          t('<b>Two</b> corners: where do they sit?', '<b>Zwei</b> Ecken: Wo sitzen sie?'),
        ]),
      }),
      () => ({
        title: t('The fish: Sune', 'Der Fisch: Sune'),
        text: t(
          'Hold the yellow corner at the front left. Does a yellow sticker face you at the front right? Then play Sune from the lessons.',
          'Halte die gelbe Ecke vorne links. Zeigt vorne rechts ein gelbes Feld zu dir? Dann spiel Sune aus den Lektionen.',
        ),
        below: chunked(oll('Sune').groups),
        cube: ollCube('Sune'),
        links: again(),
      }),
      () => ({
        title: t('Sune or Anti-Sune?', 'Sune oder Anti-Sune?'),
        text: t(
          'Both are fish. For Sune the yellow corner is at the front left, and yellow faces you at the front right. Tap Sune.',
          'Beides sind Fische. Bei Sune ist die gelbe Ecke vorne links, und vorne rechts zeigt Gelb zu dir. Tippe auf Sune.',
        ),
        ask: {
          pictures: ollPics(['AntiSune', 'Sune']),
          named: true,
          answer: 'Sune',
          right: t(
            'Yes. The other one is Anti-Sune: corner at the back right, yellow facing you at the front left.',
            'Ja. Das andere ist Anti-Sune: Ecke hinten rechts, und vorne links zeigt Gelb zu dir.',
          ),
          wrong: () =>
            t(
              'That’s Anti-Sune: its yellow corner is at the back right, and yellow faces you at the front left.',
              'Das ist Anti-Sune: Die gelbe Ecke ist hinten rechts, und vorne links zeigt Gelb zu dir.',
            ),
        },
      }),
      () => ({
        title: t('Anti-Sune is Sune backward', 'Anti-Sune ist Sune rückwärts'),
        text: t(
          'The same seven moves, from the last to the first, each one the other way round.',
          'Dieselben sieben Züge, vom letzten zum ersten, jeder andersherum.',
        ),
        below: chunked(oll('AntiSune').groups),
        cube: ollCube('AntiSune'),
        links: again(),
      }),
      () => ({
        title: t('No yellow corner', 'Keine gelbe Ecke'),
        text: t(
          'Look for <b>headlights</b>: two yellow stickers on the same side. On two sides it’s Double Sune. On one side only it’s Pi. Tap Pi.',
          'Such <b>Scheinwerfer</b>: zwei gelbe Felder auf derselben Seite. Auf zwei Seiten ist es Doppel-Sune. Nur auf einer Seite ist es Pi. Tippe auf Pi.',
        ),
        ask: {
          pictures: ollPics(['DoubleSune', 'Pi']),
          named: true,
          answer: 'Pi',
          right: t(
            'Yes: headlights on the left only. Hold them there.',
            'Ja: Scheinwerfer nur links. Dort hältst du sie auch.',
          ),
          wrong: () =>
            t(
              'Count the sides with two yellow stickers: left and right. That’s Double Sune.',
              'Zähl die Seiten mit zwei gelben Feldern: links und rechts. Das ist Doppel-Sune.',
            ),
        },
      }),
      () => ({
        title: t('Two yellow corners', 'Zwei gelbe Ecken'),
        text: '',
        figure: gallery(['Headlights', 'Chameleon', 'Kite'].map((id) => [ollPicture(id), ollName(id)])),
        list: steps([
          t(
            'Side by side, and the other two shine the <b>same</b> way: Headlights.',
            'Nebeneinander, und die anderen zwei leuchten in <b>dieselbe</b> Richtung: Scheinwerfer.',
          ),
          t(
            'Side by side, and the other two face <b>apart</b>: Chameleon.',
            'Nebeneinander, und die anderen zwei zeigen <b>auseinander</b>: Chamäleon.',
          ),
          t('<b>Diagonal</b>: Kite.', '<b>Schräg gegenüber</b>: Drachen.'),
        ]),
      }),
      () => ({
        title: t('Sune can do it all', 'Sune kann alles'),
        text: t(
          'Until you know all seven, keep using Sune like in the lessons: play it, look again, play it again. Every new algorithm saves you one of those rounds.',
          'Bis du alle sieben kannst, nimmst du weiter Sune wie in den Lektionen: spielen, neu schauen, wieder spielen. Jeder neue Algorithmus spart dir eine dieser Runden.',
        ),
        figure: figure(ollPicture('Sune'), 'Sune'),
      }),
    ],
    [
      () => ({
        title: t('One at a time', 'Immer nur einer'),
        text: t(
          'Learn them in this order: Line, Hook, Dot, Sune and Anti-Sune first. You nearly know those. Then the other five, one per week is plenty.',
          'Lern sie in dieser Reihenfolge: zuerst Balken, Haken, Punkt, Sune und Anti-Sune. Die kannst du schon fast. Dann die anderen fünf, einer pro Woche reicht völlig.',
        ),
        figure: gallery(ollFirst.map((id, i) => [ollPicture(id), `<b>${i + 1}</b>`])),
      }),
      () => ({
        title: t('And in a whole solve?', 'Und beim ganzen Würfel?'),
        text: '',
        figure: strip([
          ['layers', t('Two layers', 'Zwei Ebenen')],
          ['top', t('Yellow top', 'Gelbe Fläche'), 'OLL'],
          ['all', t('Solved', 'Gelöst'), 'PLL'],
        ]),
        list: steps([
          t(
            'Build the <b>first two layers</b> as in the lessons.',
            'Bau die <b>ersten zwei Ebenen</b> wie in den Lektionen.',
          ),
          t(
            '<b>OLL</b> in two looks: the cross, then the corners.',
            '<b>OLL</b> in zwei Blicken: erst das Kreuz, dann die Ecken.',
          ),
          t(
            '<b>PLL</b> in two looks: the corners, then the edges.',
            '<b>PLL</b> in zwei Blicken: erst die Ecken, dann die Kanten.',
          ),
        ]),
      }),
      () => ({
        title: t('You’re ready!', 'Du bist startklar!'),
        text: t(
          'Start with Line: your fingers know it from the lessons. Mark each case as learned once it works without reading.',
          'Fang mit dem Balken an: Deine Finger kennen ihn aus den Lektionen. Markiere jeden Fall als gelernt, sobald er ohne Ablesen klappt.',
        ),
        figure: gallery(ollFirst.map((id, i) => [ollPicture(id), `<b>${i + 1}</b>`])),
        links: btn(
          'tutorial-practice',
          t('Quiz me on the ten pictures', 'Die zehn Bilder abfragen'),
          'ScanLine',
          'link',
        ),
        forward: next('speed/oll/Line', t('Start with Line', 'Mit dem Balken anfangen')),
      }),
    ],
  ]
}

export const ollCourse: Course = {
  key: 'ollTutorial',
  names: () => [
    t('The idea', 'Die Idee'),
    t('The cross', 'Das Kreuz'),
    t('The corners', 'Die Ecken'),
    t('Practice', 'Üben'),
  ],
  script: ollScript,
}

// ---- F2L -------------------------------------------------------------------
const f2l = (id: string) => f2lCases.find((c) => c.id === id)!
const f2lPicture = (c: Case) => {
  const [start] = f2lFrames(c)
  return preview(yellowUp(leftHanded(c) ? trace(start, ["y'"]).at(-1)! : start))
}
// The corner and the edge of the slot, named by their colors as painted.
function f2lPair(c: Case) {
  const home = yellowUp(f2lFrames(c).at(-1)!)
  const side = leftHanded(c) ? 'L' : 'R'
  return [pieceAt(home, 'DF' + side), pieceAt(home, 'F' + side)]
}
function f2lCube(id: string, range?: [number, number], rate = 850): CubeView {
  const c = f2l(id)
  const moves = sequence(c)
  return {
    states: f2lFrames(c).map(yellowUp),
    moves,
    play: range ?? [0, moves.length],
    rate,
    marks: f2lPair(c),
    look: leftHanded(c) ? looks.left : looks.right,
  }
}
const still = (id: string, at = 0): CubeView => {
  const { states, marks, look } = f2lCube(id)
  return { states: [states[at]], marks, look }
}

function f2lScript(): (() => Step)[][] {
  const apart = f2l('Apart1')
  const [corner, edge] = f2lPair(apart)
  const [apartStart] = f2lFrames(apart).map(yellowUp)
  const pieces = (words: Words) => t(...words)
  return [
    [
      () => ({
        title: t('Two pieces, one trip', 'Zwei Steine, ein Weg'),
        text: t(
          'In the lessons you put in a corner, and later the edge above it. Speedcubers send both down together. Watch the two outlined pieces!',
          'In den Lektionen setzt du erst eine Ecke ein und später die Kante darüber. Speedcuber schicken beide zusammen nach unten. Achte auf die zwei markierten Steine!',
        ),
        cube: f2lCube('Easy1', undefined, 700),
        links: again(),
      }),
      () => ({
        title: t('Step 2 is called F2L', 'Schritt 2 heißt F2L'),
        text: t(
          '<b>F2L</b> means <b>f</b>irst <b>two</b> <b>l</b>ayers. The cross is underneath, white down. You fill the two layers above it in one step instead of two.',
          '<b>F2L</b> steht für <i>First Two Layers</i>, die ersten zwei Ebenen. Das Kreuz liegt unten, Weiß zeigt zum Boden. Die zwei Ebenen darüber füllst du in einem Schritt statt in zweien.',
        ),
        figure: method(1),
      }),
      () => ({
        title: t('Four slots, four pairs', 'Vier Lücken, vier Paare'),
        text: t(
          'Around the cross are four slots. Each one takes a corner and the edge above it: a <b>pair</b>. Here three slots are full. The one at the front right is still open.',
          'Rund ums Kreuz gibt es vier Lücken. In jede gehören eine Ecke und die Kante darüber: ein <b>Paar</b>. Hier sind drei Lücken voll. Die vorne rechts ist noch offen.',
        ),
        cube: { states: [apartStart] },
      }),
      () => ({
        title: t('Find the pair', 'Finde das Paar'),
        text: t(
          `The open slot sits between ${color('F')} and ${color('L')}, above white. Tap a piece that belongs there.`,
          `Die offene Lücke liegt zwischen ${color('F')} und ${color('L')}, über Weiß. Tippe auf einen Stein, der dort hingehört.`,
        ),
        cube: { states: [apartStart] },
        find: {
          pieces: [corner, edge],
          reveal: t(
            'These two are the pair: the corner with white, green and orange, and the edge with green and orange.',
            'Diese zwei sind das Paar: die Ecke mit Weiß, Grün und Orange und die Kante mit Grün und Orange.',
          ),
          tap: (piece) => {
            const same = (a: string) => a.length === piece.length && [...a].every((c) => piece.includes(c))
            if (piece.length === 1)
              return {
                text: pieces([
                  'That’s a center. Centers never move: they tell you which slot is which.',
                  'Das ist eine Mitte. Mitten bewegen sich nie: Sie zeigen dir, welche Lücke welche ist.',
                ]),
              }
            if (piece.includes('?'))
              return {
                text: pieces([
                  'Gray pieces belong to the last layer. They don’t matter yet.',
                  'Graue Steine gehören zur letzten Ebene. Sie sind noch egal.',
                ]),
              }
            if (same(corner) || same(edge))
              return {
                found: true,
                text: same(corner)
                  ? pieces([
                      'Yes! White, green and orange: that’s the corner. Its edge is green and orange. I’ve outlined both.',
                      'Ja! Weiß, Grün und Orange: Das ist die Ecke. Ihre Kante ist grün und orange. Ich habe beide markiert.',
                    ])
                  : pieces([
                      'Yes! Green and orange: that’s the edge. Its corner has white as well. I’ve outlined both.',
                      'Ja! Grün und Orange: Das ist die Kante. Ihre Ecke hat zusätzlich Weiß. Ich habe beide markiert.',
                    ]),
              }
            return {
              text: pieces([
                'That piece is home already. Look on top for green and orange.',
                'Dieser Stein sitzt schon richtig. Such oben nach Grün und Orange.',
              ]),
            }
          },
        },
      }),
    ],
    [
      () => ({
        title: t('Way in 1: pick up the edge', 'Weg 1: die Kante mitnehmen'),
        text: t(
          'White faces right, and the edge waits at the back. You know these three moves: it’s the Right Trigger! On its way down the corner takes the edge along.',
          'Weiß zeigt nach rechts, und die Kante wartet hinten. Diese drei Züge kennst du: Das ist der Burger rechts! Auf dem Weg nach unten nimmt die Ecke die Kante mit.',
        ),
        below: chunked(f2l('Easy3').groups),
        cube: f2lCube('Easy3', undefined, 1000),
        links: again(),
      }),
      () => ({
        title: t('Way in 2: a joined pair', 'Weg 2: ein fertiges Paar'),
        text: t(
          'Here the two already stick together, colors matching. Move the pair aside, open the slot, bring the pair back and close the slot.',
          'Hier hängen die zwei schon zusammen, Farbe an Farbe. Schieb das Paar zur Seite, öffne die Lücke, hol das Paar zurück und schließ die Lücke.',
        ),
        below: chunked(f2l('Easy1').groups),
        cube: f2lCube('Easy1', undefined, 1000),
        links: again(),
      }),
      () => ({
        title: t('Which way in?', 'Welcher Weg?'),
        text: t(
          'Look at the top colors of corner and edge. Tap the picture where the Right Trigger alone does the job.',
          'Schau auf die oberen Farben von Ecke und Kante. Tippe auf das Bild, bei dem der Burger rechts allein reicht.',
        ),
        ask: {
          pictures: ['Easy1', 'Easy3'].map((id) => ({ id, svg: f2lPicture(f2l(id)) })),
          answer: 'Easy3',
          right: t(
            'Yes! The two are apart and show different colors on top. The trigger brings them together.',
            'Ja! Die zwei sind getrennt und zeigen oben verschiedene Farben. Der Burger bringt sie zusammen.',
          ),
          wrong: () =>
            t(
              'Here the pair is joined already: both show green on top. It goes in sideways, with way 2.',
              'Hier ist das Paar schon fertig: Beide zeigen oben Grün. Es wandert seitlich hinein, mit Weg 2.',
            ),
        },
      }),
      () => ({
        title: t('The same on the left', 'Dasselbe auf der linken Seite'),
        text: t(
          'Every way in has a mirror image for the front-left slot. This one is the Left Trigger. Use the hand on the side of the slot.',
          'Jeden Weg gibt es spiegelverkehrt für die Lücke vorne links. Das hier ist der Burger links. Nimm die Hand auf der Seite der Lücke.',
        ),
        below: chunked(f2l('Easy4').groups),
        cube: f2lCube('Easy4', undefined, 1000),
        links: again(),
      }),
      () => ({
        title: t('Four ways in', 'Vier Wege hinein'),
        text: t(
          'Two ways, each for the right and the left hand. Every pair goes in with one of these four.',
          'Zwei Wege, jeder für die rechte und die linke Hand. Jedes Paar wandert mit einem dieser vier hinein.',
        ),
        figure: gallery(
          ['Easy3', 'Easy4', 'Easy1', 'Easy2'].map((id) => [
            f2lPicture(f2l(id)),
            sequence(f2l(id)).join(' ').replaceAll("'", '′'),
          ]),
        ),
      }),
    ],
    [
      () => ({
        title: t('Most pairs aren’t ready', 'Die meisten Paare sind nicht bereit'),
        text: t(
          'Usually the two pieces sit somewhere on top and don’t fit a way in yet. Like here: white faces you, and the edge is far away. First you <b>set up</b> the pair.',
          'Meist liegen die zwei Steine irgendwo oben und passen noch zu keinem Weg. So wie hier: Weiß zeigt zu dir, und die Kante ist weit weg. Erst musst du das Paar <b>vorbereiten</b>.',
        ),
        cube: still('Apart1'),
      }),
      () => ({
        title: t('Set up: join the pair', 'Vorbereiten: Paar bauen'),
        text: t(
          'Turn the top, then hide the corner at the back (R). Bring the edge over (U) and lift the corner back up (R′). Now they’re joined!',
          'Dreh oben und versteck dann die Ecke hinten (R). Hol die Kante dazu (U) und heb die Ecke wieder hoch (R′). Jetzt hängen sie zusammen!',
        ),
        below: chunked(apart.groups),
        cube: f2lCube('Apart1', [0, 4], 1100),
        links: again(),
      }),
      () => ({
        title: t('Then use a way in', 'Dann ein Weg hinein'),
        text: t(
          'A joined pair: that’s way 2. Turn it to the front, open the slot, and in it goes.',
          'Ein fertiges Paar: Das ist Weg 2. Dreh es nach vorne, öffne die Lücke, und schon wandert es hinein.',
        ),
        below: chunked(apart.groups),
        cube: f2lCube('Apart1', [4, sequence(apart).length], 1100),
        links: again(),
      }),
      () => ({
        title: t('Always two steps', 'Immer zwei Schritte'),
        text: t(
          'That’s the whole idea of F2L. The sheet shows it for every case: the first brackets set up, the last ones go in.',
          'Das ist die ganze Idee von F2L. Das Blatt zeigt sie bei jedem Fall: Die ersten Klammern bereiten vor, die letzten führen hinein.',
        ),
        list: steps([
          t('<b>Find</b> the corner and its edge.', '<b>Finde</b> die Ecke und ihre Kante.'),
          t(
            '<b>Set up:</b> join them, or part them for the trigger.',
            '<b>Bereite vor:</b> Bau das Paar oder trenn es für den Burger.',
          ),
          t('<b>Go in</b> with one of the four ways.', '<b>Rein</b> mit einem der vier Wege.'),
        ]),
      }),
      () => ({
        title: t('Left slot or right slot?', 'Lücke links oder rechts?'),
        text: t(
          'The edge tells you. Look at its top color and turn the whole cube until that center faces you. The slot is now at the front, on the side of the edge’s other color.',
          'Das verrät dir die Kante. Schau auf ihre obere Farbe und dreh den ganzen Würfel, bis diese Mitte zu dir zeigt. Die Lücke ist jetzt vorne, auf der Seite der anderen Kantenfarbe.',
        ),
        cube: still('Easy3'),
      }),
    ],
    [
      () => ({
        title: t('A piece in the wrong place', 'Ein Stein am falschen Platz'),
        text: t(
          'Sometimes a piece sits in a slot already, but the wrong way round. This corner is in its slot with white facing you. It has to come out first.',
          'Manchmal steckt ein Stein schon in einer Lücke, aber falsch herum. Diese Ecke sitzt in ihrer Lücke, und Weiß zeigt zu dir. Sie muss erst wieder heraus.',
        ),
        cube: still('Corner3'),
      }),
      () => ({
        title: t('Lift it out', 'Heb ihn heraus'),
        text: t(
          'Open the slot, turn the top, close the slot. Look: the corner comes up right next to its edge. That’s a joined pair, and you know the rest.',
          'Lücke öffnen, oben drehen, Lücke schließen. Schau: Die Ecke kommt direkt neben ihrer Kante hoch. Das ist ein fertiges Paar, und den Rest kennst du.',
        ),
        below: chunked(f2l('Corner3').groups),
        cube: f2lCube('Corner3', undefined, 1000),
        links: again(),
      }),
      () => ({
        title: t('Never break a finished slot', 'Mach keine fertige Lücke kaputt'),
        text: t(
          'While you set up, a slot opens for a moment. Always close it again before the next step. That’s why the moves come in threes: open, turn the top, close.',
          'Beim Vorbereiten öffnet sich kurz eine Lücke. Schließ sie immer wieder, bevor es weitergeht. Darum kommen die Züge in Dreiergruppen: öffnen, oben drehen, schließen.',
        ),
        cube: still('Corner3', 3),
      }),
      () => ({
        title: t('Both pieces stuck', 'Beide Steine stecken fest'),
        text: t(
          'Same idea: lift them out with three moves, and you’re back at a case you’ve seen. This one turns into the pair from the last chapter.',
          'Dieselbe Idee: Heb sie mit drei Zügen heraus, und du bist bei einem Fall, den du kennst. Aus diesem hier wird das Paar aus dem letzten Kapitel.',
        ),
        below: chunked(f2l('Both1').groups),
        cube: f2lCube('Both1', [0, 3], 1100),
        links: again(),
      }),
    ],
    [
      () => ({
        title: t('Understand, don’t cram', 'Verstehen statt pauken'),
        text: t(
          '41 cases sound like a lot. But each one is just a set-up and a way in. Use the sheet to check your own idea, not to learn it by heart.',
          '41 Fälle klingen nach viel. Aber jeder ist nur ein Vorbereiten und ein Weg hinein. Nimm das Blatt, um deine eigene Idee zu prüfen, nicht zum Auswendiglernen.',
        ),
        figure: gallery(['Apart1', 'Corner3', 'Edge3', 'Touching7'].map((id) => [f2lPicture(f2l(id)), ''])),
      }),
      () => ({
        title: t('How to practice', 'So übst du'),
        text: t(
          'Slow is fine. Speed comes when you no longer have to search.',
          'Langsam ist völlig in Ordnung. Schnell wirst du, wenn du nicht mehr suchen musst.',
        ),
        list: steps([
          t('Build the cross and hold it underneath.', 'Bau das Kreuz und halte es nach unten.'),
          t(
            'Pick <b>one</b> pair and find both pieces.',
            'Such dir <b>ein</b> Paar aus und finde beide Steine.',
          ),
          t('Try your own way before you look it up.', 'Probier deinen eigenen Weg, bevor du nachschaust.'),
          t('Finish the rest as in the lessons.', 'Lös den Rest wie in den Lektionen.'),
        ]),
      }),
      () => ({
        title: t('You’re ready!', 'Du bist startklar!'),
        text: t(
          'Start with the four ways in. Set each one up on your cube and play it until your hands know it.',
          'Fang mit den vier Wegen hinein an. Bau jeden auf deinem Würfel auf und spiel ihn, bis deine Hände ihn kennen.',
        ),
        figure: gallery(['Easy3', 'Easy4', 'Easy1', 'Easy2'].map((id) => [f2lPicture(f2l(id)), ''])),
        forward: next('speed/f2l/Easy3', t('Start with the trigger', 'Mit dem Burger anfangen')),
      }),
    ],
  ]
}

export const f2lCourse: Course = {
  key: 'f2lTutorial',
  names: () => [
    t('The idea', 'Die Idee'),
    t('Ways in', 'Wege hinein'),
    t('Set up', 'Vorbereiten'),
    t('Stuck pieces', 'Feststeckende Steine'),
    t('Practice', 'Üben'),
  ],
  script: f2lScript,
}

// ---- Cross -----------------------------------------------------------------
// The cross alone, yellow on top. One edge is missing until its moves bring
// it home. Everything else is gray: nothing else is built yet.
function crossCube(moves: string, look = looks.right): CubeView {
  const list = moves.split(' ')
  const home = built('cross')
  const states = trace(trace(home, undo(list)).at(-1)!, list)
  return { states, moves: list, play: [0, list.length], rate: 1300, look, marks: [pieceAt(home, 'DF')] }
}

function crossScript(): (() => Step)[][] {
  const flat = crossCube('F2')
  return [
    [
      () => ({
        title: t('The same cross, underneath', 'Dasselbe Kreuz, nur unten'),
        text: t(
          'You build the white cross on top and then flip the cube. Speedcubers build it straight onto the bottom. Drag the cube to see it!',
          'Du baust das weiße Kreuz oben und drehst den Würfel dann um. Speedcuber bauen es gleich nach unten. Zieh am Würfel und schau es dir an!',
        ),
        cube: { states: [built('cross')], look: looks.under },
      }),
      () => ({
        title: t('Why underneath?', 'Warum unten?'),
        text: t(
          'The cross is step 1. With white down you never have to flip the cube, and everything that comes next is in view: the top and all four sides.',
          'Das Kreuz ist Schritt 1. Mit Weiß nach unten musst du den Würfel nie umdrehen, und alles, was danach kommt, hast du im Blick: oben und alle vier Seiten.',
        ),
        figure: method(0),
      }),
      () => ({
        title: t('Still the same rule', 'Die Regel bleibt gleich'),
        text: t(
          'Each cross edge has white and one more color. That second color has to meet its center. From above you can check it without peeking underneath.',
          'Jede Kreuzkante hat Weiß und eine zweite Farbe. Diese zweite Farbe muss auf ihre Mitte treffen. Von oben prüfst du das, ohne unten nachzuschauen.',
        ),
        cube: { states: [built('cross')] },
      }),
    ],
    [
      () => ({
        title: t('White facing up', 'Weiß zeigt nach oben'),
        text: t(
          'An edge on top with white up: turn the top until its side color sits above its center. A half turn of that side brings it down.',
          'Eine Kante oben, Weiß zeigt nach oben: Dreh die obere Ebene, bis ihre Seitenfarbe über ihrer Mitte liegt. Eine halbe Drehung dieser Seite bringt sie nach unten.',
        ),
        below: chunked(['F2']),
        cube: flat,
        links: again(),
      }),
      () => ({
        title: t('In the middle row', 'In der mittleren Reihe'),
        text: t(
          'An edge in the middle row is one quarter turn away from the bottom. Turn the side that shows its second color, so that white ends up underneath.',
          'Eine Kante in der mittleren Reihe ist nur eine Vierteldrehung vom Boden entfernt. Dreh die Seite mit ihrer zweiten Farbe, sodass Weiß unten landet.',
        ),
        below: chunked(["R'"]),
        cube: { ...crossCube("R'"), marks: [pieceAt(built('cross'), 'DR')] },
        links: again(),
      }),
      () => ({
        title: t('White facing sideways', 'Weiß zeigt zur Seite'),
        text: t(
          'On top with white facing you: turn the front to push the edge into the middle row, drop it with the side, and turn the front back.',
          'Oben, und Weiß zeigt zu dir: Dreh die Vorderseite und schieb die Kante so in die mittlere Reihe, lass sie mit der Seite fallen und dreh vorne wieder zurück.',
        ),
        below: chunked(["F R' F'"]),
        cube: { ...crossCube("F R' F'"), marks: [pieceAt(built('cross'), 'DR')] },
        links: again(),
      }),
      () => ({
        title: t('Is its place free?', 'Ist ihr Platz frei?'),
        text: t(
          'Before an edge drops, its place underneath must be below it. If not, turn the bottom first. A cross edge in the wrong place comes back up the same way it went down.',
          'Bevor eine Kante fällt, muss ihr Platz unter ihr liegen. Wenn nicht, dreh erst die untere Ebene. Eine Kreuzkante am falschen Platz holst du so hoch, wie sie hinunterkam.',
        ),
        cube: { states: [flat.states[0]], marks: flat.marks, look: looks.under },
      }),
    ],
    [
      () => ({
        title: t('Three stages', 'Drei Stufen'),
        text: t(
          'Nobody builds it blind on day one. Take the stages one at a time.',
          'Niemand baut es am ersten Tag blind. Nimm dir eine Stufe nach der anderen vor.',
        ),
        list: steps([
          t(
            'Build the cross on top as before. Flip it and <b>look</b> how it sits.',
            'Bau das Kreuz oben wie bisher. Dreh es um und <b>schau</b>, wie es liegt.',
          ),
          t(
            'Build it underneath, and <b>peek</b> whenever you need to.',
            'Bau es unten und <b>schau nach</b>, wann immer du willst.',
          ),
          t('Build it underneath <b>without peeking</b>.', 'Bau es unten, <b>ohne nachzuschauen</b>.'),
        ]),
      }),
      () => ({
        title: t('Plan before you turn', 'Erst planen, dann drehen'),
        text: t(
          'Before a solve, speedcubers may look at the cube for 15 seconds. Find all four white edges first and plan the first two. The cross needs eight moves at most.',
          'Vor dem Lösen dürfen Speedcuber den Würfel 15 Sekunden anschauen. Such erst alle vier weißen Kanten und plane die ersten zwei. Das Kreuz braucht höchstens acht Züge.',
        ),
        cube: { states: [flat.states[0]], marks: flat.marks },
      }),
      () => ({
        title: t('You’re ready!', 'Du bist startklar!'),
        text: t(
          'There’s no algorithm to learn here, only practice. Mix your cube and build ten crosses underneath. Then go on to the pairs.',
          'Hier gibt es keinen Algorithmus zu lernen, nur zu üben. Verdreh deinen Würfel und bau zehn Kreuze nach unten. Dann geht es weiter mit den Paaren.',
        ),
        figure: method(0),
        forward: next('speed/f2l', t('On to F2L', 'Weiter zu F2L')),
      }),
    ],
  ]
}

export const crossCourse: Course = {
  key: 'crossTutorial',
  names: () => [t('The idea', 'Die Idee'), t('Edges down', 'Kanten nach unten'), t('Practice', 'Üben')],
  script: crossScript,
}
