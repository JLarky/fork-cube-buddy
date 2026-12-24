import type { CubeOptions } from '../cube'
import { faces, side, type Engine, type RGB } from '../engine'
import { instruction } from '../lessons'
import type { Move, LayerMove } from '../lines'
import { usePalette } from '../palette'
import type { Big } from '../size'
import { turnBig } from '../big-moves'
import type { BigScreen } from './big-follow'
import { fixButton, fixWords, restCanvases, restViews } from '../turn-view'
import { $, back, btn, colorName, dot, grid, icon, next, t } from '../ui'
import { BigLive } from './big-live'
import { centerOf } from './big-visibility'
import { centerWords, gripWords, isCenter } from './center-words'
import { centers, type CenterPlan } from './centers'
import type { WhiteStep } from './white-center'
import { purpose } from './white-purpose'

type Exit = (state: string, palette?: RGB[]) => void
// `back` leads to the cube we started with, the others go on with the result.
export type Exits = { back: Exit; review: Exit; solve: Exit }

// The last lesson of each size: its address after learn/5x5/, and the colors.
const key = (n: Big) => `learn${n}`
function saved(n: Big): { path: string; palette?: RGB[] } | undefined {
  try {
    const last = JSON.parse(localStorage.getItem(key(n)) ?? 'null')
    if (typeof last?.path === 'string') return last
  } catch {
    // Nothing we can go on with.
  }
}


function aim({ first, n, states }: CenterPlan, { goal, focus, side }: WhiteStep, index: number) {
  const color = colorName(states[index][side * n * n + (n * n >> 1)])
  switch (goal) {
    case 'first': return purpose(first, index)
    case 'align': return focus.length === 1
      ? t(`Line up the marked piece from the ${color.toLowerCase()} side.`, `Richte den markierten Stein von der Seite mit ${color} in der Mitte aus.`)
      : t('Line up the marked pieces for the next turn.', 'Richte die markierten Steine für den nächsten Zug aus.')
    case 'pair': return t('Join these two white pieces.', 'Verbinde diese beiden weißen Steine.')
    case 'extend': return t('Make the white line longer.', 'Verlängere die weiße Linie.')
    case 'gap': return t('Line up the marked pieces. We’ll fill the gap soon.', 'Richte die markierten Steine aus. Die Lücke füllen wir gleich.')
    case 'finish': return t(
      `Finish the white line on the ${color.toLowerCase()} side.`,
      `Mach die weiße Linie auf der Seite mit ${color} in der Mitte fertig.`,
    )
    case 'upright': return t('Turn the white line upright.', 'Stell die weiße Linie senkrecht.')
    case 'position': return t('Move the whole line into position.', 'Bring die ganze Linie in Position.')
    case 'place': return t('Turn the top to make room for the marked pieces.', 'Dreh die Oberseite, um Platz für die markierten Steine zu machen.')
    case 'insert': return t('Lift the whole line into the marked place on top.', 'Dreh die ganze Linie nach oben an die markierte Stelle.')
  }
}

// -1 is the first whole-cube hold. From there, index counts turns made: of
// layers or, before every center after white, of the whole cube.
// The deterministic plan and all its pictures are shared across snapshots.
export class BigLearn {
  private replay = false
  private live?: BigLive
  private screen?: { index: number; screen: BigScreen } // one screen per step, however often it is drawn

  constructor(
    private plan: CenterPlan,
    private redraw: () => void,
    private exits: Exits,
    readonly palette?: RGB[],
    private index = -1,
  ) {}

  static open(engine: Engine, n: Big, path: string[], redraw: () => void, exits: Exits) {
    const [hold, start, step] = path
    if (path.length !== 3 || start.length !== 6 * n * n || /[^URFDLB]/.test(start) || engine.bigProblems(start).length) return
    const plan = centers(start, n), last = saved(n)
    // 'done' is where white is done. It ends the 7×7 lesson, and once ended all.
    const index = step === 'hold' ? -1 : step === 'done' ? plan.white : step === 'centers' ? plan.moves.length : Number(step)
    const lesson = new BigLearn(plan, redraw, exits, last?.path.split('/')[1] === start ? last.palette : undefined, index)
    if (hold === plan.hold && Number.isInteger(index) && index >= -1 && index <= plan.moves.length &&
      (step === 'done' || lesson.step === step)) return lesson
  }

  static last(engine: Engine, n: Big, redraw: () => void, exits: Exits) {
    const last = saved(n)
    return last && BigLearn.open(engine, n, last.path.split('/'), redraw, exits)
  }
  private remember() {
    const { n } = this.plan
    localStorage.setItem(key(n), JSON.stringify({ path: this.page.slice(`learn/${n}x${n}/`.length), palette: this.palette }))
  }
  // Where we are, for the button that leads back here.
  get place() {
    const { moves, steps, n } = this.plan, step = steps[this.index]
    if (this.index === moves.length) return n === 5 ? t('all centers done', 'alle Mitten fertig') : t('white center done', 'weiße Mitte fertig')
    if (isCenter(step) && step.partner) return t('last two centers', 'die letzten zwei Mitten')
    const color = colorName(isCenter(step) ? step.center : 'U')
    return t(`${color.toLowerCase()} center`, `Mitte in ${color}`)
  }
  get cube() {
    return this.plan.states[Math.max(0, this.index)]
  }

