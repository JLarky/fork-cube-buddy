import { gradeBig, shortfall } from './big-grade'
import { turnBig } from './big-moves'
import { steady, checkable } from './learn/big-visibility'
import { inHold } from './learn/in-hold'
import { slips } from './learn/big-slips'
import { goes } from './learn/grips'
import { byCenter } from './learn/method'
import { afterHold, byCenters, rotations, rotated, rotation, wide } from './shuffle-hold'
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

// Tune the face weights here. Each entry is [face, weight, widest layer count].
// Widths share the weight, so adding a width doesn't make a face more frequent.
// A camera across from the learner cannot see F. Keep L in the mix to separate edge pairs.
const comfortable: Record<3 | 5 | 7, [string, number, number][]> = {
  3: [['U', 3, 1], ['R', 3, 1], ['L', 1, 1]],
  5: [['U', 3, 4], ['R', 3, 4], ['L', 1, 2]],
  7: [['U', 3, 6], ['R', 3, 6], ['L', 1, 2]],
}

// Alternate axes and favor widths used less often on that side. Bring the
// least worked centers to U, R and L when changing the 3x3 hold.
function makeEasyTurns(n: 3 | 5 | 7, count: number, hold: string, random: () => number, attempt: number) {
  const startHold = hold
  const moves: string[] = []
  const used: Record<string, number> = {}
  // On big cubes the wider turns already carry the centers around.
  const blocks = n === 3 ? 3 : 1
  let last = -1
  // A 3x3 Learn shuffle must work all three axes. Pick the two regrips as a
  // pair so the final yellow-up hold cannot leave an axis untouched.
  const candidates = n === 3 ? rotations.flatMap(first => {
    const middle = rotated(hold, first)
    const endings = rotations.filter(second => {
      const end = rotated(middle, second)
      const axes = new Set([hold, middle, end].flatMap(h =>
        ['U', 'R', 'L'].map(f => axis(byCenter(h, f)))))
      return end[0] === 'D' && axes.size === 3
    })
    const faceCount = (ending: string) => new Set([hold, middle, rotated(middle, ending)]
      .flatMap(h => ['U', 'R', 'L'].map(f => byCenter(h, f)))).size
    const mostFaces = Math.max(0, ...endings.map(faceCount))
    const bestEndings = endings.filter(ending => faceCount(ending) === mostFaces)
    return bestEndings.length ? [{ first, middle, endings: bestEndings, faceCount: mostFaces }] : []
  }) : []
  const bestFaceCount = Math.max(0, ...candidates.map(plan => plan.faceCount))
  const plans = candidates.filter(plan => plan.faceCount === bestFaceCount)
  for (let b = 0; b < blocks; b++) {
    if (b) {
      let best = '', low = Infinity
      const choices = n === 3 && b === 1
        ? plans.map(plan => plan.first)
        : n === 3
          ? plans.filter(plan => plan.middle === hold).flatMap(plan => plan.endings)
          : rotations
      for (const move of choices) {
        const next = rotated(hold, move)
        // The cross lesson begins with yellow up.
        if (n === 3 && b === blocks - 1 && next[0] !== 'D') continue
        const cost = (used[next[0]] ?? 0) + (used[byCenter(next, 'R')] ?? 0) +
          (used[byCenter(next, 'L')] ?? 0) * 0.6 + random()
        if (cost < low) { low = cost; best = move }
      }
      moves.push(best)
      hold = rotated(hold, best)
    }
    const end = Math.round(count * (b + 1) / blocks)
    for (let i = Math.round(count * b / blocks); i < end; i++) {
      const choices = comfortable[n].filter(([f]) => axis(byCenter(hold, f)) !== last)
      let pick = random() * choices.reduce((sum, [, weight]) => sum + weight, 0)
      const [side, , widest] = choices.find(([, weight]) => (pick -= weight) < 0)!
      const face = byCenter(hold, side)
      let turn = '', low = Infinity
      for (let width = 1; width <= widest; width++) {
        const key = wide(face, width)
        const cost = (used[':' + key] ?? 0) + random() * 1.5
        if (cost < low) { low = cost; turn = key }
      }
      used[':' + turn] = (used[':' + turn] ?? 0) + 1
      used[face] = (used[face] ?? 0) + 1
      const shown = turn.replace(face, side) + ['', "'", '2'][Math.floor(random() * 3)]
      moves.push(shown)
      hold = afterHold(n, hold, shown)
      last = axis(face)
    }
  }
  if (n === 3) {
    let current = startHold
    const turned = new Set<string>()
    const axes = [0, 0, 0]
    let rotationCount = 0
    for (const move of moves) {
      if (rotation(move)) { current = rotated(current, move); rotationCount++ }
      else {
        const face = byCenter(current, move)[0]
        turned.add(face)
        axes[axis(face)]++
        current = afterHold(n, current, move)
      }
    }
    if ((turned.size < 5 || current[0] !== 'D' || rotationCount !== 2 || axes.some(total => total < 4)) && attempt < 20)
      return makeEasyTurns(n, count, startHold, random, attempt + 1)
  }
  return moves
}

