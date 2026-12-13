import './speed.css'
import { cases, diagram, frames, sequence, yellowUp, type PLL } from './pll'
import { Training } from './training'
import { $, back, btn, icon, t, tool } from './ui'

const twoLook = ['T', 'Y', 'Ua', 'Ub', 'H', 'Z']
const modes = ['recognize', 'recall', 'execute', 'stats'] as const
const credit = () =>
  `<div class="pll-credit">${t('Based on', 'Nach')} <a href="https://www.cube.academy/pll-algs" target="_blank" rel="noopener noreferrer">CubeHead’s PLL Algs v1.1 ↗</a></div>`
const families = () => [
  t('Edges only', 'Nur Kanten'),
  t('Corners only', 'Nur Ecken'),
  t('Adjacent swap', 'Benachbarte Ecken'),
  t('Diagonal swap', 'Diagonale Ecken'),
  t('G perms', 'G-Perms'),
]
const ids = (list: PLL[]) => list.map((p) => p.id).join(' ')
function load(key: string, fallback = '') {
  const saved = (localStorage.getItem(key) ?? fallback).split(' ')
  return cases.filter((p) => saved.includes(p.id))
}

function trainButtons(n: number, single = false) {
  return `<div class="pll-modes">
    ${single ? '' : btn('pll-recognize', t('Recognize', 'Erkennen'), 'ScanLine', 'primary', n < 2)}
    ${btn('pll-recall', t('Recall', 'Abrufen'), 'Lightbulb', 'secondary', !n)}
    ${btn('pll-execute', t('Time it', 'Stoppen'), 'Timer', 'secondary', !n)}
  </div>`
}

export class Speed {
  private current?: PLL
  private training?: Training
  private step = 0
  private playing = false
  private rate = 1
  private timeout?: number

  constructor(
    private redraw: () => void,
    id?: string,
  ) {
    this.current = cases.find((p) => p.id === id)
  }

  get page() {
    if (this.training) return 'speed/training'
    return this.current ? `speed/${this.current.id}` : 'speed'
  }

  snapshot(): Speed {
    const copy = new Speed(this.redraw, this.current?.id)
    copy.step = this.step
    copy.rate = this.rate
    copy.training = this.training?.snapshot(() => copy.endTraining())
    return copy
  }

  dispose() {
    clearTimeout(this.timeout)
    this.training?.dispose()
  }

  private endTraining() {
    this.dispose()
    this.training = undefined
    this.redraw()
  }

  private get pool() {
    return load('pllSelection', 'Ua Ub')
  }

  action(action: string) {
    if (this.training) return this.training.action(action)
    const mode = modes.find((m) => `pll-${m}` === action)
    if (mode) {
      this.playing = false
      const pool = mode === 'stats' ? cases : this.current ? [this.current] : this.pool
      this.training = new Training(mode, pool, () => this.endTraining(), this.redraw)
    } else if (action === 'pll-back') {
      const id = this.current?.id
      this.current = undefined
      this.playing = false
      this.redraw()
      document.querySelector<HTMLElement>(`[data-action="case-${id}"]`)?.focus()
      return
    } else if (action.startsWith('case-')) {
      this.current = cases.find((p) => p.id === action.slice(5))
      this.step = 0
    } else if (this.current) {
      const n = sequence(this.current).length
      if (action === 'pll-learned') {
        const learned = load('pllLearned')
        localStorage.pllLearned = ids(cases.filter((p) => learned.includes(p) !== (this.current === p)))
      } else if (action === 'pll-rate') {
        this.rate = this.rate === 2 ? 0.5 : this.rate * 2
      } else if (action === 'pll-play') {
        if (!this.playing && this.step === n) this.step = 0
        this.playing = !this.playing
      } else if (action === 'pll-prev' || action === 'pll-next') {
        this.step += action === 'pll-prev' ? -1 : 1
      } else if (action.startsWith('step-')) {
        this.playing = false
        this.step = Number(action.slice(5))
      } else return
    } else {
      const pool = this.pool
      const learned = load('pllLearned')
      const selected = cases.filter((p) => {
        if (action === 'pick-all') return true
        if (action === 'pick-none') return false
        if (action === 'pick-two') return twoLook.includes(p.id)
        if (action === 'pick-learned') return learned.includes(p)
        return pool.includes(p) !== (action === `pick-${p.id}`)
      })
      localStorage.pllSelection = ids(selected)
      this.redraw()
      document.querySelector<HTMLElement>(`[data-action="${action}"]`)?.focus({ preventScroll: true })
      return
    }
    this.redraw()
  }