  private get step() {
    return this.index < 0 ? 'hold' : this.index < this.plan.moves.length ? String(this.index) : this.plan.n === 5 ? 'centers' : 'done'
  }
  get page() {
    const { n, hold, start } = this.plan
    return `learn/${n}x${n}/${hold}/${start}/${this.step}`
  }
  snapshot() {
    return new BigLearn(this.plan, this.redraw, this.exits, this.palette, this.index)
  }

  // History can also arrive between two quick Left presses. Stay in
  // the running camera session while navigating within this same lesson.
  restoreLive(saved: BigLearn) {
    if (!this.live || saved.plan !== this.plan) return false
    this.index = saved.index
    this.replay = false
    this.redraw()
    return true
  }

  dispose() {
    this.live?.dispose()
    this.live = undefined
  }

  action(action: string) {
    if (action === 'learn-log') return this.live?.save()
    if (action === 'learn-record') return this.live?.record()
    if (action === 'learn-undone') return this.live?.undone()
    if (action === 'learn-flip') return this.live?.flip()
    if (action === 'learn-live') {
      if (this.live) this.dispose()
      else this.live = new BigLive(this.plan.n, this.palette, count => {
        this.index += count
        this.replay = false
        this.redraw()
      }, undefined, () => this.redraw())
      return this.redraw()
    }
    if (action === 'line-back') {
      if (this.index < 0) return this.exits.back(this.plan.start, this.palette)
      this.index--
    } else if (action === 'line-next') {
      if (this.index === this.plan.moves.length) return this.exits.solve(this.plan.result, this.palette)
      this.index++
    } else if (action === 'line-review') return this.exits.review(this.plan.result, this.palette)
    else if (action === 'line-restart') this.index = -1
    else if (action !== 'line-again') return
    this.replay = action === 'line-again'
    this.redraw()
  }

