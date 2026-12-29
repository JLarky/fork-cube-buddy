import { gripInstruction, instruction, stageName, type Turn } from './lessons'
import { trickName } from './coach'
import { colorName, german, t, turnWords } from './ui'
import { trickTitle } from './trick-copy'
import { achievement } from './tricks'

// Keep the list and its scroll position when the rest of the lesson rerenders.
// A long solution can have more than a hundred moves.
export class Transcript {
  private panel = document.createElement('aside')
  private list = document.createElement('ol')
  private count = document.createElement('span')
  private highlight = document.createElement('input')
  private turns?: Turn[]
  private german = german
  private current: HTMLElement | null = null

  constructor() {
    this.panel.className = 'transcript'
    this.list.tabIndex = 0
    this.highlight.type = 'checkbox'
    this.highlight.checked = localStorage.highlightStep !== 'false'
    this.highlight.onchange = () => {
      localStorage.highlightStep = String(this.highlight.checked)
      this.follow()
    }
    new ResizeObserver(() => this.follow()).observe(this.list)
  }

  get scrollTop() {
    return this.list.scrollTop
  }

  private follow() {
    if (!this.highlight.checked || !this.list.clientHeight) return
    // Scroll only the transcript, never the outer page or the lesson controls.
    const row = this.current
    this.list.scrollTop = row
      ? row.offsetTop - (this.list.clientHeight - row.offsetHeight) / 2
      : this.list.scrollHeight
  }

  show(container: HTMLElement, turns: Turn[], index: number, previousScroll: number) {
    const rebuild = turns !== this.turns || this.german !== german
    if (rebuild) {
      this.turns = turns
      this.german = german
      const title = document.createElement('h3')
      title.textContent = t('Move list', 'Zugfolge')
      this.list.setAttribute('aria-label', title.textContent)
      const hint = document.createElement('small')
      hint.textContent = t('Tap a turn to jump to it', 'Tippe auf einen Zug, um dorthin zu springen')
      title.append(this.count, hint)
      const label = document.createElement('label')
      label.append(this.highlight, t('Highlight current turn', 'Aktuellen Zug markieren'))
      this.panel.replaceChildren(title, this.list, label)
      this.list.innerHTML = turns
        .map(({ local: move, targetHold, stage, goal, beat, trick, guided, step }, i) => {
          const heading =
            turns[i - 1]?.stage === stage
              ? ''
              : `<strong>${trick ? achievement(stage) : stageName(stage, goal)}</strong>`
          const active = guided && step === 1 ? `<b class="guided-name">${trickTitle(guided.id)}</b>` : ''
          const group =
            trick && step === 1
              ? `<b class="trick-name">${trickTitle(trick.id)} · ↑ ${colorName(trick.hold[0])}, ${t('front', 'vorne')} ${colorName(trick.hold[1])}</b>`
              : beat?.number === 1
                ? `<b class="trick-name">${trickName(beat)}</b>`
                : ''
          const marker = beat
            ? `data-trick="${beat.trick}" title="${trickName(beat)} · ${beat.number}/${beat.length}"`
            : ''
          return `<li ${marker}>${heading}${active}${group}<button data-action="jump-${i}"><span>${i + 1}</span><code>${move}</code><span>${targetHold ? gripInstruction(targetHold) : turnWords(instruction(move))}</span></button></li>`
        })
        .join('')
    }
    container.append(this.panel)
    this.count.textContent = `${Math.min(index + 1, turns.length)} / ${turns.length}`
    this.current?.removeAttribute('aria-current')
    this.current = this.list.children.item(index) as HTMLElement | null
    this.current?.setAttribute('aria-current', 'step')
    if (!rebuild) this.list.scrollTop = previousScroll
    this.follow()
  }
}
