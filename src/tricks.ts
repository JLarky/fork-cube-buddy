import './tricks.css'
import { type Engine, type Trick } from './engine'
import { pieceLocation } from './cube'
import { stageName, trickLesson, inverse } from './lessons'
import { clue, trickTitle, trickHint } from './trick-copy'
import { btn, colorName, dot, icon, next, t } from './ui'

export function achievement(i: number) {
  const d = colorName('D')
  if (i === 6) return t(`${d} face`, `Fläche in ${d}`)
  if (i === 5) return t('Corner positions', 'Eckplätze')
  return stageName(i)
}

export function holdLabel(hold: string) {
  const [up, front] = hold
  return `<div class="orientation"><div>${dot(up)}${t(`${colorName(up)} on top`, `${colorName(up)} oben`)}</div>
    <div>${dot(front)}${t(`${colorName(front)} in front`, `${colorName(front)} vorne`)}</div></div>`
}

const colors = (piece: string) =>
  `<span class="piece-colors" aria-label="${[...piece].map(colorName).join(' + ')}">${[...piece].map(dot).join('')}</span>`
const unique = (values: string[]) => [...new Set(values)]

// A picker never owns the playhead. Filtering, inspecting a different hold
// and previewing an outcome must all leave the saved route untouched.
export class TrickPicker {
  readonly done: boolean[]
  readonly options: Trick[]
  private family?: string
  goal?: number
  private target?: string
  selected?: Trick
  result = false
  rethink = false

  constructor(
    engine: Engine,
    private state: string,
    readonly previous?: Trick,
  ) {
    const { done, options } = engine.tricks(state)
    this.done = done
    this.options = options
    this.rethink = !options.length
  }

  private get matching() {
    return this.options.filter(
      (o) =>
        (this.goal === undefined || o.stage === this.goal) &&
        (!this.family || o.id === this.family) &&
        (!this.target || o.pieces.includes(this.target)),
    )
  }

  get selectable() {
    if (this.selected || this.rethink) return
    if (this.target) return [this.target]
    const pieces = unique(this.matching.flatMap((o) => o.pieces))
    return pieces.length ? pieces : undefined
  }

  get root() {
    return !this.target && !this.family && !this.selected && !this.rethink && this.goal === undefined
  }

  get orientation() {
    if (this.selected) return this.selected.hold
    const hold = this.matching[0]?.hold ?? 'UF'
    if (!this.family || !this.selectable) return hold
    // Bring a candidate into view even when it's hidden on the far side.
    // The following hold screen, not this inspection view, sets the grip.
    const location = pieceLocation(this.state, this.selectable[0])
    const front = [...location].find((f) => 'FRBL'.includes(f))!
    return hold[0] === 'D' || hold[0] === 'U' ? hold[0] + front : hold
  }

  private select(trick: Trick) {
    const piece = this.target
    this.selected = piece ? { ...trick, pieces: [piece, ...trick.pieces.filter((p) => p !== piece)] } : trick
  }

  pick(action: string) {
    if (action.startsWith('aim-')) {
      this.goal = Number(action.slice(4))
    } else if (action.startsWith('family-')) {
      this.family = action.slice(7)
      // A single last-layer pattern is one operation on a set of pieces.
      const matches = this.matching
      if (this.target || !this.selectable || (matches.length === 1 && matches[0].stage >= 3))
        this.select(matches[0])
    } else if (action.startsWith('piece-')) {
      this.target = action.slice(6)
      if (this.family || this.matching.length === 1) this.select(this.matching[0])
    } else if (action === 'recommend') this.select(this.matching[0])
    else if (action === 'outcome') this.result = !this.result
    else if (action === 'undo-trick' && this.previous) {
      const moves = inverse([this.previous.setup, this.previous.moves].filter(Boolean).join(' '))
      this.selected = { ...this.previous, id: 'undo', moves, setup: '', loses: [] }
    } else if (action === 'all-tricks') {
      this.goal = this.target = this.family = this.selected = undefined
      this.rethink = !this.options.length
      this.result = false
    } else return false
    return true
  }