  mount(show: (state: string, options?: CubeOptions) => void) {
    this.remember()
    usePalette(this.palette)
    const { n, moves, states, steps } = this.plan
    const first = this.index < 0, done = this.index === moves.length
    const index = Math.max(0, this.index)
    const step = steps[this.index]
    const center = isCenter(step) ? step : undefined, white = isCenter(step) ? undefined : step
    const grip = center?.goal === 'grip' ? center : undefined
    const holding = first || !!grip
    // On a whole-cube turn, show where it leads.
    const planned = states[grip ? index + 1 : index]
    // Live saw another turn: show the way back from there.
    const fix = !holding && !done && this.screen?.index === this.index ? this.live?.fix : undefined
    const state = fix?.state ?? planned
    const top = centerOf(state, 'U'), facing = centerOf(state, 'F')
    const move = holding ? undefined : fix?.move ?? moves[this.index]
    const remaining = steps.slice(index).filter(s => s.goal === 'insert').length
    const number = center ? center.part : !white || white.goal === 'first' ? 1 : (n - 2) - remaining + 1
    const middle = (n * n - 1) / 2
    const front = colorName(facing)
    const size = `${n}×${n}`
    const all = done && n === 5
    const words = grip ? gripWords(this.plan, index, grip) : first ? {
      title: t('Turn your whole cube so white is on top', 'Dreh den ganzen Würfel, bis Weiß oben ist'),
      text: t(
        `The middle of each side is fixed. Find the white middle and bring it to the top with ${front.toLowerCase()} facing you. Don’t turn any layers.`,
        `Die Mitte jeder Seite ist fest. Dreh die weiße Mitte nach oben, mit ${front} nach vorn. Dreh dabei keine einzelne Ebene.`,
      ),
      label: t('White is on top', 'Weiß ist oben'),
    } : done ? {
      title: all ? t('All six centers are done!', 'Alle sechs Mitten sind fertig!') : t('The white center is done!', 'Die weiße Mitte ist fertig!'),
      text: !moves.length ? all ? t('Your centers are already complete.', 'Deine Mitten sind schon fertig.') : t('Your white center is already complete.', 'Deine weiße Mitte ist schon fertig.')
        : all ? t('Every side has one color in the middle.', 'Jede Seite hat in der Mitte nur noch eine Farbe.')
        : t(`All ${(n - 2) ** 2} white center pieces are on top.`, `Alle ${(n - 2) ** 2} weißen Mittelsteine sind oben.`),
      label: t('Solve the rest', 'Den Rest lösen'),
    } : {
      title: instruction(move as Move | LayerMove),
      text: fix ? fixWords(fix.kind) : center ? centerWords(this.plan, index, center) : aim(this.plan, white!, index),
      label: t('I did it', 'Geschafft'),
    }
    // The turns of this line, or of the last two centers.
    const together = (s: CenterPlan['steps'][number]) => center
      ? isCenter(s) && s.goal !== 'grip' && s.center === center.center && (center.partner || s.part === center.part)
      : !isCenter(s) && s.column === white?.column
    const begin = steps.findIndex(together)
    const turns = moves.map((m, i) => together(steps[i])
      ? `${i > begin && 'first' in steps[i] && steps[i].first ? '· ' : ''}<span ${i === index ? 'aria-current="step"' : i < index ? 'class="past"' : ''}>${m.replace("'", '′')}</span>` : '').filter(Boolean).join(' ')
    const replay = btn('line-again', t('Show me again', 'Nochmal zeigen'), 'RotateCcw')
    $('main').innerHTML = `<section class="work learn white-line">
      ${back('line-back')}
      <div class="learn-live">
        ${this.live ? btn('learn-rescan', t('Re-scan', 'Neu scannen'), 'ScanLine', 'link') : ''}
        <button class="btn link" data-action="learn-live" aria-pressed="${!!this.live}">${icon('Camera')} Live</button>
      </div>
      <div class="line-steps"><b>${size}</b>
        <span ${move ? '' : 'aria-current="step"'}>${done ? icon('Check', 17) : dot(center?.center ?? 'U') + (center?.partner ? dot(center.partner) : '')}${
          all ? t('All centers', 'Alle Mitten') : center?.partner ? t('Last two', 'Die letzten zwei')
          : center ? t(`${colorName(center.center)} center`, `Mitte in ${colorName(center.center)}`) : t('White center', 'Weiße Mitte')}</span>
        ${move ? `<span aria-current="step">${center?.partner ? t('Round', 'Runde') : t('Line', 'Linie')} ${number}/${center?.parts ?? n - 2}</span>` : ''}
      </div>
      <p class="plan">${move ? turns : ''}</p>
      <h2>${words.title}</h2><p class="words">${words.text}</p>
      <small>${holding ? '' : `${dot(top)}${t(`${colorName(top)} on top`, `${colorName(top)} oben`)} · ${dot(facing)}${t(front + ' in front', front + ' vorne')}`}</small>
      <div class="cubes big-cubes">
        <div class="stage"><div id="model"></div></div>
        <div class="small-views${move ? ' with-after' : ''}">
          ${move ? restViews() : ''}
          <figure class="behind"><canvas></canvas><figcaption>${t('From behind', 'Von hinten')}</figcaption></figure>
          <figure class="line-top">${grid(side(state, 'U'))}<figcaption>${t('Your top', 'Deine Oberseite')}</figcaption></figure>
        </div>
      </div>
      <div class="row">${done ? btn('line-review', t('Review cube', 'Würfel prüfen'), 'ScanLine') : replay}${(fix && fixButton(fix.kind)) || next('line-next', words.label)}</div>
      ${move || done ? btn('line-restart', t('Restart', 'Neustart'), 'RotateCcw', 'link') : ''}
    </section>`
    const plan = $('.plan'), current = plan.querySelector<HTMLElement>('[aria-current]')
    if (current) plan.scrollLeft = current.getBoundingClientRect().left - plan.getBoundingClientRect().left - plan.clientWidth / 2 + current.offsetWidth / 2
    if (this.screen?.index !== this.index) this.screen = { index: this.index, screen: {
      phase: holding ? 'grasp' : done ? 'done' : 'turn',
      state: planned, before: grip && states[index], hold: top + facing, move,
      nextMoves: move && !(isCenter(steps[index + 1]) && steps[index + 1].goal === 'grip') ? moves.slice(index + 1, index + 2) : undefined,
    } }
    this.live?.show($('.white-line .cubes'), this.screen.screen, this.page)
    const tiles = $('.line-top .grid').children
    const inner = Array.from({ length: n - 2 }, (_, i) => i + 1)
    const targets = holding ? [middle] : done ? inner.flatMap(r => inner.map(c => r * n + c)) : (center ?? white)!.target
    for (const s of targets) tiles[s].classList.add('target')
    const reduced = !this.replay && matchMedia('(prefers-reduced-motion: reduce)').matches
    // The sides that were on top and in front, as we hold the cube now.
    const from = grip && [...'UF'].map(f => [...faces].find(g => centerOf(state, g) === centerOf(states[index], f))).join('')
    show(state, {
      steady: true, heads: true, move, carry: holding && !reduced ? from ?? 'BU' : undefined,
      markedTiles: holding ? [middle, 2 * n * n + middle] : done ? targets : fix
        // The marked pieces went along with the wrong turn.
        ? [...turnBig(Array.from(state, (_, i) => step.focus.includes(i) ? '1' : '0').join(''), fix.made)].flatMap((c, i) => c === '1' ? i : [])
        : step.focus,
      after: move ? { state: turnBig(state, move), ...restCanvases() } : undefined,
      behind: $<HTMLCanvasElement>('.behind canvas'),
      once: true, still: reduced,
    })
  }
}
