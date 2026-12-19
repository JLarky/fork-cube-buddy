import './patterns.css'
import { side, type Engine } from './engine'
import { lines } from './lines'
import { COLORS } from './palette'
import { back, btn, t } from './ui'
import { small, solvedCube } from './size'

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

// Only U, R and F, so the corner at DBL stays put. A 2x2 has no centers:
// 3x3 recipes like L2 R2 just turn the whole cube.
// Few, but each with one clear idea on every side. Patterns that look
// like a scramble from most angles (confetti, kaleidoscope) didn't make it.
export const patterns2 = [
  { id: 'stripes', name: () => t('Stripes', 'Streifen'), moves: 'U2 R2' },
  { id: 'checkerboard', name: () => t('Checkerboard', 'Schachbrett'), moves: 'U2 R2 U2 F2' },
  { id: 'spots', name: () => t('Six spots', 'Sechs Punkte'), moves: "U R2 U R2 U2 F2 U R2 U' R2" },
  // Two opposite corners turned in place: the cube looks broken.
  { id: 'twist', name: () => t('Twisted corners', 'Verdrehte Ecken'), moves: "U F2 U' R2 U F' U2 F R2 F'" },
] as const

export const currentPatterns = (): readonly { id: string; name: () => string; moves: string }[] =>
  small() ? patterns2 : patterns
export const findPattern = (id?: string) => currentPatterns().find((p) => p.id === id)

export function preview(state: string) {
  // Project each face's row-major 60 × 60 square onto the three isometric axes.
  const face = (f: string, matrix: string) =>
    `<g transform="matrix(${matrix})">${[...side(state, f)]
      .map((c, i, all) => {
        const n = Math.sqrt(all.length)
        const gap = n > 3 ? 1.4 : 2
        const cell = 60 / n
        const x = cell * (i % n) + gap / 2
        const y = cell * Math.floor(i / n) + gap / 2
        return `<rect x="${x}" y="${y}" width="${cell - gap}" height="${cell - gap}" rx="${{ 2: 4, 3: 3, 5: 2 }[n] ?? 1.4}" fill="${COLORS[c]}"/>`
      })
      .join('')}</g>`
  return `<svg viewBox="0 0 112 130" aria-hidden="true">
    <path d="M56 5 108 35V95L56 125 4 95V35Z" fill="#0b0b0c" stroke="#0b0b0c" stroke-width="4" stroke-linejoin="round"/>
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
  const cards = currentPatterns().map(({ id, name, moves }) => {
    const count = scanned ? '' : `<small>${moves.split(' ').length} ${t('turns', 'Drehungen')}</small>`
    return `<button class="btn pattern-card" data-action="pattern-${id}">
      <span>${preview(engine.apply(solvedCube(), moves))}</span>${name()}${count}
    </button>`
  })
  return `<section class="work patterns">
    ${back('patterns-back')}
    ${undo ? '' : btn('patterns-scan', scan, 'Camera', 'link pattern-scan')}
    <h2>${t('Cube patterns', 'Würfelmuster')}</h2>
    ${scanned ? '' : tabs}
    <p>${hint}</p>
    <div class="pattern-grid">${cards.join('')}</div>
  </section>`
}
