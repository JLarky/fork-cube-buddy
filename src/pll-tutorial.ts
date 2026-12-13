import { side } from './engine'
import { preview } from './patterns'
import { cases, diagram, frames, yellowUp, type PLL } from './pll'
import { back, btn, colorName, dot, icon, next, t } from './ui'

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

function intro() {
  const state = example('H')
  return `<h2>${t('What’s left to solve?', 'Was fehlt noch?')}</h2>
    <p>${t('The top is yellow and the bottom two layers are solved. But look at the sides!', 'Oben ist alles gelb und die unteren beiden Ebenen sind gelöst. Aber schau dir die Seiten an!')}</p>
    <div class="pll-above">${preview(yellowUp(state))}${icon('ArrowRight', 30)}${diagram(state)}</div>
    <p>${t('Same cube, seen from above. The thin strips show the top row of each side. The bottom strip is the front.', 'Derselbe Würfel von oben. Die schmalen Streifen zeigen die oberste Reihe jeder Seite. Unten ist vorne.')}</p>
    <p>${t('<b>PLL</b> means permuting the last layer: moving these pieces into the right places while keeping yellow on top.', '<b>PLL</b> heißt, die Steine der letzten Ebene an ihren Platz zu bringen. Am Ende ist oben wieder alles gelb.')}</p>`
}

function pairs() {
  const state = example('T')
  return `<h2>${t('Look for pairs', 'Suche Paare')}</h2>
    <p>${t('Read one strip at a time: corner, edge, corner. Which stickers match?', 'Lies jede Reihe einzeln: Ecke, Kante, Ecke. Welche Farben sind gleich?')}</p>
    <div class="pll-pair">
      <div>${diagram(state, 'L0 L2')}<b>${t('Headlights', 'Scheinwerfer')}</b><p>${t('Both ends match. Look on the left.', 'Beide Enden sind gleich. Schau links.')}</p></div>
      <div>${diagram(state, 'F0 F1 B1 B2')}<b>${t('Bars', 'Balken')}</b><p>${t('Two neighbors match. Here’s one pair in front and one at the back.', 'Zwei Nachbarn sind gleich. Hier ist ein Paar vorne und eins hinten.')}</p></div>
    </div>
    <p>${t('The letter names are just labels. This one is called <b>T</b>. You don’t need to see a letter in the picture.', 'Die Buchstaben sind nur Namen. Dieser Fall heißt <b>T</b>. Du musst im Bild keinen Buchstaben erkennen.')}</p>`
}

const comparisons = () => [
  {
    title: t('H or Z?', 'H oder Z?'),
    text: t(
      'Both have matching ends on every strip. In H, the middle is the opposite color. In Z, neighboring colors trade places.',
      'Beide haben überall gleiche Enden. Bei H sitzt die Gegenfarbe in der Mitte. Bei Z tauschen Nachbarfarben die Plätze.',
    ),
    key: opposites(),
    options: [
      ['Z', t('Neighbor colors trade places.', 'Nachbarfarben tauschen die Plätze.')],
      ['H', t('Every middle is the opposite color.', 'Immer die Gegenfarbe in der Mitte.')],
    ],
    question: t('Tap H: opposite colors on every strip.', 'Tippe auf H: überall Gegenfarben.'),
    answer: 'H',
  },
  {
    title: t('Ua or Ub?', 'Ua oder Ub?'),
    text: t(
      'All four strips still have matching ends. Put the solid strip at the bottom. The opposite color is in the left strip for Ua and the right for Ub.',
      'Wieder sind die Enden gleich. Halte die einfarbige Reihe nach vorne. Bei Ua ist die Gegenfarbe links in der Mitte, bei Ub rechts.',
    ),
    key: opposites(),
    options: [
      ['Ua', t('On the left: red with orange.', 'Links: Rot mit Orange.')],
      ['Ub', t('On the right: orange with red.', 'Rechts: Orange mit Rot.')],
    ],
    question: t('Tap Ua: the opposite pair is on the left.', 'Tippe auf Ua: die Gegenfarben sind links.'),
    answer: 'Ua',
  },
  {
    title: t('T or Y?', 'T oder Y?'),
    text: t(
      'Now the corners need to move too. Ignore the middles. T has one pair of headlights. Y has none.',
      'Jetzt müssen auch Ecken wandern. Ignoriere die Mitte. T hat ein Paar Scheinwerfer, Y keins.',
    ),
    key: '',
    options: [
      ['T', t('One matching pair of ends, on the left.', 'Einmal gleiche Enden, links.')],
      ['Y', t('Different ends on every side.', 'Überall verschiedene Enden.')],
    ],
    question: t('Tap Y: no headlights anywhere.', 'Tippe auf Y: nirgends Scheinwerfer.'),
    answer: 'Y',
  },
]