  // Keep the cube and playback controls mounted for the whole sequence.
  // The solve engine's playhead, progress, and camera are never involved.
  mount(show: (state: string, move?: string, duration?: number) => void) {
    if (this.training) return this.training.mount()
    if (!this.current) return
    const moves = sequence(this.current)
    const states = frames(this.current)
    const duration = 650 / this.rate
    const play = () => {
      if (this.step === moves.length) {
        this.playing = false
        this.redraw()
        return
      }
      const move = moves[this.step]
      show(yellowUp(states[this.step]), move, duration * 0.85)
      this.step++
      $('.pll-position').textContent = `${this.step} / ${moves.length}`
      document
        .querySelectorAll('.pll-notation button')
        .forEach((el, i) => el.setAttribute('aria-current', this.step === i + 1 ? 'step' : 'false'))
      this.timeout = window.setTimeout(play, duration)
    }
    if (this.playing) play()
    else show(yellowUp(states[this.step]))
  }

  private detail(p: PLL) {
    const learned = load('pllLearned').includes(p)
    const states = frames(p)
    const last = states.length - 1
    let i = 0
    const groups = [...p.groups, p.auf].filter(Boolean).map((group, index) => {
      const moves = group
        .split(' ')
        .map(
          (m) =>
            `<button data-action="step-${++i}" aria-current="${this.step === i ? 'step' : 'false'}">${m}</button>`,
        )
        .join('')
      return index === p.groups.length ? `<span class="pll-auf">AUF ${moves}</span>` : `<span>${moves}</span>`
    })
    return `<section class="work pll-detail">
      ${back('pll-back')}
      <button class="btn link pll-corner" data-action="pll-learned" aria-pressed="${learned}">${icon(learned ? 'Check' : 'Plus', 18)}${learned ? t('Learned', 'Gelernt') : t('Mark learned', 'Als gelernt markieren')}</button>
      <div class="pll-study">
        <div class="pll-view">
          <h2>${p.id} ${t('perm', 'Perm')}</h2>
          <div class="stage"><div id="model"></div></div>
          <div class="row pll-controls">
            ${tool('step-0', t('Reset', 'Zurücksetzen'), 'RotateCcw')}
            ${tool('pll-prev', t('Previous', 'Zurück'), 'ArrowLeft', this.playing || !this.step)}
            ${btn('pll-play', this.playing ? t('Pause', 'Pause') : t('Play', 'Start'), this.playing ? 'Pause' : 'CirclePlay', 'primary')}
            ${tool('pll-next', t('Next', 'Weiter'), 'ArrowRight', this.playing || this.step === last)}
            <button class="tool" data-action="pll-rate" aria-label="${t('Playback speed', 'Tempo')}">${this.rate}×</button>
          </div>
          <small class="pll-position">${this.step} / ${last}</small>
          <div class="pll-notation">${groups.join('')}</div>
        </div>
        <div class="pll-notes">
          <div class="pll-spot">${diagram(states[0])}<div><h3>${t('How to spot it', 'So erkennst du ihn')}</h3><p>${t(...p.spot)}</p></div></div>
          <div class="reason"><h3>${t('Finger tricks', 'Fingertricks')}</h3><p>${t(...p.tip)}</p></div>
          ${p.auf ? `<p><b>AUF:</b> ${t(`Finish this example with ${p.auf} to line up the top layer.`, `Richte hier die obere Ebene zum Schluss mit ${p.auf} aus.`)}</p>` : ''}
          <details><summary>${t('Reading the moves', 'Züge lesen')}</summary><p>${t('R, L, U, D, F, B turn the right, left, top, bottom, front and back faces clockwise as you look at each one. ′ reverses a turn. 2 means twice. M turns the middle slice like L. For x or y, turn the whole cube like R or U.', 'R, L, U, D, F, B drehen die rechte, linke, obere, untere, vordere und hintere Seite im Uhrzeigersinn, wenn du darauf schaust. ′ kehrt die Richtung um, 2 heißt zweimal. M dreht die Mitte wie L. Für x oder y drehst du den ganzen Würfel wie R oder U.')}</p></details>
          ${trainButtons(1, true)}${credit()}
        </div>
      </div>
    </section>`
  }

