import { gradeBig, shortfall } from './big-grade'
import { turnBig } from './big-moves'
import { faces } from './engine'
import { btn, icon, next, t } from './ui'

// How mixed a cube is, and mixing it further. The 3x3 is judged by the length
// of the solution we find, big cubes by their colors (see big-grade.ts) and by
// how many turns it takes to solve the centers and pair the edges.
export type Grade = 'solved' | 'near' | 'poor' | 'almost' | 'barely' | 'partly' | 'well'
type Mix = { grade?: Grade; details: string[] } // without a grade it's still to come

const label = (grade: Grade) =>
  ({
    solved: t('Solved', 'Gelöst'),
    near: t('Almost solved', 'Fast gelöst'),
    poor: t('Poorly scrambled', 'Schlecht gemischt'),
    almost: t('Almost scrambled', 'Fast gut gemischt'),
    barely: t('Barely mixed', 'Kaum gemischt'),
    partly: t('Partly mixed', 'Teilweise gemischt'),
    well: t('Well scrambled', 'Gut gemischt'),
  })[grade]

// For lengths our search finds, which isn't exact for long ones: it solves 59 of
// 60 random cubes in 16 to 20 turns.
export const limits3 = { barely: 10, well: 16 }
export const grade3 = (turns: number): Grade =>
  !turns ? 'solved' : turns <= limits3.barely ? 'barely' : turns < limits3.well ? 'partly' : 'well'

export const mix3 = (turns: number): Mix => ({
  grade: grade3(turns),
  details: [
    `${t('Turns to solve it', 'Züge bis zur Lösung')}: <b>${turns}</b> (${label('well')}: ${t(`${limits3.well} or more`, `ab ${limits3.well}`)})`,
  ],
})

// Striped cubes can look well mixed and be a few turns from solved. Of about 100
// random cubes of each size, no 5x5 took fewer than 46 turns and no 7x7 fewer
// than 48; stripes took up to 21. After those turns there is still a 3x3 to
// solve, so a low number means poorly scrambled, not almost solved.
export const limitsBig = { almost: 20, well: 40 }

// `turns` is undefined while we are looking and null if we couldn't find out.
// The colors alone decide then, but they can't promise a well-mixed cube early.
export function mixBig(state: string, n: 5 | 7, turns?: number | null): Mix {
  const { grade, neighbors, edges, centers, well } = gradeBig(state, n)
  const limit = (k: number) => t(`up to ${k}`, `bis ${k}`)
  const from = (k: number) => t(`${k} or more`, `ab ${k}`)
  const about = n === 7 ? t('about ', 'etwa ') : ''
  const low = turns == null || turns >= limitsBig.well ? grade : turns < limitsBig.almost ? 'poor' : 'almost'
  const worst = (['solved', 'near', 'poor', 'almost', 'well'] as const).find((g) => g === grade || g === low)
  return {
    grade: turns === undefined && grade === 'well' ? undefined : worst,
    details: [
      `${t('Same-color neighbors', 'Gleichfarbige Nachbarn')}: <b>${neighbors}</b> (${label('well')}: ${limit(well.neighbors)})`,
      `${t('Matching edge pairs', 'Passende Kantenpaare')}: <b>${edges}</b> (${limit(well.edges)})`,
      `${t('Centers on their side', 'Mittelsteine auf ihrer Seite')}: <b>${centers}</b> (${limit(well.centers)})`,
      ...(turns === null || grade === 'solved' ? [] : [
        `${t('Turns for centers and edges', 'Züge für Mittelsteine und Kanten')}: ${turns === undefined ? '…' : `<b>${about}${turns}</b> (${from(limitsBig.well)})`}`,
      ]),
    ],
  }
}

// The card on the review screen. Without a mix the grade is still to come:
// until then no button is the main one. Null means we couldn't find out.
// The last way to solve the cube is the main one. When only the grade is to come,
// the buttons are settled: the one that Space presses must not change by itself.
// With `keep`, only a solved cube has to be shuffled, and that we know at once.
export function mixCard(mix: Mix | null | undefined, solve: [action: string, label: string][], note = '', keep = false) {
  const shuffle = !solve.length || (!!mix?.grade && mix.grade !== 'well')
  const main = keep ? (mix?.grade === 'solved' ? 'shuffle' : solve.at(-1)![0]) : mix === undefined ? '' : shuffle ? 'shuffle' : solve.at(-1)![0]
  const ways = [...solve, ['shuffle', t('Shuffle it', 'Mischen')]]
  const grade = mix?.grade ? label(mix.grade) : mix === null ? t('I can’t tell', 'Weiß ich nicht') : '…'
  const question = `<span>${t('How mixed is it?', 'Wie gut ist er gemischt?')}</span> <strong aria-live="polite">${grade}</strong>`
  return `<div class="mix-card" data-grade="${mix?.grade ?? ''}">
    ${mix ? `<details><summary>${question}${icon('ChevronDown', 18)}</summary><p>${mix.details.join('<br>')}</p></details>` : `<div class="mix-question">${question}</div>`}
    <div class="row">${ways
      .map(([action, text]) => (action === main ? next(action, text) : btn(action, text, action === 'shuffle' ? 'Shuffle' : undefined)))
      .join('')}</div>
    ${note ? `<small>${note}</small>` : ''}</div>`
}

// Bring the card on the screen up to date, and leave its buttons alone.
export function updateMix(mix: Mix) {
  const card = document.querySelector<HTMLElement>('.mix-card')
  if (!card) return
  card.dataset.grade = mix.grade ?? ''
  card.querySelector('strong')!.textContent = mix.grade ? label(mix.grade) : '…'
  card.querySelector('details p')!.innerHTML = mix.details.join('<br>')
}

const axis = (face: string) => faces.indexOf(face) % 3

// Random turns that all do something: never the same face twice in a row, nor
// with only its opposite between. The middle layer stays where it is.
export function randomTurns(n: number, count: number, random = Math.random) {
  const pick = <T>(choices: T[]) => choices[Math.floor(random() * choices.length)]
  const turned: string[] = []
  return Array.from({ length: count }, () => {
    const [before, last] = [turned.at(-2), turned.at(-1)]
    const face = pick(
      [...faces].filter((f) => f !== last && !(last && f === before && axis(f) === axis(last))),
    )
    turned.push(face)
    const layers = [face, ...(n >= 5 ? [`${face}w`] : []), ...(n >= 7 ? [`3${face}w`] : [])]
    return pick(layers) + pick(['', "'", '2'])
  })
}

// The usual number of turns after which a solved cube is well mixed. Try many
// sequences until one is as mixed as a typical random cube, or else take the
// best. Make them longer if even that isn't good enough.
const enough = { 5: 30, 7: 50 }
const tries = 150
const patience = 200 // milliseconds, for slow phones
export function shuffleBig(state: string, n: 5 | 7, random = Math.random) {
  for (let count = enough[n]; ; count += 5) {
    const end = performance.now() + patience
    let best = { moves: '', target: state, off: Infinity }
    for (let i = 0; i < tries && best.off && (i < 10 || performance.now() < end); i++) {
      const moves = randomTurns(n, count, random)
      const target = turnBig(state, ...moves)
      const off = shortfall(target, n)
      if (off < best.off) best = { moves: moves.join(' '), target, off }
    }
    if (gradeBig(best.target, n).grade === 'well') return { moves: best.moves, target: best.target }
  }
}
