import { halfway, type CubeOptions } from '../cube'
import { faces, side, type Engine, type RGB } from '../engine'
import { instruction } from '../lessons'
import type { Move, LayerMove } from '../lines'
import { keepLive, liveOn, setLive } from '../live-choice'
import { usePalette } from '../palette'
import type { Big } from '../size'
import { turnBig } from '../big-moves'
import type { BigScreen } from './big-follow'
import { centerCurrent, didIt, dock, fixButton, fixWords, ready, restCanvases, restViews } from '../turn-view'
import { $, back, btn, colorName, dot, grid, icon, next, t } from '../ui'
import { inHold } from './in-hold'
import { regrip } from './grips'
import { BigLive } from './big-live'
import { centerOf, holdOf } from './big-visibility'
import { centerWords, findWords, gripWords, holdWords, isCenter, isFind, isGrip, joinWords, leftWords, slideWords, trickWords, turnWords } from './center-words'
import { address, cubeOf, stepIn, stepName } from './big-address'
import { centers, whole, type CenterPlan } from './centers'
import type { WhiteStep } from './white-center'
import { purpose } from './white-purpose'

type Exit = (state: string, palette?: RGB[]) => void
// `back` leads to the cube we started with, the others go on with the result.
export type Exits = { back: Exit; review: Exit; solve: Exit }

// The last lesson of each size: its address after learn/5x5/, and the colors.
const key = (n: Big) => `learn${n}`
type Previous = { start: string; index: number }
function saved(n: Big): { path: string; initialHold?: string; palette?: RGB[]; previous?: Previous[] } | undefined {
  try {
    const last = JSON.parse(localStorage.getItem(key(n)) ?? 'null')
    if (typeof last?.path === 'string') return last
  } catch {
    // Nothing we can go on with.
  }
}

function aim(plan: CenterPlan, step: WhiteStep, index: number): string {
  const { first, n, states, moves } = plan, { goal, focus, side, first: turn, trick } = step
  if (trick === 1) return t('A trick with three turns: open these layers, turn a side and close them again.',
    'Ein Trick mit drei Zügen: Öffne diese Ebenen, dreh eine Seite und schließ sie wieder.')
  if (trick === 2) return moves[index][0] === 'U' ? t('Turn the top while the layers are open.', 'Dreh die Oberseite, solange die Ebenen offen sind.')
    : t('Turn the front while the layers are open.', 'Dreh die Vorderseite, solange die Ebenen offen sind.')
  if (trick === 3) return t('Close the layers again.', 'Schließ die Ebenen wieder.') + (goal === 'insert' || goal === 'finish'
    ? ' ' + t('Now the white line is whole.', 'Jetzt ist die weiße Linie ganz.') : '')
  const color = colorName(states[index][side * n * n + (n * n >> 1)])
  switch (goal) {
    case 'first': return purpose(first!, turn!)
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
    case 'switch': return joinWords(step)
    case 'direct': return leftWords(plan.n, step.left!)
    case 'grip': return ''
  }
}

// -1 is the first whole-cube hold. From there, index counts turns made: of
// layers or, before every center after white, of the whole cube.
// The deterministic plan and all its pictures are shared across snapshots.
export class BigLearn {
  private initialHold?: string
  fromHold(hold: string) {
    this.initialHold = hold
    if (hold === this.plan.hold) this.index = 0
    return this
  }
  private live?: BigLive
  private screen?: { index: number; screen: BigScreen } // one screen per step, however often it is drawn

  constructor(
    private plan: CenterPlan,
    private redraw: () => void,
    private exits: Exits,
    readonly palette?: RGB[],
    private index = -1,
    private previous: Previous[] = [],
    private reach = { index }, // how far we have been, for the header
  ) {}

  static open(engine: Engine, n: Big, path: string[], redraw: () => void, exits: Exits) {
    const start = cubeOf(path, n)
    if (!start || engine.bigProblems(start).length) return
    const plan = centers(start, n), index = stepIn(path, plan), last = saved(n)
    if (index === undefined) return
    const same = last?.path.split('/')[1] === start
    const lesson = new BigLearn(plan, redraw, exits, same ? last!.palette : undefined, index)
    if (same) lesson.initialHold = last!.initialHold
    if (same && Array.isArray(last!.previous)) {
      lesson.previous = last!.previous.filter(p => typeof p?.start === 'string' && p.start.length === 6*n*n &&
        !/[^URFDLB]/.test(p.start) && !engine.bigProblems(p.start).length && Number.isInteger(p.index) && p.index >= 0)
    }
    return lesson
  }

