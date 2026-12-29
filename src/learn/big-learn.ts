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
import { BigLive, cubeFound } from './big-live'
import { centerOf, holdOf } from './big-visibility'
import { centerWords, findWords, gripWords, holdWords, isFind, isGrip, slideWords, trickWords, turnWords } from './center-words'
import { address, cubeOf, stepIn, stepName } from './big-address'
import { planLink, whenPlanned } from './big-wait'
import { centers, PLAN, whole, type CenterPlan } from './centers'
import { countLayerTurns, turnsLeftMarkup } from './turns-left'
import { HoldTrouble, holdTitle } from './hold-setup'
import { byCenter, local } from './method'

type Exit = (state: string, palette?: RGB[]) => void
// `back` leads to the cube we started with, the others go on with the result.
export type Exits = { back: Exit; review: Exit; solve: Exit; replace?: () => void }

// The last lesson of each size: its address after learn/5x5/, and the colors.
const key = (n: Big) => `learn${n}`
type Previous = { start: string; index: number }
const upright = (state: string) => turnBig(state, ...regrip(state, 'U', 'F'))
function saved(n: Big): { path: string; initialHold?: string; palette?: RGB[]; previous?: Previous[] } | undefined {
  try {
    const last = JSON.parse(localStorage.getItem(key(n)) ?? 'null')
    if (typeof last?.path === 'string') return last
  } catch {
    // Nothing we can go on with.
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
  get rescanning() { return !!this.live?.rescanning }
  get cameraMissing() { return !this.live?.canSetUp }
  private holdTrouble = new HoldTrouble()
  private screen?: { index: number; screen: BigScreen } // one screen per step, however often it is drawn
  private get settingUp() {
    return this.setupPending && this.index <= 0 && this.plan.moves.length > 0 && !!this.live?.canSetUp
  }

  constructor(
    private engine: Engine,
    private plan: CenterPlan,
    private redraw: () => void,
    private exits: Exits,
    public palette?: RGB[],
    private index = -1,
    private previous: Previous[] = [],
    // How far we have been, for the header, and the step shown last.
    private reach: { index: number; last?: number } = { index },
    private setupPending = index < 0,
  ) {}

  static open(engine: Engine, n: Big, path: string[], redraw: () => void, exits: Exits) {
    const start = cubeOf(path, n)
    if (!start || engine.bigProblems(start).length) return
    const plan = centers(start, n), index = stepIn(path, plan), last = saved(n)
    if (index === undefined) return
    const same = last?.path.split('/')[1] === start
    const lesson = new BigLearn(engine, plan, redraw, exits, same ? last!.palette : undefined, index)
    if (same) lesson.initialHold = last!.initialHold
    if (same && Array.isArray(last!.previous)) {
      // Steps of another version mean something else: begin those cubes again.
      const known = last!.path.split('/')[2] === PLAN
      lesson.previous = last!.previous.filter(p => typeof p?.start === 'string' && p.start.length === 6*n*n &&
        !/[^URFDLB]/.test(p.start) && !engine.bigProblems(p.start).length && Number.isInteger(p.index) && p.index >= -1)
        .map(p => known ? p : { start: p.start, index: -1 })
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
    const { moves, steps } = this.plan, step = steps[Math.max(0, this.index)] // the first hold is for the first step
    if (this.index === moves.length || !moves.length) return t('all centers done', 'alle Mitten fertig')
    if (step?.partner) return t('last two centers', 'die letzten zwei Mitten')
    const color = colorName(step?.center ?? 'U')
    return t(`${color.toLowerCase()} center`, `Mitte in ${color}`)
  }
  get start() {
    return this.plan.start
  }
  get cube() {
    return this.plan.states[Math.max(0, this.index)]
  }
  // The same as the scanner and the color editor hold it.
  get editable() { return upright(this.cube) }

  // One section per center, with the final pair sharing a section.
  private get stages() {
    const { steps, moves } = this.plan
    const list: { name: string; colors: string; from: number; key: string }[] = []
    for (const [i, s] of steps.entries()) {
      const key = s.center + (s.partner ?? '')
      if (list.some(l => l.key === key)) continue
      list.push({ key, from: i, colors: key, name: s.partner ? t('Last two', 'Die letzten zwei') : colorName(s.center) })
    }
    const ready = whole(this.plan.start)
    const earlier = [...(this.previous.length ? ready : ready.includes('U') ? 'U' : '')]
      .filter(color => !list.some(stage => stage.colors.includes(color)))
      .map(color => ({ key: color, from: -1, to: this.previous.length ? -1 : list[0]?.from ?? moves.length, colors: color, name: colorName(color) }))
    return [...earlier, ...list.map((l, i) => ({ ...l, to: list[i + 1]?.from ?? moves.length }))]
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
    const copy = new BigLearn(this.engine, this.plan, this.redraw, this.exits, this.palette, this.index, this.previous, this.reach, this.setupPending)
    copy.initialHold = this.initialHold
    copy.trust = this.trust
    copy.holdTrouble = this.holdTrouble
    return copy
  }

  // History can also arrive between two quick Left presses. Stay in
  // the running camera session while navigating within this same lesson.
  restoreLive(saved: BigLearn) {
    if (!this.live || saved.plan !== this.plan) return false
    this.live.rescanAction('learn-cancel-scan')
    this.cancelPlan()
    this.index = saved.index
    this.redraw()
    return true
  }

  // We went on after the learner's own turns, from this step. For a few more,
  // look out for a mistake. `earlier`: the cube before those turns.
  private trust?: { from: number; earlier: string }
  // Another thread plans from the learner's own turns. It gets ready with Live.
  private planner?: Worker
  private planning = false
  private getPlanner() {
    if (this.planner) return this.planner
    const planner = this.planner = new Worker(new URL('./replan-worker.ts', import.meta.url), { type: 'module' })
    planner.onerror = () => this.planner === planner && this.endPlanner()
    planner.postMessage({ n: this.plan.n })
    return planner
  }
  private endPlanner() {
    this.planner?.terminate()
    this.planner = undefined
  }
  private cancelPlan() {
    if (!this.planning) return
    this.endPlanner()
    this.planning = false
    this.screen = undefined // Live starts afresh on this one, too
  }

  dispose() {
    this.returning = undefined
    this.cancelPlan()
    this.endPlanner()
    this.live?.dispose()
    this.live = undefined
  }

  private rescannedAt?: number
  private scanFinished = false
  acceptScan(state: string, palette: RGB[] | undefined, open: () => void,
    inPlace?: { wanted: () => boolean; failed: () => void }) {
    const now = upright(state), { states, n } = this.plan
    const at = states.reduce((best, candidate, i) =>
      (best < 0 || Math.abs(i - this.index) < Math.abs(best - this.index)) && upright(candidate) === now ? i : best, -1)
    const go = () => {
      if (inPlace && !inPlace.wanted()) return
      this.cancelPlan()
      this.returning = undefined
      if (at < 0) {
        this.replan(centers(now, n), this.cube)
        if (inPlace && !this.plan.moves.length) this.index = 0
      } else if (at !== 0 || this.index >= 0 || inPlace && !this.plan.moves.length) this.index = at
      this.palette = palette ?? this.palette
      this.trust = undefined
      this.setupPending = false
      this.screen = undefined
      this.reach.last = undefined
      this.scanFinished = !!inPlace && this.index === this.plan.moves.length
      this.rescannedAt = !inPlace || this.scanFinished ? this.index : undefined
      open()
    }
    if (at < 0 && inPlace) whenPlanned(now, n, '', go, inPlace.wanted, inPlace.failed)
    else if (at < 0) planLink(now, n, go, 'cancel')
    else go()
  }

  private replan(plan: CenterPlan, earlier: string) {
    this.planning = false
    this.screen = undefined
    this.previous = [...this.previous, { start: this.plan.start, index: this.index }]
    this.initialHold = undefined
    this.plan = plan
    this.index = -1
    this.trust = { from: -1, earlier }
    this.reach = { index: -1 }
  }

  // Live knows the cube after the learner's own turns: plan from there. The
  // planner and the address use the scanner's hold, white up and green in front.
  // Keep the old place for Left, even after a reload.
  private resume(state: string) {
    if (this.planning || this.returning) return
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
      this.replan(plan, earlier)
      this.redraw()
    }
    // Planning takes a second or more on a phone, so another thread does it. Whoever
    // leaves this screen or goes on by hand has stopped waiting for it.
    const worker = this.getPlanner()
    this.planning = true
    worker.onmessage = ({ data }: MessageEvent<CenterPlan>) => {
      if (this.planning && this.planner === worker) go(data)
    }
    // Without the worker, better a short wait than no plan.
    worker.onerror = () => {
      if (!this.planning || this.planner !== worker) return
      this.endPlanner()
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
    if (this.live?.rescanAction(action)) {
      if (this.rescanning) {
        this.cancelPlan()
        this.returning = undefined
      }
      return
    }
    if (this.rescanning && action.startsWith('line-')) {
      if (action === 'line-back') this.live?.rescanAction('learn-cancel-scan')
      return
    }
    if (action === 'learn-log') return this.live?.save()
    if (action === 'learn-record') return this.live?.record()
    if (action === 'learn-undone') return this.live?.undone()
    if (action === 'learn-flip') return this.live?.flip()
    if (action === 'learn-live') {
      setLive(!this.live)
      if (this.live) this.dispose()
      return this.redraw()
    }
    if (action === 'line-back' && this.returning) return
    if (this.live?.needsHold) {
      if (action === 'line-next') {
        this.live.skipHold()
        return this.redraw()
      }
      if (action === 'line-back') this.live.skipHold()
    }
    const setup = this.settingUp
    if (action.startsWith('line-')) {
      this.setupPending = false
      this.rescannedAt = undefined
      this.returning = undefined
      this.cancelPlan()
    }
    if (action === 'line-back') {
      if (this.index < 0 || setup && this.index === 0) {
        const prev = this.previous.at(-1)
        if (!prev) return this.exits.back(this.plan.start, this.palette)
        return this.goBack(prev)
      } else this.index--
    } else if (action === 'line-next') {
      if (setup && this.index === 0 && !isGrip(this.plan.steps[0])) return this.redraw()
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

  // After a reload that lesson has to be planned again. They may do something else
  // until it's there.
  private returning?: Previous
  private goBack(prev: Previous) {
    this.returning = prev
    whenPlanned(prev.start, this.plan.n, 'line-back', () => {
      this.returning = undefined
      this.previous = this.previous.slice(0, -1)
      this.initialHold = undefined
      this.plan = centers(prev.start, this.plan.n)
      this.trust = undefined
      this.index = Math.min(prev.index, this.plan.moves.length)
      this.reach = { index: this.index }
      this.screen = undefined
      this.redraw()
    }, () => this.returning === prev, () => (this.returning = undefined))
  }

  mount(show: (state: string, options?: CubeOptions) => void) {
    if (this.rescannedAt !== this.index) this.rescannedAt = undefined
    this.remember()
    this.reach.index = Math.max(this.reach.index, this.index)
    usePalette(this.palette)
    const { n, moves, states, steps } = this.plan
    const first = this.index < 0, done = this.index === moves.length
    const index = Math.max(0, this.index)
    const step = steps[this.index]
    keepLive(key(n), this.plan.start)
    // The camera isn't needed at the end.
    if (done && !(this.scanFinished && this.live?.recordingActive)) this.dispose()
    else if (!done && liveOn() && !document.hidden) this.live ??= new BigLive(n, this.palette, count => {
      this.setupPending = false
      this.returning = undefined
      this.cancelPlan()
      // On a Find screen they already made the turn after it.
      const from = this.index + Number(isFind(this.plan.steps[this.index]))
      this.index = from + count + Number(count === 2 && this.screen?.screen.phase === 'grasp' && isFind(this.plan.steps[from + 1]))
      this.redraw()
    }, undefined, () => this.redraw(), state => this.resume(state), this.holdTrouble, {
      engine: this.engine,
      accept: (state, palette, ready, wanted, failed) => this.acceptScan(state, palette, () => {
        ready(this.scanFinished ? t('All centers are complete.', 'Alle Mitten sind fertig.')
          : t(`Continuing with the ${this.place}.`, `Weiter geht’s mit ${this.place}.`))
        this.exits.replace?.()
        this.redraw()
      }, { wanted, failed }),
    })
    if (this.live) this.getPlanner()
    const find = isFind(step) ? step : undefined
    const grip = isGrip(step) ? step : undefined
    const setup = this.settingUp
    const coming = steps[index + 1] // what comes after Find
    const wait = find ? index + 1 : index, waiting = steps[wait]
    const gripping = first || isGrip(waiting), aimed = states[!first && isGrip(waiting) ? wait + 1 : wait]
    const realign = !gripping && !done && (this.screen?.index === this.index
      ? this.live?.needsHold : this.live?.carriesHold(aimed))
    const holding = first || !!grip || !!realign
    // On a whole-cube turn, show where it leads.
    const planned = states[grip ? index + 1 : index]
    // Live saw another turn: show the way back from there.
    const fix = !holding && !done && this.screen?.index === this.index ? this.live?.fix : undefined
    const state = setup || realign ? aimed : fix?.hold ? inHold(fix.state, fix.hold) : fix?.state ?? planned
    const top = centerOf(state, 'U'), facing = centerOf(state, 'F')
    const move = holding ? undefined : fix?.hold ? local(fix.hold, byCenter(holdOf(fix.state), fix.move)) : fix?.move ?? (moves[this.index] || undefined)
    const middle = (n * n - 1) / 2
    const front = colorName(facing)
    // The side with the line: the last one can end up in front, or below for a while.
    const shownSide = done || holding ? 0 : Math.floor(step.target[0] / (n * n))
    const shownName = [t('Your top', 'Deine Oberseite'), t('Your right side', 'Deine rechte Seite'), t('Your front', 'Deine Vorderseite'),
      t('Your bottom', 'Deine Unterseite'), t('Your left side', 'Deine linke Seite'), t('Your back', 'Deine Rückseite')][shownSide]
    const trick = fix || first ? undefined : trickWords(this.plan, index)
    const slide = fix || first ? undefined : slideWords(this.plan, index)
    const words = first ? holdWords(this.plan)
      : grip ? grip.turn ? turnWords(this.plan, index) : gripWords(this.plan, index, grip)
      : find && !fix ? findWords(this.plan, index, find)
      : slide ?? (done ? {
        title: t('All six centers are done!', 'Alle sechs Mitten sind fertig!'),
        text: moves.length ? t('Every side has one color in the middle.', 'Jede Seite hat in der Mitte nur noch eine Farbe.')
          : t('Your centers are already complete.', 'Deine Mitten sind schon fertig.'),
      } : {
        title: instruction(move as Move | LayerMove),
        text: fix ? fixWords(fix.kind) : trick ?? centerWords(this.plan, index, step),
      })
    // Which line, what this turn of the trick is for, or the turns of the line.
    const part = step?.part, count = step?.parts ?? n - 2
    const line = !step || step.goal === 'direct' || (isGrip(step) && !step.turn) ? ''
      : step?.through ? t(`Lines ${part}–${step.through} of ${count}`, `Linien ${part}–${step.through} von ${count}`)
      : step?.lastRound ? t(`Rounds ${part}–${step.lastRound} of ${count}`, `Runden ${part}–${step.lastRound} von ${count}`)
      : step?.partner ? t(`Round ${part} of ${count}`, `Runde ${part} von ${count}`)
      : t(`Line ${part} of ${count}`, `Linie ${part} von ${count}`)
    const told = trick || slide ? `<span aria-current="step">${centerWords(this.plan, index, step)}</span>` : ''
    const total = countLayerTurns(moves, 0, i => isGrip(steps[i]))
    const left = done ? 0 : countLayerTurns(moves, index, i => isGrip(steps[i]))
    const leftSpan = turnsLeftMarkup(left, this.previous.length > 0 || left < total)
    // With Live, Find already shows what to do next, as on the 3×3.
    const upcoming = find && !fix ? isGrip(coming) ? turnWords(this.plan, index + 1).title : slideWords(this.plan, index + 1)?.title ?? instruction(moves[index + 1] as Move | LayerMove).replace(/\.$/, '') : ''
    const early = !!this.live && !!upcoming
    const shown = setup || realign ? undefined : early && !isGrip(coming) ? moves[index + 1] : move
    $('main').innerHTML = `<section class="work learn white-line">
      ${back('line-back')}
      <div class="learn-live">
        ${this.live && !done ? btn('learn-rescan', t('Re-scan', 'Neu scannen'), 'ScanLine', 'link') : ''}
        ${done ? '' : `<button class="btn link" data-action="learn-live" aria-pressed="${!!this.live}">${icon('Camera')} Live</button>`}
      </div>
      ${this.header()}
      <p class="plan${trick || slide ? ' told' : ''}">${[line, told, leftSpan].filter(Boolean).join(' · ')}</p>
      <h2>${setup || realign ? holdTitle(holdOf(state)) : words.title}</h2>${early && !setup && !realign ? `<strong class="find-action">${upcoming}</strong>` : ''}
      ${setup || realign ? '' : `<p class="words"><span>${words.text}</span></p>`}
      ${this.rescannedAt !== undefined && !(this.scanFinished && this.live) ? `<small role="status">${this.scanFinished
        ? t('Cube updated. All centers are complete.', 'Würfel aktualisiert. Alle Mitten sind fertig.') : cubeFound()}</small>` : ''}
      <small>${upcoming && !early && !setup && !realign ? t(`Next: ${upcoming[0].toLowerCase()}${upcoming.slice(1)}.`, `Danach: ${upcoming}.`) : holding || setup ? '' : `${dot(top)}${t(`${colorName(top)} on top`, `${colorName(top)} oben`)} · ${dot(facing)}${t(front + ' in front', front + ' vorne')}`}</small>
      <div class="cubes big-cubes${realign ? ' realign-hold' : ''}">
        <div class="stage"><div id="model"></div></div>
        <div class="small-views${shown ? ' with-after' : ''}">
          ${shown ? restViews() : ''}
          <figure class="behind"><canvas></canvas><figcaption>${t('From behind', 'Von hinten')}</figcaption></figure>
          <figure class="line-top">${grid(side(state, faces[shownSide]))}<figcaption>${shownName}</figcaption></figure>
        </div>
      </div>
      <div class="row extras">${done ? btn('line-review', t('Review cube', 'Würfel prüfen'), 'ScanLine', 'link') : ''}</div>
      ${dock((!setup && fix && fixButton(fix.kind)) || next('line-next', done ? t('Solve the rest', 'Den Rest lösen') : holding || setup ? ready() : find ? undefined : didIt()))}
    </section>`
    centerCurrent($('.plan'))
    centerCurrent($('.lesson-steps'))
    // What the camera waits for: on Find, the turn after it.
    // Turns to come that may be made at once: the whole trick, or one more.
    const ahead: string[] = []
    for (let i = wait + 1; i < moves.length && ahead.length < 2 && moves[i] && !isGrip(steps[i]); i++) {
      const s = steps[i]
      if (ahead.length && s.first) break
      ahead.push(moves[i])
    }
    const before = isGrip(waiting) ? states[wait] : first && this.initialHold && this.initialHold !== this.plan.hold
      ? inHold(this.plan.start, this.initialHold) : undefined
    const followingStep = first ? 0 : wait + 1
    const afterHold = followingStep + Number(isFind(steps[followingStep]))
    const following = moves[afterHold] && !isGrip(steps[afterHold]) ? [moves[afterHold]] : undefined
    if (this.screen?.index !== this.index) this.screen = { index: this.index, screen: {
      phase: gripping ? 'grasp' : done ? 'done' : 'turn',
      ...this.index < (this.reach.last ?? -1) ? { rewound: true, passed: [...new Set(states.slice(wait + 1, wait + 9))].slice(0, 6) } : {}, // the turn may still be done
      recover: true, verifying: !!this.trust && this.index >= this.trust.from && this.index < this.trust.from + 6, earlier: this.trust?.earlier, state: aimed, before, hold: centerOf(aimed, 'U') + centerOf(aimed, 'F'),
      move: gripping || done ? undefined : moves[wait], nextMoves: gripping ? following : done ? undefined : ahead,
    } }
    this.reach.last = this.index
    if (this.live) {
      const cubes = $('.white-line .cubes')
      this.live.show(cubes, this.screen.screen, this.page, setup ? () => this.action('line-next') : undefined)
      this.live.showHands(cubes, before ? halfway(holdOf(before), holdOf(aimed)) : undefined)
    }
    const tiles = $('.line-top .grid').children
    const inner = Array.from({ length: n - 2 }, (_, i) => i + 1)
    const targets = holding ? [middle] : done ? inner.flatMap(r => inner.map(c => r * n + c)) : step.target
    for (const s of targets) tiles[s - shownSide * n * n]?.classList.add('target')
    // The sides that were on top and in front, as we hold the cube now.
    const priorHold = realign ? this.live?.lessonHold : before && holdOf(before)
    const from = priorHold && [...priorHold].map(color => [...faces].find(g => centerOf(state, g) === color)).join('')
    show(state, {
      steady: true, heads: true, move: shown, carry: holding ? from ?? 'BU' : undefined,
      markedTiles: holding ? [middle, 2 * n * n + middle] : done ? targets : fix?.hold ? undefined : fix
        // The marked pieces went along with the wrong turn.
        ? [...turnBig(Array.from(state, (_, i) => step.focus.includes(i) ? '1' : '0').join(''), ...fix.made)].flatMap((c, i) => c === '1' ? i : [])
        : step.focus,
      after: shown ? { state: turnBig(state, shown), ...restCanvases() } : undefined,
      behind: $<HTMLCanvasElement>('.behind canvas'),
    })
  }
}