function finish() {
  return `<h2>${t('Two looks, six cases', 'Zwei Blicke, sechs Fälle')}</h2>
    <p>${t('With 2-look PLL you don’t have to learn all 21 cases at once.', 'Mit 2-Look-PLL brauchst du nicht alle 21 Fälle auf einmal zu lernen.')}</p>
    <p>${t('<b>1. Corners.</b> One pair of matching ends? Hold it on the left and do T. No pairs? Do Y. Four pairs? Skip to the edges.', '<b>1. Ecken.</b> Ein Paar gleicher Enden? Halte es links und mach T. Kein Paar? Mach Y. Vier Paare? Weiter zu den Kanten.')}</p>
    <p>${t('<b>2. Edges.</b> Look again. Use Ua, Ub, H or Z if needed. Finally turn the top to line up the sides.', '<b>2. Kanten.</b> Schau noch einmal hin. Mach bei Bedarf Ua, Ub, H oder Z. Richte zum Schluss die obere Ebene aus.')}</p>
    <div class="pll-six">${twoLook.map((id) => `<button data-action="speed/${id}">${diagram(example(id))}${id}</button>`).join('')}</div>
    <small>${t('Tap a case to watch its moves or set up your cube.', 'Tippe auf einen Fall für die Züge oder um deinen Würfel vorzubereiten.')}</small>`
}

export class Tutorial {
  private step = 0
  private picked = ''

  snapshot() {
    return Object.assign(new Tutorial(), this)
  }

  action(action: string) {
    if (action.startsWith('tutorial-pick-')) this.picked = action.slice('tutorial-pick-'.length)
    else if (action === 'tutorial-next' || action === 'tutorial-prev') {
      this.step += action === 'tutorial-next' ? 1 : -1
      this.picked = ''
    }
  }

  private compare(pair: ReturnType<typeof comparisons>[number]) {
    const correct = this.picked === pair.answer
    return `<h2>${pair.title}</h2><p>${pair.text}</p>${pair.key}
      <div class="pll-pair">${pair.options
        .map(
          (
            [id, label],
            i,
          ) => `<button data-action="tutorial-pick-${id}" aria-label="${this.picked ? id : i + 1}" aria-pressed="${this.picked === id}">
      ${diagram(example(id), this.picked && pair.answer === 'Y' ? 'F0 F2 L0 L2 B0 B2 R0 R2' : undefined)}${this.picked ? `<b>${id}</b><p>${label}</p>` : ''}</button>`,
        )
        .join('')}</div>
      <p class="pll-prompt" aria-live="polite">${!this.picked ? pair.question : correct ? t(`Yes, that’s ${pair.answer}!`, `Genau, das ist ${pair.answer}!`) : t(`That’s ${this.picked}. ${pair.question}`, `Das ist ${this.picked}. ${pair.question}`)}</p>`
  }

  render() {
    const pairsToTry = comparisons()
    const last = pairsToTry.length + 2
    const pair = pairsToTry[this.step - 2]
    return `<section class="work pll-tour">
      <nav>
        ${back(this.step ? 'tutorial-prev' : 'tutorial-exit')}
        <small>PLL · ${this.step + 1} / ${last + 1}</small>
        ${btn('tutorial-exit', t('All cases', 'Alle Fälle'), 'ListOrdered', 'link pll-corner')}
      </nav>
      ${this.step === 0 ? intro() : this.step === 1 ? pairs() : pair ? this.compare(pair) : finish()}
      ${this.step === last ? next('tutorial-practice', t('Practice these six', 'Diese sechs üben')) : next('tutorial-next', undefined, pair && this.picked !== pair.answer)}
    </section>`
  }
}
