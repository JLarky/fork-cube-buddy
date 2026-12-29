import './learn.css'
import { solved, startOf, type Engine, type RGB } from '../engine'
import { halfway, type CubeOptions } from '../cube'
import { hero } from '../home'
import type { Cue } from '../lines'
import { keepLive, liveOn, loadLive, setLive } from '../live-choice'
import { usePalette } from '../palette'
import { centerCurrent, dock } from '../turn-view'
import { longDemo } from '../practice'
import { blank, order, Setup, type Draft } from '../setup'
import { back, btn, icon, next, t } from '../ui'
import { byCenter, local } from './method'
import { Live } from './live'
import { holdTitle } from './hold-setup'
import type { Decision, Screen } from './follow-camera'
import { correctionScene, lessonScene, PlaceEdge, preview } from './edge'
import { crossHold, Regrasp, regrip, TurnOver } from './hold'
import { afterTurns, jump, nextStep, opening, reach, restart, settle, stepBar, stepOf } from './steps'
import { address, correction, fromAddress, load, now, save, type Cube } from './store'
import { addTurns, firstHold, history, turnHold, turnsAhead } from './track'
import { applyTurnsLeft, withTurnsLeft } from './turns-left'

type Callbacks = {
  changed: () => void // the page or what is on it
  speak: (cues: Cue[]) => void
  redraw: () => void
  restarted: () => void // redraw, as a new stop for browser Back
  shuffle: (start: string, palette: RGB[] | undefined, page: string, hold?: string) => void // mix the real cube
}

export const letterKey = `<dialog class="letter-key">
          <h3>How to read turns</h3>
          <p><b>U</b> top · <b>D</b> bottom · <b>F</b> front · <b>B</b> back · <b>L</b> left · <b>R</b> right</p>
          <p>Look straight at that side. A letter means a quarter turn clockwise.</p>
          <p><b>R′</b> goes counterclockwise. <b>R2</b> goes halfway around.</p>
          <p>A small letter like <b>f</b> moves two layers together, the front and the middle.</p>
          <form method="dialog"><button class="btn secondary">Close</button></form>
        </dialog>`

// One go at the cross, shared by its pages. Restart begins another, so going
// back to a page from before brings back how far we were then.
type Run = { cube?: Cube }
let latest: Run = {}
// Cache turns-left counts per cube state so redraws and camera frames never recompute.
const turnsCache = new Map<string, number | undefined>()
let turnsWarmed = false
const turnsKey = (cube: Cube) => [cube.start, cube.startHold ?? '', cube.before.join(''), cube.made.join('')].join('|')
function rememberTurns(key: string, count: number | undefined) {
  if (turnsCache.size >= 500) turnsCache.delete(turnsCache.keys().next().value!)
  turnsCache.set(key, count)
}

// The hold in which the first turn of the lesson on this cube comes, if they
// may just as well begin in it.
const beginning = (start: string): Cube => ({ start, before: [], made: [], hold: 'UF', step: 'yellow' })
export function lessonHold(engine: Engine, start: string) {
  const { startHold } = opening(engine, beginning(start))
  return startHold ? firstHold(engine, { ...beginning(start), startHold }) : crossHold
}

// Begin with this cube. Returns its page. After a shuffle we know how they hold it.
export function learnCube(engine: Engine, start: string, palette?: RGB[], setup?: Draft, hold = 'UF') {
  const cube: Cube = { ...beginning(start), palette, setup: setup && { ...setup, camera: undefined } }
  Object.assign(cube, opening(engine, cube))
  if (hold[0] === 'D') {
    // Yellow is on top already, so begin with the first turns.
    if (!cube.startHold || hold !== lessonHold(engine, start)) cube.startHold = hold
    cube.hold = cube.grip = hold
    cube.step = nextStep(history(engine, cube).at(-1)!)
  } else if (cube.step === 'yellow') cube.hold = cube.grip = hold
  save(engine, { cube, draft: undefined })
  latest = {}
  keepLive('learn', start)
  return address(cube)
}