  render(check: string) {
    const selected = this.selected
    if (this.rethink)
      return `<h2>${t('Let’s rethink!', 'Neuer Plan!')}</h2>
      <p>${t('I don’t know how to finish with these tricks. Let’s find another way from here.', 'Mit diesen Tricks komme ich nicht weiter. Suchen wir einen anderen Weg!')}</p>
      ${next('guided', t('Make a new plan', 'Neuen Plan machen'))}${check}`
    if (selected) {
      const n = trickLesson(selected).moves.split(' ').length
      const warning = selected.loses.map(achievement).join(', ')
      return `<span class="goal">${selected.pieces.map(colors).join('')} ${trickTitle(selected.id)}</span>
        <h2>${this.result ? t('After the trick', 'Nach dem Trick') : t('Hold it like this', 'Halte ihn so')}</h2>
        ${holdLabel(selected.hold)}
        <p>${this.result ? t('Just look. Don’t turn yet!', 'Nur schauen. Noch nicht drehen!') : trickHint(selected)}</p>
        ${warning ? `<p class="reason">${t('We’ll need to fix this again:', 'Das müssen wir danach wieder richten:')} ${warning}</p>` : ''}
        ${
          this.result
            ? next('outcome', t('Back to my cube', 'Zurück zu meinem Würfel'))
            : `<div class="picker-tools">${next('begin-trick', t('Step by step', 'Schritt für Schritt'))}${!check || selected.id === 'undo' ? '' : btn('own-trick', t('I know it!', 'Kann ich schon!'), 'Lightbulb', 'link')}</div>
        ${btn('outcome', t(`See the result · ${n} ${n === 1 ? 'turn' : 'turns'}`, `Ergebnis ansehen · ${n} ${n === 1 ? 'Zug' : 'Züge'}`), 'CirclePlay', 'link')}`
        }`
    }
    const matches = this.matching
    if (this.family) {
      return `<span class="goal">${trickTitle(this.family)}</span>
        <h2>${t('Pick a piece', 'Wähle einen Stein')}</h2>
        <p>${t('Drag to look around. Tap a marked piece or pick its colors here.', 'Dreh den Würfel zum Anschauen. Tippe auf einen markierten Stein oder wähle hier seine Farben.')}</p>
        <div class="target-list">${this.selectable!.map((p) => `<button class="btn" data-action="piece-${p}" aria-label="${[...p].map(colorName).join(' + ')}">${colors(p)}</button>`).join('')}</div>`
    }
    const groups = unique(matches.map((o) => o.id))
    const cards = groups
      .map((id) => {
        const variants = matches.filter((o) => o.id === id)
        const parts = unique(variants.flatMap((o) => o.pieces))
        const recommended = matches[0] === variants[0]
        return `<button class="btn trick-card" data-action="family-${id}">
        <span>${trickTitle(id)}${recommended ? `<b title="${t('My pick', 'Mein Tipp')}">★</b>` : ''}
        <small>${clue(id) ?? achievement(variants[0].stage)}</small></span>
        ${parts.length ? `<span class="card-pieces">${parts.slice(0, 4).map(colors).join('')}</span>` : ''}${icon('ArrowRight', 18)}</button>`
      })
      .join('')
    return `<h2>${this.goal !== undefined ? achievement(this.goal) : t('Pick a trick', 'Wähle einen Trick')}</h2>
      ${this.target ? colors(this.target) : this.selectable ? `<p>${t('Or tap a marked piece on the cube.', 'Oder tippe auf einen markierten Stein.')}</p>` : ''}
      <div class="trick-cards">${cards}</div>
      ${
        this.target
          ? ''
          : `<div class="picker-tools">${btn('recommend', t('Show me', 'Zeig’s mir'), 'Lightbulb', 'link')}
      ${this.previous && this.previous.id !== 'undo' ? btn('undo-trick', t('Undo trick', 'Trick zurück'), 'Undo2', 'link') : ''}${check}</div>`
      }`
  }
}