  static last(engine: Engine, n: Big, redraw: () => void, exits: Exits) {
    const last = saved(n)
    return last && BigLearn.open(engine, n, last.path.split('/'), redraw, exits)
  }
  // The cube of the last lesson, before there was time for its plan.
  static lastCube(n: Big) {
    return cubeOf(saved(n)?.path.split('/') ?? [], n)
  }
  private remember() {
    const { n } = this.plan
    localStorage.setItem(key(n), JSON.stringify({ path: this.page.slice(`learn/${n}x${n}/`.length), palette: this.palette, initialHold: this.initialHold, previous: this.previous }))
  }
  // Where we are, for the button that leads back here.
  get place() {
    const { moves, steps, n } = this.plan, step = steps[this.index]
    if (this.index === moves.length) return n === 5 ? t('all centers done', 'alle Mitten fertig') : t('white center done', 'weiße Mitte fertig')
    if (isCenter(step) && step.partner) return t('last two centers', 'die letzten zwei Mitten')
    const color = colorName(isCenter(step) ? step.center : 'U')
    return t(`${color.toLowerCase()} center`, `Mitte in ${color}`)
  }
  get start() {
    return this.plan.start
  }
  get cube() {
    return this.plan.states[Math.max(0, this.index)]
  }

  // The parts of this lesson, as in the 3×3's header: a center each, the last
  // two, or the lines of the only center. `from` is the step where it begins.
  private get stages() {
    const { steps, n, moves } = this.plan
    const list: { name: string; colors: string; from: number; key: string }[] = []
    for (const [i, s] of steps.entries()) {
      const center = isCenter(s) ? s : undefined
      const key = n === 7 ? String(s.part) : center!.center + (center!.partner ?? '')
      if (list.some(l => l.key === key)) continue
      list.push({ key, from: i, colors: n === 7 ? 'U' : key,
        name: n === 7 ? t(`Line ${s.part}`, `Linie ${s.part}`) : center!.partner ? t('Last two', 'Die letzten zwei') : colorName(center!.center) })
    }
    if (n === 5 && whole(this.plan.states[0]).includes('U') && !list.some(l => l.key.includes('U'))) list.unshift({ key: 'U', from: -1, colors: 'U', name: colorName('U') })
    return list.map((l, i) => ({ ...l, to: list[i + 1]?.from ?? moves.length }))
  }

  private header() {
    const at = this.index
    const items = this.stages.map(({ name, colors, from, to }) => `<li><button data-action="line-stage-${from}" ${from <= this.reach.index ? '' : 'disabled'} ${
      at >= from && at < to && from >= 0 ? 'aria-current="step"' : ''}>${at >= to ? icon('Check', 16) : ''}${[...colors].map(dot).join('')}${name}</button></li>`)
    return `<div class="lesson-steps"><ol aria-label="${t('Steps', 'Schritte')}">${items.join('')}</ol>${
      at >= 0 ? `<button data-action="line-restart" class="restart">${icon('RotateCcw', 15)}${t('Restart', 'Neustart')}</button>` : ''}</div>`
  }

  get page() {
    const { n } = this.plan
    return `learn/${n}x${n}/${address(this.plan, stepName(this.plan, this.index))}`
  }
  snapshot() {
    const copy = new BigLearn(this.plan, this.redraw, this.exits, this.palette, this.index, this.previous, this.reach)
    copy.initialHold = this.initialHold
    copy.trust = this.trust
    return copy
  }

  // History can also arrive between two quick Left presses. Stay in
  // the running camera session while navigating within this same lesson.
  restoreLive(saved: BigLearn) {
    if (!this.live || saved.plan !== this.plan) return false
    this.cancelPlan()
    this.index = saved.index
    this.redraw()
    return true
  }

  // We went on after the learner's own turns, from this step. For a few more,
  // look out for a mistake. `earlier`: the cube before those turns.
  private trust?: { from: number; earlier: string }
  private planning?: Worker
  private cancelPlan() {
    if (!this.planning) return
    this.planning.terminate()
    this.planning = undefined
    this.screen = undefined // Live starts afresh on this one, too
  }