// The new lessons, built from scratch next to the old ones (lessons.ts and
// teach.ts). So far: enter a cube, keep it, show it. Every page opens from its
// address and what is saved, so a reload and browser Back work the same way.
export class Learn {
  private invalid = false
  private live?: Live
  private holdReadyFor?: string
  get rescanning() { return !!this.live?.scanning }
  private automaticAt = -Infinity
  private yellowVerified = false
  private solvedAt?: number // when the end screen came up

  blockAdvance(repeat = false, at = performance.now()) {
    return (!!this.live && repeat) || at - this.automaticAt < 700
  }
  private setup?: Setup
  private ofCube = false // `setup` shows the starting cube of the lesson
  private before?: Draft
  private cube?: Cube
  private correction?: PlaceEdge
  private lesson?: TurnOver | Regrasp | PlaceEdge
  private savedAt = 0
  private sides = 0
  private forward = false // came here by going on, not by going back or reloading
  private passing?: number
  private pendingTurns?: number

  // `wanted` is the address under #learn/ to open when it is first needed.
  constructor(
    private engine: Engine,
    private cb: Callbacks,
    private wanted?: string,
    private run = latest,
  ) {}

  snapshot() {
    return new Learn(this.engine, this.cb, this.path, this.run)
  }
  dispose() {
    this.wanted = this.path
    this.close()
  }
  get page() {
    return this.path ? `learn/${this.path}` : 'learn'
  }
  private get path(): string {
    if (this.wanted !== undefined) this.open(this.wanted)
    return this.setup?.page ?? (this.cube ? address(this.cube) : '')
  }

