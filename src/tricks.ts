import './tricks.css'
import { type Engine, type Trick } from './engine'
import { pieceLocation } from './cube'
import { stageName, trickLesson, inverse, instruction, localMove, type Turn } from './lessons'
import { trickTitle, trickInfo } from './trick-copy'
import { btn, colorName, dot, icon, next, t, tool, turnWords } from './ui'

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

function setupLength(trick: Trick) {
  // In Make room, moving the gap and putting it back belong together.
  if (trick.id === 'make_room') return 0
  if (trick.id === 'twists') return Number(trick.moves.startsWith('U') || !!trick.setup)
  return Number(!!trick.setup)
}

export function activeTrick({ guided, step, total }: Turn) {
  if (!guided) return ''
  // Only count separate setup moves as preparation. The guided insert has
  // already combined its setup with its first slide.
  const skip = guided.goal === 'middle_edge' ? 0 : setupLength(guided)
  const progress = step <= skip ? t('Setup', 'Vorbereitung') : `${step - skip}/${total - skip}`
  return `<button class="active-trick" data-action="explain-guided" title="${t('Explain trick', 'Trick erklären')}">
    ${icon('BookOpen', 18)}${trickTitle(guided.id)}<b>${progress}</b></button>`
}

// Build the example from the start of the lesson, not the current turn.
// A setup brings the piece into view but isn't part of the memorized move.
export function trickExample(engine: Engine, start: string, trick: Trick, step: number) {
  const sequence = trickLesson(trick).moves.split(' ')
  const skip = setupLength(trick)
  // Show one complete four-turn repeat, not a scramble-specific list of
  // every twist and every intervening top turn.
  const moves = sequence.slice(skip, trick.id === 'twists' ? skip + 4 : undefined)
  const before = sequence.slice(0, skip + Math.max(0, step - 1))
  const state = before.length ? engine.apply(start, before.join(' ')) : start
  const move = moves[step - 1]
  const local = moves.map((m) => localMove(m, trick))
  const setup = skip ? instruction(localMove(sequence[0], trick)) : ''
  return { state, move, local, setup }
}

export function trickGuide(
  trick: Trick,
  step: number,
  example: ReturnType<typeof trickExample>,
  guided = false,
  close = btn('close-example', t('Back to my cube', 'Zurück zu meinem Würfel'), 'RotateCcw', 'link'),
) {
  const { why, spot, how, nameNote } = trickInfo(trick)
  const { local, setup } = example
  const repeat = trick.id === 'twists'
  const end = step > local.length
  const label = !step
    ? t('Starting position', 'Startposition')
    : end
      ? repeat
        ? t('One repeat. Keep going!', 'Eine Runde. Mach weiter!')
        : t('After the trick', 'Nach dem Trick')
      : instruction(local[step - 1])
  const buttons = local
    .map(
      (m, i) =>
        `<button data-action="example-${i + 1}" aria-label="${i + 1}. ${instruction(m)}" aria-current="${step === i + 1 ? 'step' : 'false'}"><code>${m}</code></button>`,
    )
    .join('')
  return `<div class="trick-example">
        <div class="stage"><div id="model"></div></div>
        <div class="example-controls">
          ${tool(`example-${step - 1}`, t('Previous example turn', 'Voriger Beispielzug'), 'ArrowLeft', !step)}
          <div aria-live="polite"><small>${t('Just watch', 'Nur zuschauen')}${example.move ? ` · ${step}/${local.length}` : ''}</small>${turnWords(label)}</div>
          ${tool(`example-${end ? 0 : step + 1}`, end ? t('Watch again', 'Nochmal ansehen') : t('Next example turn', 'Nächster Beispielzug'), end ? 'RotateCcw' : 'ArrowRight')}
        </div>
        <div class="example-moves">${buttons}</div>
      </div>
      <div class="instructions">
        <h2>${trickTitle(trick.id)}</h2>
        ${guided && trick.hold !== 'UF' ? `<p class="example-grip">${t('I turned the cube to show the trick. Keep yours still!', 'Für den Trick habe ich den Würfel anders gehalten. Lass deinen so, wie er ist!')}</p>` : ''}
        ${holdLabel(trick.hold)}
        <div class="reason"><h3>${t('Why this trick?', 'Warum dieser Trick?')}</h3><p>${turnWords(why)}</p></div>
        <div><h3>${t('How to spot it', 'So erkennst du ihn')}</h3><p>${turnWords(spot)}</p></div>
        ${nameNote ? `<p class="name-note">${turnWords(nameNote)}</p>` : ''}
        <div><h3>${t('How it goes', 'So geht’s')}</h3><p>${turnWords(how)}</p></div>
        ${
          guided && trick.goal === 'middle_edge'
            ? `<p class="example-setup">${t('Here you see the whole insert. In your solve, the setup and the first slide can combine into one turn or cancel out.', 'Hier siehst du das ganze Auto. In der Anleitung können Vorbereitung und erstes Schieben zu einem Zug werden oder sich aufheben.')}</p>`
            : setup
              ? `<p class="example-setup"><b>${t('Setup for this cube', 'Vorbereitung für diesen Würfel')}:</b> ${turnWords(setup)} ${t('The example starts after this turn.', 'Das Beispiel startet nach diesem Zug.')}</p>`
              : ''
        }
        ${close}
      </div>`
}

