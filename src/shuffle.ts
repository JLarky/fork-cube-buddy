import { gradeBig, shortfall } from './big-grade'
import { turnBig } from './big-moves'
import { faces } from './engine'
import { btn, icon, next, t } from './ui'

// How mixed a cube is, and mixing it further. The 3x3 is judged by the length
// of the solution we find, big cubes by their colors (see big-grade.ts).
export type Grade = 'solved' | 'near' | 'poor' | 'almost' | 'barely' | 'partly' | 'well'
type Mix = { grade: Grade; details: string[] }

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

export function mixBig(state: string, n: 5 | 7): Mix {
  const { grade, neighbors, edges, centers, well } = gradeBig(state, n)
  const limit = (k: number) => t(`up to ${k}`, `bis ${k}`)
  return {
    grade,
    details: [
      `${t('Same-color neighbors', 'Gleichfarbige Nachbarn')}: <b>${neighbors}</b> (${label('well')}: ${limit(well.neighbors)})`,
      `${t('Matching edge pairs', 'Passende Kantenpaare')}: <b>${edges}</b> (${limit(well.edges)})`,
      `${t('Centers on their side', 'Mittelsteine auf ihrer Seite')}: <b>${centers}</b> (${limit(well.centers)})`,
    ],
  }
}

// The card on the review screen. Without a mix the grade is still to come:
// until then no button is the main one. Null means we couldn't find out.
// The last way to solve the cube is the main one.
export function mixCard(mix: Mix | null | undefined, solve: [action: string, label: string][], note = '') {
  const shuffle = !solve.length || (!!mix && mix.grade !== 'well')
  const main = mix === undefined ? '' : shuffle ? 'shuffle' : solve.at(-1)![0]
  const ways = [...solve, ['shuffle', t('Shuffle it', 'Mischen')]]
  const grade = mix ? label(mix.grade) : mix === null ? t('I can’t tell', 'Weiß ich nicht') : '…'
  const question = `<span>${t('How mixed is it?', 'Wie gut ist er gemischt?')}</span> <strong aria-live="polite">${grade}</strong>`
  return `<div class="mix-card" data-grade="${mix?.grade ?? ''}">
    ${mix ? `<details><summary>${question}${icon('ChevronDown', 18)}</summary><p>${mix.details.join('<br>')}</p></details>` : `<div class="mix-question">${question}</div>`}
    <div class="row">${ways
      .map(([action, text]) => (action === main ? next(action, text) : btn(action, text, action === 'shuffle' ? 'Shuffle' : undefined)))
      .join('')}</div>
    ${note ? `<small>${note}</small>` : ''}</div>`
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