  private open(path: string) {
    this.wanted = undefined
    this.close()
    latest = this.run
    const { cube, draft } = load(this.engine)
    if (draft?.before && abandoned(draft.setup, path)) {
      draft.setup = draft.before
      draft.before = undefined
      save(this.engine, { draft })
    }
    this.invalid = false
    if (!path) return
    if (path.startsWith('cube/')) {
      const typed = fromAddress(this.engine, path)
      if (!typed) {
        this.invalid = true
        return
      }
      const linked = settle(this.engine, typed)
      loadLive('learn', linked.start)
      // The same cube keeps its colors, review and progress from this tab.
      const same = cube?.start === linked.start
      const mine = same && cube.startHold === linked.startHold && cube.before.join('') === linked.before.join('')
      const past = this.run.cube?.start === linked.start ? this.run.cube : same ? cube : undefined
      const reached = past?.before.join('') === linked.before.join('') && past.startHold === linked.startHold ? past.reached : undefined
      // An address someone typed says what the cube is like. Only our own
      // pages, with a state from navigation.ts, can have undone turns.
      const ours = mine && (window.history.state?.buddy || address(cube) === path) ? cube : undefined
      const real = ours?.real ?? linked.made
      const grip = ours?.grip ?? linked.hold
      this.cube = reach(this.engine, { ...(same ? cube : {}), previous: mine ? cube.previous : undefined, ...linked, reached, real, grip })
      this.run.cube = this.cube
      save(this.engine, { cube: this.cube })
      this.prepare()
      return
    }
    const entered = draft?.setup ?? (cube && review(cube))
    const aimed = entered && aim(entered, path)
    if (!aimed) return
    // After turns the lesson's starting cube is no longer the one to shuffle.
    this.ofCube = draft ? !!aimed.ofCube : true
    this.setup = this.entry(aimed.source, this.ofCube && !!cube && turned(cube))
    this.setup.restore(aimed)
    this.before = draft?.before
  }
  // Which screen follows from the cube, so a reload opens the same one.
  private screen(cube: Cube): TurnOver | Regrasp | PlaceEdge {
    const { engine } = this
    const { made } = cube
    // Change the turns, and take the step that fits them.
    const go = (moves: string[], wish?: string, did = false) =>
      this.change(afterTurns(engine, cube, moves, wish, did))
    if (cube.step === 'yellow' && now(engine, cube) !== solved)
      return new TurnOver(
        cube,
        firstHold(engine, cube),
        (changes) => this.change(changes),
        () => go(made),
      )
    const here = history(engine, cube).at(-1)!
    const { finished, active, undo } = here
    const finding = cube.step.startsWith('find-')
    const cross = cube.step === 'cross'
    const yellow = here.yellow && cube.step === 'yellow-cross'
    const edges = here.edges && cube.step === 'yellow-edges'
    const corners = here.corners && cube.step === 'yellow-corners'
    const result = cube.step === 'layers' || yellow || edges || corners
    const twisting = cube.step.endsWith('twist-corners')
    const first = twisting && here.corners && active
    const skippedCorners = here.edges && !active && twisting
    const ended = !cross && !!finished && stepOf(finished) === cube.step
    const back = () => {
      if (cube.previous && !made.length && hold === cube.startHold && cube.step === nextStep(here)) {
        this.cube = cube.previous
        this.change({})
      } else if (first && finding) {
        if (!made.length) this.change({ step: 'yellow', hold: 'UF' })
        else if (hold === here.hold) this.change({ step: 'yellow-corners' })
        else this.change({ hold: here.hold })
      } else if (here.edges && (corners || cube.step === 'find-yellow-corners')) this.change({ step: 'yellow-edges' })
      else if (here.yellow && (edges || skippedCorners || (cube.step.endsWith('yellow-edges') && (finding || !here.find))))
        this.change({ step: 'yellow-cross' })
      else if (here.layers && (cube.step === 'find-yellow-cross' || yellow)) this.change({ step: 'layers' })
      else if (!result && !cross && !ended && here.find && !finding) this.change({ step: nextStep(here) })
      else if (!cross && here.cross) this.change({ step: 'cross' })
      else if (!cross && finished && !ended) this.change({ step: stepOf(finished) })
      else if (made.length) go(made.slice(0, -1), skippedCorners || cube.step === 'find-yellow-edges' ? 'yellow-edges' : cube.step)
      else this.change({ step: 'yellow' })
    }
    const { hold } = cube
    if (first && finding && hold !== first.plan.hold) {
      return new Regrasp(first.plan, here.at, hold, {
        done: hold => this.change({ hold, grip: hold }),
        back,
      })
    }
    if (!result && !cross && !finding && active && !ended && !undo && hold !== turnHold(active))
      return new Regrasp(active.plan, here.at, hold, {
        done: (hold) => this.change({ hold, grip: hold }),
        back,
      })
    // The first hold came straight from the scan, not from another front.
    const straight = !made.length && !cube.previous
    const old = !straight && !twisting && !result && !cross && !finding && !ended && !undo && active && !active.step && !active.half ? here.hold : hold
    const scene = lessonScene(here, ended, cube.step)
    if (finding && active) scene.preview = preview(active, hold)
    return new PlaceEdge(scene, hold, {
      did: (...moves) => go(addTurns(engine, cube, moves), cube.step, true),
      back: () => (old === hold ? back() : this.change({ hold: old })),
      next: () => {
        if ((cross || ended) && here.layers) return this.change({ step: 'layers' })
        if (cube.step === 'layers' && here.yellow) return this.change({ step: 'yellow-cross' })
        if (yellow && here.edges && active) return this.change({ step: 'yellow-edges' })
        if (edges && here.corners && active) return this.change({ step: 'yellow-corners' })
        this.change({ step: finding && active ? stepOf(active.plan) : nextStep(here) })
      },
    })
  }
  private prepare() {
    const cube = this.cube!
    this.lesson = this.screen(cube)
    this.correction = undefined
    const fix = correction(cube)
    if (!fix) return
    this.correction = new PlaceEdge(correctionScene(local(fix.hold, fix.move), fix.undo), fix.hold, {
      back: () => this.lesson?.action(this.lesson.back),
      next: () => {},
      did: move => {
        if (this.cube === cube) this.correct(move)
      },
    })
  }