  render(): string {
    if (this.training) return this.training.render()
    if (this.current) return this.detail(this.current)
    const selected = this.pool
    const learned = load('pllLearned')
    const card = (p: PLL) => `<div class="pll-card" data-picked="${selected.includes(p)}">
      <button data-action="case-${p.id}">${diagram(frames(p)[0])}<b>${p.id}${learned.includes(p) ? `<span aria-label="${t('Learned', 'Gelernt')}">${icon('Check', 16)}</span>` : ''}</b></button>
      <button data-action="pick-${p.id}" aria-pressed="${selected.includes(p)}" aria-label="${t('Train', 'Üben')}: ${p.id}"><i>${icon('Check', 14)}</i></button>
    </div>`
    return `<section class="work pll">
      ${back('home')}${btn('pll-stats', t('Stats', 'Statistik'), 'ChartColumn', 'link pll-corner')}
      <h2>Speedcubing · PLL</h2>
      <p>${t('The top is yellow. Now put the pieces in their places. Tap a case to learn it, or tick cases to train together.', 'Oben ist alles gelb. Jetzt müssen die Steine an ihren Platz. Tippe auf einen Fall zum Lernen oder hake mehrere zum Üben an.')}</p>
      <details class="pll-intro"><summary>${t('How PLL works', 'So funktioniert PLL')}</summary>
        <p>${t('PLL means permuting the last layer. The bottom two layers are solved and yellow faces up. Read the strips around each diagram as the side stickers, with the front at the bottom.', 'PLL heißt, die Steine der letzten Ebene zu vertauschen. Die unteren beiden Ebenen sind gelöst, Gelb zeigt nach oben. Die Streifen am Rand zeigen die Seitenfarben. Unten im Bild ist vorne.')}</p>
        <p>${t('Look for bars (matching neighbors) and headlights (matching corners on one side). Opposite pairs are red and orange, blue and green.', 'Achte auf Balken (gleichfarbige Nachbarn) und Scheinwerfer (gleichfarbige Ecken einer Seite). Gegenfarben sind Rot und Orange sowie Blau und Grün.')}</p>
        <p>${t('Start with 2-look PLL: place the corners with T or Y, then the edges with Ua, Ub, H or Z. Full PLL does both in one algorithm.', 'Starte mit 2-Look-PLL: Erst kommen die Ecken mit T oder Y an ihren Platz, dann die Kanten mit Ua, Ub, H oder Z. Mit allen 21 Fällen geht beides in einem Algorithmus.')}</p>
        ${credit()}
      </details>
      <div class="pll-presets">
        ${btn('pick-all', t('All', 'Alle'), undefined, 'link')}
        ${btn('pick-two', '2-look PLL', undefined, 'link')}
        ${btn('pick-learned', `${t('Learned', 'Gelernt')} (${learned.length})`, undefined, 'link', !learned.length)}
        ${btn('pick-none', t('Clear', 'Keine'), undefined, 'link')}
      </div>
      <div class="pll-groups">${families()
        .map(
          (name, i) =>
            `<section class="pll-family"><h3>${name}</h3><div>${cases
              .filter((p) => p.family === i)
              .map(card)
              .join('')}</div></section>`,
        )
        .join('')}</div>
      ${credit()}
      <div class="pll-dock">
        <small aria-live="polite">${selected.length} ${t('selected', 'ausgewählt')}${selected.length < 2 ? t(' · Pick two or more for recognition', ' · Zum Erkennen mindestens zwei') : ''}</small>
        ${trainButtons(selected.length)}
      </div>
    </section>`
  }
}
