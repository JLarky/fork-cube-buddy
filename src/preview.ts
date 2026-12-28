import { side } from './engine'
import { COLORS } from './palette'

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
