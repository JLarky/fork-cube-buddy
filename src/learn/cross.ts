import type { CubeOptions, Mark } from '../cube'
import { COLORS } from '../palette'
import { btn, colorName, icon, next } from '../ui'

// The first lesson: find the white center and the four white edges. Pieces
// are named by their colors in the order the 3D cube reports them.
export const pieces = ['U', 'FU', 'RU', 'BU', 'LU']
const name = (piece: string) => [...piece].reverse().map((c) => colorName(c).toLowerCase()).join(' and ')

export class FindCross {
  readonly back = 'learn'
  private note = ''
  private hint?: string
  private face?: string // turn the cube to this piece, once

  constructor(
    private found: string[],
    private changed: (found: string[]) => void,
    private leave: () => void,
  ) {
    this.found = pieces.filter((p) => found.includes(p))
  }
  private get done() {
    return this.found.length === pieces.length
  }

  action(action: string) {
    if (action === 'cross-next') return this.leave()
    if (action === 'cross-clear') {
      this.found = []
      this.hint = undefined
      this.note = ''
      this.changed(this.found)
    }
    if (action !== 'cross-show') return
    // Asking again takes the piece we just showed, then shows the next one.
    if (this.hint) this.found = [...this.found, this.hint]
    this.hint = this.face = pieces.find((p) => !this.found.includes(p))
    this.note = this.hint ? 'Here is one! Tap it.' : ''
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
    if (pieces.includes(piece)) return ''
    const center = !this.found.includes('U')
    const edges = this.found.length < (center ? 4 : 5)
    if (piece.length === 1)
      return center
        ? `That’s the ${name(piece)} center. We need the white one.`
        : 'That’s a center, it has one color. Edges have two.'
    if (piece.length === 3)
      return `That’s a corner, it has three colors. ${edges ? 'Edges have two.' : 'The white center has one.'}`
    return `That edge is ${name(piece)}. ${edges ? 'We need one with white.' : 'Only the white center is missing.'}`
  }

  render(above: string) {
    const slots = pieces.map((piece) => {
      const found = this.found.includes(piece)
      const label = `${name(piece)}${found ? ', found' : ''}`
      return `<li class="${found ? 'found' : ''}" aria-label="${label}">
        ${[...piece].reverse().map((c) => `<i style="--c:${COLORS[c]}"></i>`).join('')}${found ? icon('Check', 18) : ''}</li>`
    })
    return `<h2>${this.done ? 'You found them all!' : 'Find five pieces'}</h2>
      <p>${this.done ? 'These five make the white cross.' : 'Find these 5 pieces on your cube, then tap them here.'}</p>
      <ol class="slots">${slots.join('')}</ol>
      ${above}<div class="stage"><div id="model"></div></div>
      <p class="note" role="status">${this.note}</p>
      ${this.done ? next('cross-next') : btn('cross-show', 'Show me one', 'Lightbulb')}
      ${this.found.length ? btn('cross-clear', 'Clear', 'RotateCcw', 'link') : ''}`
  }
  options(): CubeOptions {
    const marks: Mark[] = this.found.map((piece) => ({ piece }))
    if (this.hint) marks.push({ piece: this.hint, tone: 'arm' })
    const face = this.face
    this.face = undefined
    return { marks, face, only: this.done ? pieces : undefined, onTap: (piece) => this.tap(piece) }
  }
}
