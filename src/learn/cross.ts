import type { CubeOptions, Mark } from '../cube'
import { COLORS } from '../palette'
import { btn, colorName, icon, next } from '../ui'

// The first lesson: find the white center and the four white edges. Pieces
// are named by their colors in the order the 3D cube reports them.
const pieces = ['U', 'FU', 'RU', 'BU', 'LU']
const name = (piece: string) => [...piece].reverse().map((c) => colorName(c).toLowerCase()).join(' and ')

export class FindCross {
  private note = ''
  private hint?: string
  private face?: string // turn the cube to this piece, once

  constructor(
    private found: string[],
    private changed: (found: string[]) => void,
  ) {
    this.found = pieces.filter((p) => found.includes(p))
  }
  private get done() {
    return this.found.length === pieces.length
  }

  action(action: string) {
    if (action !== 'cross-show') return
    this.hint = this.face = pieces.find((p) => !this.found.includes(p))
    this.note = 'Here is one! Tap it.'
    this.changed(this.found)
  }
  private tap(piece: string) {
    if (this.done) return
    this.note = this.wrong(piece)
    if (!this.note) {
      this.found = [...this.found, piece]
      this.hint = undefined
    }
    this.changed(this.found)
  }
  private wrong(piece: string) {
    if (this.found.includes(piece)) return 'You already found that one.'
    const white = piece.includes('U')
    if (!this.found.includes('U')) {
      if (piece === 'U') return ''
      if (piece.length === 1) return `That’s the ${name(piece)} center. We need the white one.`
      if (piece.length === 3) return 'That’s a corner, it has three colors. A center has one.'
      return white
        ? 'Good eye, that one comes next! First find the white center.'
        : 'That’s an edge, it has two colors. First find the white center.'
    }
    if (piece.length === 1) return 'That’s a center, it has one color. Edges have two.'
    if (piece.length === 3) return 'That’s a corner, it has three colors. Edges have two.'
    return white ? '' : `That edge is ${name(piece)}. We need one with white.`
  }

  render() {
    const slots = pieces.map((piece) => {
      const found = this.found.includes(piece)
      const label = `${name(piece)}${found ? ', found' : ''}`
      return `<li class="${found ? 'found' : ''}" aria-label="${label}">
        ${[...piece].reverse().map((c) => `<i style="--c:${COLORS[c]}"></i>`).join('')}${found ? icon('Check', 18) : ''}</li>`
    })
    return `<h2>${this.done ? 'You found them all!' : 'Find five pieces'}</h2>
      <p>${this.done ? 'These five make the white cross.' : 'Find these 5 pieces on your cube, then tap them here.'}</p>
      <ol class="slots">${slots.join('')}</ol>
      <div class="stage"><div id="model"></div></div>
      <p class="note" role="status">${this.note}</p>
      ${this.done ? next('cross-next') : btn('cross-show', 'Show me one', 'Lightbulb')}`
  }
  options(): CubeOptions {
    const marks: Mark[] = this.found.map((piece) => ({ piece }))
    if (this.hint) marks.push({ piece: this.hint, tone: 'arm' })
    const face = this.face
    this.face = undefined
    return { marks, face, only: this.done ? pieces : undefined, onTap: (piece) => this.tap(piece) }
  }
}
