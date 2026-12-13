import './patterns.css'
import { side, solved, type Engine } from './engine'
import { lines } from './lines'
import { COLORS } from './palette'
import { back, btn, t } from './ui'

// From solved, shortest recipe first. Only outer turns, so the centers stay put.
export const patterns = [
  { id: 'stripes', name: () => t('Stripes', 'Streifen'), moves: 'L2 R2' },
  { id: 'checkerboard', name: () => t('Checkerboard', 'Schachbrett'), moves: 'R2 L2 U2 D2 F2 B2' },
  { id: 'plusMinus', name: () => 'Plus / Minus', moves: 'U2 R2 L2 U2 R2 L2' },
  { id: 'spots', name: () => t('Six spots', 'Sechs Punkte'), moves: "U D' R L' F B' U D'" },
  { id: 'hi', name: () => t('Hi all around', 'Hi rundherum'), moves: 'U2 R2 F2 U2 D2 F2 L2 U2' },
  { id: 'tetris', name: () => 'Tetris', moves: "L R F B U' D' L' R'" },
  {
    id: 'anaconda',
    name: () => t('Anaconda', 'Anakonda'),
    moves: "L U B' U' R L' B R' F B' D R D' F'",
  },
  {
    id: 'cube',
    name: () => t('Cube in a cube', 'Würfel im Würfel'),
    moves: "F L F U' R U F2 L2 U' L' B D' B' L2 U",
  },
  {
    id: 'crosses',
    name: () => t('Crosses', 'Kreuze'),
    moves: "R2 L' D F2 R' D' R' L U' D R D B2 R' U D2",
  },
  {
    id: 'tripleCube',
    name: () => t('Triple cube', 'Dreifachwürfel'),
    moves: "U' L' U' F' R2 B' R F U B2 U B' L U' F U R F'",
  },
  {
    id: 'giftBox',
    name: () => t('Gift box', 'Geschenkpaket'),
    moves: "U B2 R2 B2 L2 F2 R2 D' F2 L2 B F' L F2 D U' R2 F' L' R'",
  },
  {
    id: 'superflip',
    name: () => 'Superflip',
    moves: "U R2 F B R B2 R U2 L B2 R U' D' R2 F R' L B2 U2 F2",
  },
] as const

export function preview(state: string) {
  // Project each face's row-major 60 × 60 square onto the three isometric axes.
  const face = (f: string, matrix: string) =>
    `<g transform="matrix(${matrix})">${[...side(state, f)]
      .map((c, i) => {
        const x = 20 * (i % 3) + 1
        const y = 20 * Math.floor(i / 3) + 1
        return `<rect x="${x}" y="${y}" width="18" height="18" rx="3" fill="${COLORS[c]}"/>`
      })
      .join('')}</g>`
  return `<svg viewBox="0 0 112 130" aria-hidden="true">
    <path d="M56 5 108 35V95L56 125 4 95V35Z" fill="#1b2c47" stroke="#1b2c47" stroke-width="4" stroke-linejoin="round"/>
    ${face('U', '.866 .5 -.866 .5 56 5')}
    ${face('F', '.866 .5 0 1 4 35')}
    ${face('R', '.866 -.5 0 1 56 65')}
  </svg>`
}

export function picker(engine: Engine, source: 'solved' | 'pattern' | 'scanned'): string {
  const scanned = source === 'scanned'
  const undo = source === 'pattern'
  const [en, de] = lines[source]
  const hint = t(en, de)
  const scan = scanned ? t('Scan again', 'Neu scannen') : t('Scan my cube', 'Würfel scannen')
  const tabs = `<div class="pattern-modes" role="group" aria-label="${t('What do you want to do?', 'Was möchtest du tun?')}">
    <button data-action="patterns-solved" aria-pressed="${!undo}">${t('Make a pattern', 'Muster bauen')}</button>
    <button data-action="patterns-pattern" aria-pressed="${undo}">${t('Undo a pattern', 'Muster lösen')}</button>
  </div>`
  const cards = patterns.map(({ id, name, moves }) => {
    const count = scanned ? '' : `<small>${moves.split(' ').length} ${t('turns', 'Drehungen')}</small>`
    return `<button class="btn pattern-card" data-action="pattern-${id}">
      <span>${preview(engine.apply(solved, moves))}</span>${name()}${count}
    </button>`
  })
  return `<section class="work patterns">
    ${back('patterns-back')}
    ${undo ? '' : btn('patterns-scan', scan, 'Camera', 'link pattern-scan')}
    <h2>${t('Cube patterns', 'Würfelmuster')}
      <svg viewBox="0 0 50 50" fill="#ffbf23" aria-hidden="true">
        <path d="M18 5Q21 19 32 21Q36 22 32 24Q21 26 18 40Q17 44 15 40Q13 26 2 24Q-2 22 2 21Q13 19 15 5Q17 1 18 5Z"/>
        <path d="M41 25Q42 33 49 35Q51 36 49 37Q42 38 41 46Q40 49 39 46Q37 38 31 37Q28 36 31 35Q37 33 39 25Q40 23 41 25Z"/>
      </svg>
    </h2>
    ${scanned ? '' : tabs}
    <p>${hint}</p>
    <div class="pattern-grid">${cards.join('')}</div>
  </section>`
}