export function easyTurns(n: 3 | 5 | 7, count: number, hold = 'UF', random = Math.random) {
  return makeEasyTurns(n, count, hold, random, 0)
}

export const layersOnly = (moves: string[]) => moves.filter(m => !rotation(m))

// Reuse the lesson's sticker permutations across attempts. Applying all
// layers at once saves allocating a cube per quarter-turn of every layer.
function shuffled(state: string, n: 5 | 7, moves: string[]) {
  let tiles = [...state], next = tiles.slice()
  for (const move of moves) {
    const to = goes(n, move)
    for (let i = 0; i < tiles.length; i++) next[to[i]] = tiles[i]
    const before = tiles
    tiles = next
    next = before
  }
  return tiles.join('')
}

// Compare adjacent widths as Live does, aligned by the fixed middles.
// At least one visible side must distinguish the turn, even if the camera
// can't tell how the learner rolled that side.
function ambiguous(start: string, n: 5 | 7, moves: string[]) {
  let before = start
  for (const move of moves) {
    const after = turnBig(before, move)
    const neighbors = slips(n, move).filter(s => s.kind === 'more' || s.kind === 'fewer')
      .map(s => steady(turnBig(before, s.move), after))
    const sameHold = steady(before, after)
    if (![...'BLRU'].some(f => checkable(f, sameHold, after, neighbors))) return true
    before = after
  }
  return false
}

// The usual number of turns after which a solved cube is well mixed. Try many
// sequences until one is as mixed as a typical random cube, or else take the
// best. Make them longer if even that isn't good enough.
const enough = { 5: 30, 7: 50 }
const tries = 150
const patience = 200 // milliseconds, for slow phones
export function shuffleBig(state: string, n: 5 | 7, random = Math.random, hold = 'UF', time = patience) {
  const start = inHold(state, hold)
  for (let count = enough[n]; ; count += 5) {
    const end = performance.now() + time
    let best = { moves: [] as string[], target: state, off: Infinity }
    // If no clear sequence fits the time budget, Live can ask for another side.
    let fallback: typeof best | undefined
    for (let i = 0; i < tries && best.off && (i < 10 || performance.now() < end); i++) {
      // A different angle on just one or two turns can break the last stripes.
      const refine = best.moves.length > 0 && i >= 8 && i % 4 !== 0
      const moves = refine ? best.moves.slice() : easyTurns(n, count, hold, random)
      if (refine) {
        for (let j = 0; j <= i % 3; j++) {
          const k = Math.floor(random() * moves.length)
          if (!rotation(moves[k])) moves[k] = moves[k].replace(/['2]$/, '') + ['', "'", '2'][Math.floor(random() * 3)]
        }
      }
      const target = shuffled(start, n, moves)
      const off = shortfall(target, n)
      if (off >= best.off) continue
      if (gradeBig(target, n).grade === 'well' && ambiguous(start, n, moves)) {
        if (!fallback || off < fallback.off) fallback = { moves, target, off }
      } else best = { moves, target, off }
    }
    const chosen = best.moves.length && gradeBig(best.target, n).grade === 'well' ? best : fallback
    if (chosen) return { moves: byCenters(n, hold, chosen.moves).join(' '), target: steady(chosen.target, state) }
  }
}
