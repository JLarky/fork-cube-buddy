import { solved, type Engine } from './engine'
import { lines } from './lines'
import { preview } from './patterns'
import { back, btn, t } from './ui'

// The short challenges deliberately build on one another. Keep the two
// original demos reproducible with a real cube, including the bigger mix.
export const drills = [
  { name: () => t('The stripe', 'Der Streifen'), moves: 'R', hint: 'hintOne' },
  { name: () => t('Top row', 'Obere Reihe'), moves: 'R U', hint: 'hintTwo' },
  { name: () => t('Missing corner', 'Fehlende Ecke'), moves: "R' D R", hint: 'hintCorner' },
  { name: () => t('Four-turn trick', 'Vierertrick'), moves: "R U R' U'", hint: 'hintLoop' },
  { name: () => t('Broken cross', 'Kaputtes Kreuz'), moves: "R' D R U F", hint: 'hintFive' },
  { name: () => t('Big mix', 'Großer Mix'), moves: "R B' L U2 D F2 R U' L2 B D2", hint: 'hintMix' },
] as const
export type Drill = (typeof drills)[number]

export const shortDemo = drills[4].moves
export const longDemo = drills[5].moves

export function practicePicker(engine: Engine) {
  const cards = drills.map(({ name, moves }, i) => {
    const n = moves.split(' ').length
    return `<button class="btn pattern-card" data-action="drill-${i}">
      <span>${preview(engine.apply(solved, moves))}</span>${name()}
      <small>${n} ${n === 1 ? t('turn', 'Zug') : t('turns', 'Züge')}</small></button>`
  })
  return `<section class="work patterns">
    ${back('home')}${btn('demo', t('Watch a demo', 'Demo ansehen'), 'CirclePlay', 'link pattern-scan')}
    <h2>${t('Practice', 'Üben')}</h2>
    <p>${t(...lines.chooseDrill)}</p>
    <div class="pattern-grid">${cards.join('')}</div>
  </section>`
}