  dispose() {
    this.cancelPlan()
    this.live?.dispose()
    this.live = undefined
  }

  // Live knows the cube after the learner's own turns: plan from there. The
  // planner and the address use the scanner's hold, white up and green in front.
  // Keep the old place for Left, even after a reload.
  private resume(state: string) {
    if (this.planning) return
    const upright = (s: string) => turnBig(s, ...regrip(s, 'U', 'F'))
    const { states, moves, n } = this.plan, now = upright(state)
    const earlier = this.screen!.screen.state
    // They were only faster than us.
    const at = states.findIndex((s, i) => i > this.index && i < moves.length && upright(s) === now)
    if (at > 0) {
      this.index = at
      this.trust = { from: at, earlier }
      return this.redraw()
    }
    const go = (plan: CenterPlan) => {
      this.cancelPlan()
      this.previous = [...this.previous, { start: this.plan.start, index: this.index }]
      this.initialHold = undefined
      this.plan = plan
      this.index = -1
      this.trust = { from: -1, earlier }
      this.reach = { index: -1 }
      this.redraw()
    }
    // Planning takes up to half a second, so another thread does it. Whoever
    // leaves this screen or goes on by hand has stopped waiting for it.
    const worker = this.planning = new Worker(new URL('./replan-worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<CenterPlan>) => {
      if (this.planning === worker) go(data)
    }
    // Without the worker, better a short wait than no plan.
    worker.onerror = () => {
      if (this.planning !== worker) return
      try {
        go(centers(now, n))
      } catch {
        this.cancelPlan()
        this.live?.failedPlan()
      }
    }
    worker.postMessage({ state: now, n })
  }

  action(action: string) {
    if (action === 'learn-log') return this.live?.save()
    if (action === 'learn-record') return this.live?.record()
    if (action === 'learn-undone') return this.live?.undone()
    if (action === 'learn-flip') return this.live?.flip()
    if (action === 'learn-live') {
      setLive(!this.live)
      if (this.live) this.dispose()
      return this.redraw()
    }
    if (action.startsWith('line-')) this.cancelPlan()
    if (action === 'line-back') {
      if (this.index < 0) {
        const prev = this.previous.at(-1)
        if (!prev) return this.exits.back(this.plan.start, this.palette)
        this.previous = this.previous.slice(0, -1)
        this.initialHold = undefined
        this.plan = centers(prev.start, this.plan.n)
        this.trust = undefined
        this.index = Math.min(prev.index, this.plan.moves.length)
        this.reach = { index: this.index }
        this.screen = undefined
      } else this.index--
    } else if (action === 'line-next') {
      if (this.index === this.plan.moves.length) return this.exits.solve(this.plan.result, this.palette)
      // A slice correction also completes the turn shown after Find.
      const fix = this.live?.fix
      if (isFind(this.plan.steps[this.index]) && (fix?.kind === 'extra' || fix?.kind === 'missing')) this.index++
      this.index++
    } else if (action === 'line-review') return this.exits.review(this.plan.result, this.palette)
    else if (action === 'line-restart') this.index = -1
    else if (action.startsWith('line-stage-')) this.index = Number(action.slice('line-stage-'.length))
    else return
    this.redraw()
  }

  mount(show: (state: string, options?: CubeOptions) => void) {
    this.remember()
    this.reach.index = Math.max(this.reach.index, this.index)
    usePalette(this.palette)
    const { n, moves, states, steps } = this.plan
    const first = this.index < 0, done = this.index === moves.length
    const index = Math.max(0, this.index)
    const step = steps[this.index]
    keepLive(key(n), this.plan.start)
    // The camera isn't needed at the end.
    if (done) this.dispose()
    else if (liveOn() && !document.hidden) this.live ??= new BigLive(n, this.palette, count => {
      this.cancelPlan()
      // On a Find screen they already made the turn after it.
      const from = this.index + Number(isFind(this.plan.steps[this.index]))
      this.index = from + count + Number(count === 2 && this.screen?.screen.phase === 'grasp' && isFind(this.plan.steps[from + 1]))
      this.redraw()
    }, undefined, () => this.redraw(), state => this.resume(state))
    const center = isCenter(step) ? step : undefined, white = isCenter(step) ? undefined : step
    const find = isFind(step) ? step : undefined
    const grip = isGrip(step) ? step : undefined
    const coming = steps[index + 1] // what comes after Find
    const holding = first || !!grip
    // On a whole-cube turn, show where it leads.
    const planned = states[grip ? index + 1 : index]
    // Live saw another turn: show the way back from there.
    const fix = !holding && !done && this.screen?.index === this.index ? this.live?.fix : undefined
    const state = fix?.state ?? planned
    const top = centerOf(state, 'U'), facing = centerOf(state, 'F')
    const move = holding ? undefined : fix?.move ?? (moves[this.index] || undefined)
    const middle = (n * n - 1) / 2
    const front = colorName(facing)
    const all = done && n === 5
    const trick = fix || first ? undefined : trickWords(this.plan, index)
    const slide = fix || first ? undefined : slideWords(this.plan, index)
    const words = slide && !holding && !done ? slide : grip ? center && !center.turn ? gripWords(this.plan, index, center) : turnWords(this.plan, index) : find && !fix ? findWords(this.plan, index, find) : first ? holdWords(this.plan) : done ? {
      title: all ? t('All six centers are done!', 'Alle sechs Mitten sind fertig!') : t('The white center is done!', 'Die weiße Mitte ist fertig!'),
      text: !moves.length ? all ? t('Your centers are already complete.', 'Deine Mitten sind schon fertig.') : t('Your white center is already complete.', 'Deine weiße Mitte ist schon fertig.')
        : all ? t('Every side has one color in the middle.', 'Jede Seite hat in der Mitte nur noch eine Farbe.')
        : t(`All ${(n - 2) ** 2} white center pieces are on top.`, `Alle ${(n - 2) ** 2} weißen Mittelsteine sind oben.`),
    } : {
      title: instruction(move as Move | LayerMove),
      text: fix ? fixWords(fix.kind) : trick ?? (center ? centerWords(this.plan, index, center) : aim(this.plan, white!, index)),
    }
    // Which line, what this turn of the trick is for, or the turns of the line.
    const part = step?.part, count = center?.parts ?? n - 2
    const line = !step || (isGrip(step) && !(center?.turn || white)) ? ''
      : center?.through ? t(`Lines ${part}–${center.through} of ${count}`, `Linien ${part}–${center.through} von ${count}`)
      : center?.lastRound ? t(`Rounds ${part}–${center.lastRound} of ${count}`, `Runden ${part}–${center.lastRound} von ${count}`)
      : center?.partner ? t(`Round ${part} of ${count}`, `Runde ${part} von ${count}`)
      : t(`Line ${part} of ${count}`, `Linie ${part} von ${count}`)
    const together = (s: CenterPlan['steps'][number]) => !isCenter(s) && s.part === white?.part && s.goal !== 'grip'
    const told = trick || (slide && center) ? `<span aria-current="step">${centerWords(this.plan, index, center!)}</span>`
      : white && move ? moves.map((m, i) => together(steps[i])
        ? `<span ${i === index ? 'aria-current="step"' : i < index ? 'class="past"' : ''}>${m.replace("'", '′')}</span>` : '').filter(Boolean).join(' ') : ''
    // With Live, Find already shows what to do next, as on the 3×3.
    const upcoming = find && !fix ? isGrip(coming) ? turnWords(this.plan, index + 1).title : slideWords(this.plan, index + 1)?.title ?? instruction(moves[index + 1] as Move | LayerMove).replace(/\.$/, '') : ''
    const early = !!this.live && !!upcoming
    const shown = early && !isGrip(coming) ? moves[index + 1] : move
    $('main').innerHTML = `<section class="work learn white-line">
      ${back('line-back')}
      <div class="learn-live">
        ${this.live ? btn('learn-rescan', t('Re-scan', 'Neu scannen'), 'ScanLine', 'link') : ''}
        ${done ? '' : `<button class="btn link" data-action="learn-live" aria-pressed="${!!this.live}">${icon('Camera')} Live</button>`}
      </div>
      ${this.header()}
      <p class="plan${trick || (slide && center) ? ' told' : ''}">${[line, told].filter(Boolean).join(' · ')}</p>
      <h2>${words.title}</h2>${early ? `<strong class="find-action">${upcoming}</strong>` : ''}<p class="words"><span>${words.text}</span></p>
      <small>${upcoming && !early ? t(`Next: ${upcoming[0].toLowerCase()}${upcoming.slice(1)}.`, `Danach: ${upcoming}.`) : holding ? '' : `${dot(top)}${t(`${colorName(top)} on top`, `${colorName(top)} oben`)} · ${dot(facing)}${t(front + ' in front', front + ' vorne')}`}</small>
      <div class="cubes big-cubes">
        <div class="stage"><div id="model"></div></div>
        <div class="small-views${shown ? ' with-after' : ''}">
          ${shown ? restViews() : ''}
          <figure class="behind"><canvas></canvas><figcaption>${t('From behind', 'Von hinten')}</figcaption></figure>
          <figure class="line-top">${grid(side(state, 'U'))}<figcaption>${t('Your top', 'Deine Oberseite')}</figcaption></figure>
        </div>
      </div>
      <div class="row extras">${done ? btn('line-review', t('Review cube', 'Würfel prüfen'), 'ScanLine', 'link') : ''}</div>
      ${dock((fix && fixButton(fix.kind)) || next('line-next', done ? t('Solve the rest', 'Den Rest lösen') : holding ? ready() : find ? undefined : didIt()))}
    </section>`
    centerCurrent($('.plan'))
    centerCurrent($('.lesson-steps'))
    // What the camera waits for: on Find, the turn after it.
    const wait = find ? index + 1 : index, waiting = steps[wait]
    // Turns to come that may be made at once: the whole trick, or one more.
    const ahead: string[] = []
    for (let i = wait + 1; i < moves.length && ahead.length < 2 && moves[i] && !isGrip(steps[i]); i++) {
      const s = steps[i]
      if (ahead.length && (isCenter(s) ? s.first : s.trick !== 3)) break
      ahead.push(moves[i])
    }
    const gripping = first || isGrip(waiting), aimed = states[isGrip(waiting) ? wait + 1 : wait]
    const before = isGrip(waiting) ? states[wait] : first && this.initialHold && this.initialHold !== this.plan.hold
      ? inHold(this.plan.start, this.initialHold) : undefined
    const followingStep = first ? 0 : wait + 1
    const afterHold = followingStep + Number(isFind(steps[followingStep]))
    const following = moves[afterHold] && !isGrip(steps[afterHold]) ? [moves[afterHold]] : undefined
    if (this.screen?.index !== this.index) this.screen = { index: this.index, screen: {
      phase: gripping ? 'grasp' : done ? 'done' : 'turn',
      recover: true, verifying: !!this.trust && this.index >= this.trust.from && this.index < this.trust.from + 6, earlier: this.trust?.earlier, state: aimed, before, hold: centerOf(aimed, 'U') + centerOf(aimed, 'F'),
      move: gripping || done ? undefined : moves[wait], nextMoves: gripping ? following : done ? undefined : ahead,
    } }
    if (this.live) {
      const cubes = $('.white-line .cubes')
      this.live.show(cubes, this.screen.screen, this.page)
      this.live.showHands(cubes, before ? halfway(holdOf(before), holdOf(aimed)) : undefined)
    }
    const tiles = $('.line-top .grid').children
    const inner = Array.from({ length: n - 2 }, (_, i) => i + 1)
    const targets = holding ? [middle] : done ? inner.flatMap(r => inner.map(c => r * n + c)) : (center ?? white)!.target
    for (const s of targets) tiles[s]?.classList.add('target') // the others aren't on top
    // The sides that were on top and in front, as we hold the cube now.
    const from = before && [...'UF'].map(f => [...faces].find(g => centerOf(state, g) === centerOf(before, f))).join('')
    show(state, {
      steady: true, heads: true, move: shown, carry: holding ? from ?? 'BU' : undefined,
      markedTiles: holding ? [middle, 2 * n * n + middle] : done ? targets : fix
        // The marked pieces went along with the wrong turn.
        ? [...turnBig(Array.from(state, (_, i) => step.focus.includes(i) ? '1' : '0').join(''), fix.made)].flatMap((c, i) => c === '1' ? i : [])
        : step.focus,
      after: shown ? { state: turnBig(state, shown), ...restCanvases() } : undefined,
      behind: $<HTMLCanvasElement>('.behind canvas'),
    })
  }
}
