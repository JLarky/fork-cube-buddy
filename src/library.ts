import './library.css'
import { faces, solved, type Engine } from './engine'
import { inverse, stageName } from './lessons'
import { preview } from './patterns'
import { trickInfo, trickTitle } from './trick-copy'
import { achievement, trickExample, trickGuide } from './tricks'
import { back, btn, icon, t } from './ui'

// Mix a solved cube in the example grip. Usually just undo the sequence in
// TRICKS.md; for the three ejections we need to put a piece in a *wrong* slot.
const left = "L' U' L"
const right = "R U R'"
const insert = "U' L' U L U F U' F'"
const fish = "R U R' U R U2 R'"
const cycle = "U R U' L' U R' U' L"
const twist = "R' D' R D R' D' R D"
const cross = {
  line_up: "U'",
  lift: 'F2',
  crane: "R F R'",
  make_room: "U' F U",
  free_edge: "R' F'",
}
const mixes = {
  ...cross,
  burger_right: inverse(right),
  burger_left: inverse(left),
  burger_triple: inverse(`${right} U' ${right} U' ${right}`),
  tip_corner: inverse(`L' U2 L U ${left}`),
  free_corner: `${left} U ${left}`,
  car_right: inverse("U R U' R' U' F' U F"),
  car_left: inverse(insert),
  free_middle: `${insert} U2 ${insert}`,
  bar: inverse(`F ${right} U' F'`),
  bar_inverse: `F ${right} U' F'`,
  fish: inverse(fish),
  fish_mirror: inverse(`${left} U' L' U2 L`),
  align: "U'",
  edge_swap: inverse(`${fish} U`),
  lrrl: inverse("R' U R' U' R' U' R' U R U R' R'"),
  telephone: inverse("R U' R D2 R' U R D2 R2"),
  corner_cycle: inverse(cycle),
  corner_cycle_inverse: cycle,
  twists: inverse(`${twist} U ${twist} ${twist} U'`),
}

function catalogue(engine: Engine) {
  return Object.entries(mixes).map(([id, mix]) => {
    // Faces in local URFDLB order. Translate the turns for the engine, but
    // the stickers for the thumbnail, so both views show the same grip.
    const frame = Object.hasOwn(cross, id) ? faces : id === 'telephone' ? 'FRDBLU' : 'DLFURB'
    const translate = (s: string) => s.replace(/[URFDLB]/g, (c) => frame[faces.indexOf(c)])
    const start = engine.apply(solved, translate(mix))
    const trick = engine.tricks(start).options.find((o) => o.id === id && o.frame === frame)!
    const thumbnail = translate(engine.apply(solved, mix))
    // The final twists work on the last corners, not the fish pattern.
    const group = id === 'twists' ? 5 : trick.stage
    const layer = group < 2 ? 0 : group === 2 ? 1 : 2
    return { start, trick, thumbnail, group, layer }
  })
}

type Entry = ReturnType<typeof catalogue>[number]

function card({ trick, thumbnail }: Entry) {
  return `<button class="btn library-card" data-action="library-${trick.id}">
    ${preview(thumbnail)}
    <span>${trickTitle(trick.id)}<small>${trickInfo(trick).purpose}</small></span>
    ${icon('ArrowRight', 18)}
  </button>`
}

function shelf(group: number, entries: Entry[]) {
  const cards = entries.filter((entry) => entry.group === group).map(card)
  return `<section class="library-group">
    <h3>${group === 6 ? achievement(group) : stageName(group)}</h3>
    ${cards.join('')}
  </section>`
}

export class Library {
  private entries: Entry[]
  private layer: number
  private selected?: Entry
  private step = 0

  constructor(
    private engine: Engine,
    private exit: () => void,
    private redraw: () => void,
    id?: string,
  ) {
    this.entries = catalogue(engine)
    this.selected = this.entries.find((entry) => entry.trick.id === id)
    this.layer = this.selected?.layer ?? 0
  }

  snapshot(): Library {
    return Object.assign(Object.create(Library.prototype), this)
  }

  get page() {
    return this.selected ? `library/${this.selected.trick.id}` : 'library'
  }

  get example() {
    if (!this.selected) return
    const { start, trick } = this.selected
    const { state, move, local } = trickExample(this.engine, start, trick, this.step)
    // The full twist routine lists several corners. This example only
    // demonstrates one repeat on the upper front right corner in grip DF.
    const piece = trick.id === 'twists' ? 'DLF' : trick.pieces[0]
    return { state, move, hold: trick.hold, piece, local: local[this.step - 1] }
  }

  action(action: string) {
    if (action === 'library-back') return this.exit()
    if (action === 'close-example' && this.selected) {
      const id = this.selected.trick.id
      this.selected = undefined
      this.redraw()
      document.querySelector<HTMLElement>(`[data-action="library-${id}"]`)?.focus()
    } else if (action.startsWith('example-') && this.selected) {
      // Redrawing replaces all controls. Keep keyboard focus on the same
      // arrow (or the chosen move) so Enter can keep stepping through.
      const active = document.activeElement
      this.step = Number(action.slice(8))
      this.redraw()
      const focus = active?.closest('.example-moves')
        ? '.example-moves [aria-current="step"]'
        : this.step && active?.matches('.example-controls button:first-child')
          ? '.example-controls button:first-child'
          : '.example-controls button:last-child'
      document.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true })
    } else if (action.startsWith('layer-')) {
      this.layer = Number(action.slice(6))
      this.redraw()
      document
        .querySelector<HTMLElement>(`[data-action="layer-${this.layer}"]`)
        ?.focus({ preventScroll: true })
    } else if (action.startsWith('library-')) {
      this.selected = this.entries.find((entry) => entry.trick.id === action.slice(8))
      this.step = 0
      this.redraw()
    }
  }

  render() {
    if (this.selected) {
      const { trick, start } = this.selected
      const example = trickExample(this.engine, start, trick, this.step)
      const close = btn(
        'close-example',
        t('Back to all tricks', 'Zurück zu allen Tricks'),
        'BookOpen',
        'link library-index',
      )
      const pll = trick.id === 'lrrl' ? 'Ub' : trick.id === 'telephone' ? 'Ab' : undefined
      const train = pll
        ? btn(`speed/${pll}`, t(`Train ${pll} in Speedcubing`, `${pll} beim Speedcubing üben`), 'Timer')
        : ''
      return `<section class="work solve trick-guide">${back('close-example')}
        <div class="split">${trickGuide(trick, this.step, example, false, train + close)}</div></section>`
    }
    const layers = [t('First layer', 'Erste Ebene'), t('Middle', 'Mitte'), t('Last layer', 'Letzte Ebene')]
    const entries = this.entries.filter((entry) => entry.layer === this.layer)
    const groups = new Set(entries.map((entry) => entry.group))
    return `<section class="work library">
      ${back('library-back')}
      <h2>${t('Trick library', 'Trickkiste')}</h2>
      <p>${t('Pick a trick to see when to use it and watch each turn.', 'Wähle einen Trick. Ich zeige dir, wann er passt und wie er geht.')}</p>
      <div class="library-layers" role="group" aria-label="${t('Layer', 'Ebene')}">
        ${layers.map((layer, i) => `<button data-action="layer-${i}" aria-pressed="${this.layer === i}">${layer}</button>`).join('')}
      </div>
      <div class="library-shelves">${[...groups].map((group) => shelf(group, entries)).join('')}</div>
    </section>`
  }
}