  private correct(move: string) {
    const cube = this.cube!
    const fix = correction(cube)!
    const real = move === fix.move ? fix.after : [...cube.real!, move]
    this.change({ real, realStep: undefined, grip: fix.hold })
  }

  private change(changes: Partial<Cube>, redraw = this.cb.redraw) {
    const previous = this.cube!
    const updated = { ...previous, ...changes }
    if (!correction(updated)) updated.realStep = undefined
    else if (!correction(previous) && previous.start === updated.start) updated.realStep = previous.step
    this.cube = this.run.cube = reach(this.engine, updated)
    save(this.engine, { cube: this.cube })
    this.prepare()
    redraw()
  }
  private startLive() {
    return (this.live ??= new Live({ n: 3, engine: this.engine, advance: d => this.observed(d), redraw: this.cb.redraw }, this.cube!.palette))
  }
  private stopLive() {
    this.live?.dispose()
    this.live = undefined
    this.yellowVerified = false
    this.automaticAt = -Infinity
  }

  // An edge or a stage is done: go on after a look at it. Not after going back.
  private pass() {
    clearTimeout(this.passing)
    if (!this.forward) return
    this.passing = window.setTimeout(() => {
      if (document.hidden || this.live?.scanning) return this.pass()
      this.observed({ status: 'got', confirm: true })
    }, 2000)
  }

  private close() {
    clearTimeout(this.passing)
    clearTimeout(this.pendingTurns)
    this.pendingTurns = undefined
    this.forward = false
    this.stopLive()
    if (this.setup?.page === 'scan') this.keep()
    this.setup?.dispose()
    this.ofCube = false
    this.setup = this.before = this.cube = this.lesson = this.correction = undefined
  }
  private go(path: string) {
    this.open(path)
    this.cb.redraw()
  }

  // The scanner, color editor and review of the other modes.
  private entry(source: string, noShuffle = false) {
    return new Setup(
      this.engine,
      {
        speak: this.cb.speak,
        changed: () => {
          this.keep()
          this.cb.changed()
        },
        captured: () => {
          // A new side at once, better pictures of the known ones now and then.
          const sides = this.setup?.save().tracker?.tracks.length ?? 0
          if (sides !== this.sides || performance.now() - this.savedAt > 1000) this.keep()
        },
        cancel: () => {
          if (this.cube) return this.go(address(this.cube))
          this.go(this.setup?.page === 'scan' && this.before?.mode === 'review' ? 'review' : '')
        },
        begin: (start, palette, action) => {
          if (!this.engine.valid(start)) return
          if (action === 'shuffle') return this.cb.shuffle(start, palette, this.page)
          if (this.cube) {
            this.setup!.dispose()
            this.setup = undefined
            save(this.engine, { draft: undefined })
            return this.observed({ status: 'got', state: start })
          }
          const path = learnCube(this.engine, start, palette, this.setup!.save())
          this.run = latest
          this.setup!.dispose()
          this.setup = undefined
          this.go(path)
        },
        jump: () => {}, // only for checks against a plan
      },
      source,
      undefined,
      false,
      undefined,
      t('Use this cube', 'Diesen Würfel nehmen'),
      noShuffle,
    )
  }
  private draft(): Draft {
    return { ...this.setup!.save(), ofCube: this.ofCube || undefined }
  }
  private keep() {
    const setup = this.draft()
    this.savedAt = performance.now()
    this.sides = setup.tracker?.tracks.length ?? 0
    if (started(setup) && setup.mode !== 'scan') this.before = undefined
    // Just looking at the saved cube again is not a new one.
    const { cube } = load(this.engine)
    const same = cube?.setup && JSON.stringify(cube.setup) === JSON.stringify({ ...setup, ofCube: undefined })
    save(this.engine, { draft: same ? undefined : { setup, before: this.before } })
  }