const colors = (piece: string) =>
  `<span class="piece-colors" aria-label="${[...piece].map(colorName).join(' + ')}">${[...piece].map(dot).join('')}</span>`
const unique = (values: string[]) => [...new Set(values)]

// A picker never owns the playhead. Filtering, inspecting a different hold
// and previewing an outcome must all leave the saved route untouched.
export class TrickPicker {
  parent?: TrickPicker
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

  get page() {
    if (this.result) return 'outcome'
    if (this.selected) return 'trick'
    if (this.family) return 'pieces'
    if (this.target) return 'piece'
    return this.goal === undefined ? 'tricks' : 'achievement'
  }

  // Options and tricks never mutate, only the current selection does.
  snapshot(): TrickPicker {
    return Object.assign(Object.create(TrickPicker.prototype), this)
  }

  private get matching() {
    return this.options.filter(
      (o) =>
        (this.goal === undefined || o.stage === this.goal) &&
        (!this.family || o.id === this.family) &&
        (!this.target || o.pieces.includes(this.target)),
    )
  }

  // A child can inspect the move before deciding which piece to use.
  get example() {
    return this.selected ?? (this.family ? this.matching[0] : undefined)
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
    const parent = this.snapshot()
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
      this.selected = { ...this.previous, id: 'undo', moves, setup: '', finishes: false, loses: [] }
    } else if (action === 'all-tricks') {
      this.goal = this.target = this.family = this.selected = undefined
      this.rethink = !this.options.length
      this.result = false
    } else return false
    if (action !== 'outcome') this.parent = this.root ? undefined : parent
    return true
  }

  render(independent: boolean) {
    const selected = this.selected
    const explain = btn('why', t('Explain trick', 'Trick erklären'), 'BookOpen', 'link')
    if (this.rethink)
      return `<h2>${t('Let’s rethink!', 'Neuer Plan!')}</h2>
      <p>${t('I don’t know how to finish with these tricks. Let’s find another way from here.', 'Mit diesen Tricks komme ich nicht weiter. Suchen wir einen anderen Weg!')}</p>
      ${next('guided', t('Make a new plan', 'Neuen Plan machen'))}`
    if (selected) {
      const n = trickLesson(selected).moves.split(' ').length
      const warning = selected.loses.map(achievement).join(', ')
      return `<span class="goal">${selected.pieces.map(colors).join('')} ${trickTitle(selected.id)}</span>
        <h2>${this.result ? t('After the trick', 'Nach dem Trick') : t('Hold it like this', 'Halte ihn so')}</h2>
        ${holdLabel(selected.hold)}
        <p>${this.result ? t('Just look. Don’t turn yet!', 'Nur schauen. Noch nicht drehen!') : turnWords(trickInfo(selected).why)}</p>
        ${warning ? `<p class="reason">${t('We’ll need to fix this again:', 'Das müssen wir danach wieder richten:')} ${warning}</p>` : ''}
        ${
          this.result
            ? next('outcome', t('Back to my cube', 'Zurück zu meinem Würfel'))
            : `<div class="picker-tools">${next('begin-trick', t('Step by step', 'Schritt für Schritt'))}${!independent || selected.id === 'undo' ? '' : btn('own-trick', t('I know it!', 'Kann ich schon!'), 'Lightbulb', 'link')}</div>
        <div class="picker-tools">${explain}
        ${btn('outcome', t(`See the result · ${n} ${n === 1 ? 'turn' : 'turns'}`, `Ergebnis ansehen · ${n} ${n === 1 ? 'Zug' : 'Züge'}`), 'CirclePlay', 'link')}</div>`
        }`
    }
    const matches = this.matching
    if (this.family) {
      return `<span class="goal">${trickTitle(this.family)}</span>
        <h2>${t('Pick a piece', 'Wähle einen Stein')}</h2>
        <p>${t('Drag to look around. Tap a marked piece or pick its colors here.', 'Dreh den Würfel zum Anschauen. Tippe auf einen markierten Stein oder wähle hier seine Farben.')}</p>
        <div class="target-list">${this.selectable!.map((p) => `<button class="btn" data-action="piece-${p}" aria-label="${[...p].map(colorName).join(' + ')}">${colors(p)}</button>`).join('')}</div>${explain}`
    }
    const groups = unique(matches.map((o) => o.id))
    const cards = groups
      .map((id) => {
        const variants = matches.filter((o) => o.id === id)
        const parts = unique(variants.flatMap((o) => o.pieces))
        const recommended = matches[0] === variants[0]
        return `<button class="btn trick-card" data-action="family-${id}">
        <span>${trickTitle(id)}${recommended ? `<b title="${t('My pick', 'Mein Tipp')}">★</b>` : ''}
        <small>${trickInfo(variants[0]).purpose}</small></span>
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
      ${this.previous && this.previous.id !== 'undo' ? btn('undo-trick', t('Undo trick', 'Trick zurück'), 'Undo2', 'link') : ''}</div>`
      }`
  }
}