  private observed({ moves, confirm, state }: Decision) {
    const cube = this.cube!
    this.holdReadyFor = state ?? cube.start
    this.forward = true
    const lesson = this.correction ?? this.lesson
    this.automaticAt = performance.now()
    this.yellowVerified = !!confirm && lesson instanceof TurnOver && !lesson.held
    if (state) {
      if (this.correction && state === now(this.engine, { ...cube, made: cube.real! })) return this.cb.redraw()
      if (state === now(this.engine, cube)) return this.change({ real: cube.made })
      const fresh: Cube = {
        start: state, before: [], made: [], real: [], step: '', palette: cube.palette,
        hold: cube.hold, grip: cube.grip,
        previous: { ...cube, previous: undefined },
      }
      // Go on from the yellow-up hold in their hands, or turn it over once.
      const held = cube.hold.startsWith('D')
      fresh.startHold = held ? cube.hold : opening(this.engine, fresh).startHold ?? crossHold
      if (!held) fresh.hold = firstHold(this.engine, fresh)
      fresh.step = nextStep(history(this.engine, fresh).at(-1)!)
      this.run = latest = {}
      this.cube = fresh
      this.change({}, this.cb.restarted)
    } else if (moves && lesson instanceof PlaceEdge) {
      if (this.correction) return this.correct(moves[0])
      const made = addTurns(this.engine, cube, moves)
      const hold = lesson.scene.preview?.target ?? cube.hold
      this.change(afterTurns(this.engine, { ...cube, hold }, made, cube.step, true))
    } else if (confirm) {
      if (lesson instanceof Regrasp) lesson.action('grasp-done')
      if (lesson instanceof TurnOver && lesson.held && this.live?.wrongHold) return this.cb.redraw()
      if (lesson instanceof TurnOver) lesson.action(lesson.held ? 'hold-next' : 'hold-done')
      if (lesson instanceof PlaceEdge) {
        const target = lesson.scene.preview?.target
        if (target) this.change({ hold: target, grip: target, step: cube.step.slice(5) })
        else lesson.action('edge-next')
      }
    }
  }

  action(action: string) {
    const forward = ['edge-next', 'edge-did', 'grasp-done', 'hold-next', 'hold-done'].includes(action)
    if (this.rescanning && (forward || action.endsWith('-back'))) {
      if (!forward) this.live?.action('learn-cancel-scan')
      return
    }
    if (forward && this.blockAdvance()) return
    if (forward && this.live?.settingUp) {
      this.holdReadyFor = this.cube!.start
      if (action === 'edge-did') return this.cb.redraw()
    }
    if (action === 'learn-letters') return document.querySelector<HTMLDialogElement>('.letter-key')?.showModal()
    if (action === 'learn-mix') {
      this.action('manual')
      return this.setup?.action('randomize')
    }
    if (action === 'learn-shuffle') {
      // The press or turn that solved the cube, or a second one right after it, was not meant for this.
      if (performance.now() - (this.solvedAt ?? 0) < 700) return
      const { hold, grip, palette, made } = this.cube!
      // Without a turn, nobody has seen how they hold it.
      return this.cb.shuffle(now(this.engine, this.cube!), palette, this.page, made.length ? grip ?? hold : undefined)
    }
    if (action === 'learn-return') {
      const cube = this.cube!
      const made = cube.real!
      const here = history(this.engine, { ...cube, made }).at(-1)!
      const step = cube.realStep ?? nextStep(here)
      return this.change({ made, hold: cube.realStep ? cube.grip ?? here.hold : here.hold, step })
    }
    if (action === 'learn-side-scan' || action === 'learn-enter-current') {
      this.stopLive()
      this.setup = this.entry(action === 'learn-side-scan' ? 'scan' : 'manual')
      return this.cb.redraw()
    }
    if (action === 'learn-cancel-scan' && !this.live?.scanning) return
    if (['learn-live', 'learn-rescan', 'learn-cancel-scan'].includes(action)) {
      document.querySelector<HTMLButtonElement>('[data-action=learn-rescan]')?.blur()
      if (action !== 'learn-cancel-scan') setLive(action === 'learn-rescan' || !this.live)
      if (action === 'learn-live') {
        if (this.live) this.stopLive()
        return this.cb.redraw()
      }
      return this.startLive().action(action)
    }
    if (this.live?.action(action)) return
    this.yellowVerified = false
    this.forward = ['edge-did', 'edge-next', 'grasp-done', 'hold-next'].includes(action)
    this.live?.leaving(action.endsWith('-back') ? 'back' : 'button or key')
    if (action === 'edge-did' || action === 'hold-next') this.live?.confirm(this.cube!.hold)
    if (action === 'hold-done' && this.lesson instanceof TurnOver) this.live?.confirm(this.lesson.target)
    if (action === 'grasp-done' && this.lesson instanceof Regrasp) this.live?.confirm(this.lesson.plan.hold)

    if (action === 'scan' || action === 'manual') {
      const current = this.setup ? this.draft() : load(this.engine).draft?.setup
      this.close()
      this.before = current && started(current) ? current : undefined
      this.setup = this.entry(action)
      this.cb.redraw()
    } else if (action === 'learn-cube') {
      const { cube } = load(this.engine)
      this.go(cube ? address(cube) : '')
    } else if (action === 'learn-draft') {
      const draft = load(this.engine).draft
      this.go(draft ? pageOf(draft.setup) : '')
    } else if (action === 'learn-change') {
      save(this.engine, { draft: undefined })
      this.go('review')
    } else if (action === 'learn-restart') {
      this.run = latest = {}
      this.change(restart(this.engine, this.cube!), this.cb.restarted)
    } else if (action.startsWith('learn-step-'))
      this.change(jump(this.engine, this.cube!, action.slice('learn-step-'.length)))
    else if (this.setup) this.setup.action(action)
    else (this.correction ?? this.lesson)?.action(action)
  }

  private turnsLeft(cube: Cube): number | undefined {
    const key = turnsKey(cube)
    if (turnsCache.has(key)) return turnsCache.get(key)
    const started = cube.made.length > 0 || !!cube.previous
    if (!turnsWarmed) {
      clearTimeout(this.pendingTurns)
      // Building the pair distance tables takes ~170 ms on the first call, so wait until after paint.
      this.pendingTurns = window.setTimeout(() => {
        this.pendingTurns = undefined
        if (!this.cube || this.setup || turnsKey(this.cube) !== key) return
        const count = turnsAhead(history(this.engine, cube).at(-1)!)
        turnsWarmed = true
        rememberTurns(key, count)
        const section = document.querySelector<HTMLElement>('main .work.learn')
        if (section && count !== undefined) applyTurnsLeft(section, count, started)
      }, 0)
      return undefined
    }
    const count = turnsAhead(history(this.engine, cube).at(-1)!)
    rememberTurns(key, count)
    return count
  }

  mount(show: (state: string, options?: CubeOptions) => void) {
    clearTimeout(this.passing)
    if (this.setup) return this.setup.render()
    const main = document.querySelector('main')!
    if (this.cube) {
      const lesson = this.correction ?? this.lesson!
      const { real, grip } = this.cube
      const hold = this.correction ? grip ?? this.cube.hold : this.cube.hold
      const match = regrip(grip ?? hold, hold)
      const state = now(this.engine, this.correction ? { ...this.cube, made: real! } : this.cube)
      usePalette()
      const done = lesson instanceof PlaceEdge && lesson.scene.solved
      this.solvedAt = done ? this.solvedAt ?? performance.now() : undefined
      const placed = lesson instanceof PlaceEdge ? lesson.scene.next && !lesson.scene.preview
        : lesson instanceof TurnOver && lesson.held && this.yellowVerified
      if (placed) this.pass()
      keepLive('learn', this.cube.start)
      // The camera isn't needed at the end, except to look for another cube.
      if (done && !this.live?.scanning && !this.live?.recordingActive) this.stopLive()
      else if (liveOn() && !document.hidden) this.startLive()
      const fresh = done && !this.cube.made.length
      const change = t('Edit starting cube', 'Würfel ändern')
      const toggle = `<div class="learn-live">
        <button class="btn link" data-action="learn-rescan" aria-pressed="${!!this.live?.rescan}">${icon('ScanLine')} Re-scan</button>
        ${done ? '' : `<button class="btn link" data-action="learn-live" aria-pressed="${!!this.live}">${icon('Camera')} Live</button>`}
        ${fresh ? '' : `<button class="btn link" data-action="learn-change" aria-label="${change}" title="${change}">${icon('Pencil')}</button>`}</div>`
      const turnsLeft = done ? undefined : this.turnsLeft(this.cube)
      const turned = this.cube.made.length > 0 || !!this.cube.previous
      main.innerHTML = `<section class="work learn${done ? ' complete' : ''}">
        ${back(lesson.back)}${toggle}
        ${stepBar(this.engine, this.cube)}
        ${withTurnsLeft(lesson.render(match && `<small class="match">To match on your cube, ${match}</small>`, !!this.live), turnsLeft, turned)}
        ${fresh ? `<div class="row">${btn('learn-mix', 'Show an example cube', 'Puzzle')}${btn('manual', 'Enter another cube', 'Pencil')}</div>`
          : ''}
        ${done ? dock(next('learn-shuffle', fresh ? 'Shuffle my cube' : 'Shuffle again')) : ''}
        ${letterKey}
      </section>`
      const steps = main.querySelector<HTMLElement>('.lesson-steps')
      if (steps) centerCurrent(steps)
      if (this.live) {
        const screen: Screen = { state, hold, phase: 'done', anchor: !!this.correction }
        if (lesson instanceof PlaceEdge) {
          if (lesson.scene.move) {
            screen.phase = 'turn'
            if (lesson.scene.centerMove && !lesson.scene.undo && hold[0] !== 'D' && hold[0] !== 'U') screen.wideGrip = true
            if (lesson.scene.move.startsWith('f')) screen.wideTurn = true
            screen.move = lesson.scene.centerMove ?? byCenter(hold, lesson.scene.move)
            screen.nextMoves = lesson.scene.nextMoves
            screen.halves = lesson.scene.halves
            screen.hold = lesson.scene.middle?.hold ?? hold
          } else if (lesson.scene.preview) {
            const { target, move, rest, wide } = lesson.scene.preview
            screen.phase = 'turn'
            screen.find = true
            screen.target = target
            screen.move = move
            screen.nextMoves = rest
            screen.wideTurn = wide
          } else if (lesson.scene.next) screen.phase = 'placed'
        } else if (lesson instanceof Regrasp) {
          screen.phase = 'grasp'
          screen.target = lesson.plan.hold
        } else if (lesson instanceof TurnOver) {
          if (lesson.held && this.yellowVerified) screen.phase = 'placed'
          else {
            screen.phase = 'yellow'
            screen.target = lesson.target
          }
        }
        const stage = main.querySelector('.stage')!
        if (!stage.parentElement!.classList.contains('cubes')) {
          const row = document.createElement('div')
          row.className = 'cubes'
          stage.replaceWith(row)
          row.append(stage)
        }
        const half = screen.target ? halfway(hold, screen.target) : undefined
        const setup = !done && !this.rescanning && this.live.canSetUp && !turned && this.holdReadyFor !== this.cube.start &&
          (screen.phase !== 'placed')
        if (setup) main.querySelector('h2')!.textContent = holdTitle(screen.target ?? screen.hold)
        this.live.show(stage.parentElement!, screen, address(this.cube), setup ? () => {
          this.holdReadyFor = this.cube!.start
          this.cb.redraw()
        } : undefined, half)
      }
      return show(state, { orientation: hold, heads: true, ...lesson.options(!!this.live) })
    }
    const { cube, draft } = load(this.engine)
    usePalette()
    const unfinished = draft && started(draft.setup) ? draft.setup.mode : undefined
    main.innerHTML = hero(
      'Learn <br><em>v2</em>',
      t(
        this.invalid ? 'This cube link is invalid. Any saved cube is listed separately below.' : 'Show me your cube first. I’ll remember it, even when you close this page.',
        'Zeig mir zuerst deinen Würfel. Ich merke ihn mir, auch wenn du die Seite schließt.',
      ),
      unfinished &&
        btn(
          'learn-draft',
          unfinished === 'scan'
            ? t('Finish scanning', 'Fertig scannen')
            : unfinished === 'paint'
              ? t('Finish entering colors', 'Farben fertig eingeben')
              : t('Check the cube you entered', 'Eingegebenen Würfel prüfen'),
          'Pencil',
          'link',
        ),
      cube && next('learn-cube', t('Continue: ' + resumeLabel(this.engine, cube), 'Mit diesem Würfel weiter')),
    )
    show(cube ? now(this.engine, { ...cube, made: cube.real ?? cube.made }) : this.engine.apply(solved, longDemo))
  }
}

const started = (d: Draft) =>
  d.mode === 'scan' && !d.retaking ? !!d.tracker?.tracks.length : d.state !== blank
// Leaving a new scan for the review it started from, or before any input.
const abandoned = (d: Draft, path: string) =>
  path === 'review' ? d.mode === 'scan' && !d.retaking : (!path || path.startsWith('cube/')) && !started(d)

const turned = ({ before, made, real = made }: Cube) => before.length + real.length > 0
const review = (cube: Cube): Draft =>
  cube.setup ?? {
    source: 'manual',
    mode: 'review',
    editing: false,
    state: cube.start,
    face: 'F',
    paint: 'F',
    history: [],
    samples: {},
    centers: cube.palette,
    retaking: false,
    lowConfidence: false,
  }
// The same addresses as Setup gives its pages.
function pageOf(d: Draft) {
  if (d.mode !== 'paint') return d.mode
  if (d.editing) return 'edit'
  const index = order.indexOf(d.face)
  return index ? `colors/${index + 1}` : 'colors'
}

// The draft as the page at `path` shows it, which is usually where it was
// left. Never open the camera or an unfinished review from a mere address.
function aim(d: Draft, path: string): Draft | undefined {
  if (path === 'scan') return d.mode === 'scan' ? d : aim(d, pageOf(d))
  if (d.mode === 'scan' && !d.retaking) return
  if (path === pageOf(d) && (d.mode === 'paint' || !d.state.includes('?'))) return d
  // Back from editing one side drops its changes, like the button does.
  if (d.mode === 'paint' && d.editing && path !== 'edit' && d.history.length) d = { ...d, state: d.history[0] }
  const colors = /^colors(?:\/([2-6]))?$/.exec(path)
  if (colors && d.beforeRandom) d = { ...d, ...d.beforeRandom, beforeRandom: undefined }
  d = { ...d, retaking: false, editing: path === 'edit', history: [] }
  const incomplete = [...order].findIndex((f) => d.state.slice(startOf(f), startOf(f) + 9).includes('?'))
  if (incomplete < 0 && (path === 'review' || (colors && d.centers))) return { ...d, mode: 'review' }
  if (incomplete < 0 && path === 'edit') return { ...d, mode: 'paint', paint: d.face }
  if (path !== 'review' && path !== 'edit' && !colors) return
  const wanted = colors ? Number(colors[1] ?? 1) - 1 : 5
  const face = order[incomplete < 0 ? wanted : Math.min(wanted, incomplete)]
  return { ...d, mode: 'paint', editing: false, face, paint: face }
}

function resumeLabel(engine: Engine, cube: Cube) {
  if (correction(cube)) return 'match your cube'
  if (now(engine, cube) === solved) return 'solved cube'
  if (cube.step === 'yellow') return 'yellow on top'
  if (cube.step === 'cross' || !cube.step.includes('-') && cube.step !== 'layers') return 'white cross'
  if (cube.step === 'layers') return 'first two layers'
  const step = cube.step.replace(/^find-/, '')
  return step.startsWith('yellow-') || step === 'twist-corners' ? step.replace('-', ' ') : step + ' pair'
}
