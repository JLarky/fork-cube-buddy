import { PosePage } from './pose/page'
import '@fontsource-variable/chivo/wght.css'
import '@fontsource-variable/chivo/wght-italic.css'
import '@fontsource/bowlby-one/latin-400.css'
import '@fontsource/space-mono/latin-700.css'
import './style.css'
import { watchUpdates } from './pwa'
import { Cube, type CubeOptions } from './cube'
import { coachCue, cueText, trickName } from './coach'
import { narrate } from './speech'
import { drills, shortDemo, longDemo, practicePicker, type Drill } from './practice'
import { lines, milestones, stages, type Cue, type Move, type LayerMove } from './lines'
import { usePalette, colorCue, lastPalette } from './palette'
import { createEngine, side, solved, solved2 } from './engine'
import { bigSize, setSize, size, small, solvedCube, type Big, type Size } from './size'
import {
  $,
  back,
  btn,
  colorName,
  cubeStyle,
  dot,
  grid,
  header,
  icon,
  type Icon,
  language,
  next,
  t,
  tool,
  turnWords,
} from './ui'
import {
  branch,
  canPick,
  explain,
  gripInstruction,
  instruction,
  isBig,
  inverse,
  localMove,
  plan,
  stageName,
  milestone,
  trickLesson,
  type Kind,
  type Progress,
} from './lessons'
import { TrickPicker, activeTrick, holdLabel, trickExample, trickGuide } from './tricks'
import { trickTitle, trickBeat } from './trick-copy'
import {
  hunt,
  huntView,
  judge,
  lessonKey,
  lessonView,
  looks,
  phaseBar,
  teach,
  underside,
  type Found,
  type Lesson,
} from './teach'
import type { Trick } from './engine'
import { findPattern, patterns, picker } from './patterns'
import { randomCube, Setup, type SetupCallbacks } from './setup'
import { Setup2 } from './setup2'
import { BigSetup, type BigCallbacks, type BigCheck } from './big'
import { recordButton } from './record-big'
import { afterHold, byCenters, rotation, turnFixed } from './shuffle-hold'
import { gradeBig } from './big-grade'
import { easyTurns, layersOnly, limits3, shuffleBig } from './shuffle'
import { sizeOf, turnBig } from './big-moves'
import { didIt, ready, restCanvases, restViews, turnedBack, turnLetters } from './turn-view'
import { search } from './search'
import { Live } from './live'
import { Live2 } from './live2'
import { keepLive, liveChoice, liveOn, loadLive, setLive, useChoice } from './live-choice'
import { applyTurns, correction, currentHold, finishRegrasp, stepBack, TurnsLive } from './live-turns'
import { Transcript } from './transcript'
import { Speed } from './speed'
import { Library } from './library'
import { look } from './learn/look'
import { BigLearn, type Exits } from './learn/big-learn'
import { steady } from './learn/big-visibility'
import { BigStart } from './learn/big-start'
import { cubeOf } from './learn/big-address'
import { planLink, whenPlanned } from './learn/big-wait'
import { centers, planned, prepare as prepareLesson } from './learn/centers'
import { Learn, learnCube, lessonHold } from './learn/learn'
import { local } from './learn/method'
import { mountShuffle } from './learn/shuffle'
import { stepKey } from './learn/step-page'
import { HoldTrouble } from './learn/hold-setup'
import { rescanKey } from './learn/rescan'
import { bigMix, home, startPage, type Resume } from './home'
import { Navigation } from './navigation'
import './turn-view.css'

const main = $('main')
const holder = document.createElement('div')
holder.className = 'scene'
let model: Cube | undefined
let sound = localStorage.sound === 'true'
let preferNotation = localStorage.notation === 'true'
// Older versions could save both switches as on. The turn coach was opt-in,
// whereas the teacher was on by default. Preserve that explicit choice.
type Explanation = 'teacher' | 'coach' | 'none'
let explanation: Explanation =
  localStorage.teaching === 'true' ? 'coach' : localStorage.explain === 'false' ? 'none' : 'teacher'
function setExplanation(mode: Explanation) {
  explanation = mode
  localStorage.explain = String(mode === 'teacher')
  localStorage.teaching = String(mode === 'coach')
}
// Where the learner is in the lesson of one trick. Only its turn frames
// move the playhead; everything else is talk about the cube as it is.
let lesson:
  | {
      start: number // the playhead at the lesson's first turn
      frame: number
      found?: Found
      from?: string // the grip of the search that led here
      long?: boolean
      answer?: number
      wrong?: number[]
      mistake?: boolean
      tried?: boolean
    }
  | undefined
let hunting: { note?: string; list?: boolean; ready?: boolean; selected?: Trick } = {}
let huntNext: typeof hunting = {} // how the next search opens
const transcript = new Transcript()
let narration: (Cue | LayerMove)[] = []
let live: Live | Live2 | TurnsLive | undefined
let passing: number | undefined // the timer of a screen that goes on by itself
let passedAt = -Infinity
let arrived = -1 // the turn after which we came to a finished stage
let returned = false // back on the hold screen: Live must not leave it again
let setup: Setup | Setup2 | BigSetup | undefined
let choices: { source: 'solved' | 'pattern' | 'scanned'; cube: Progress } | undefined
let searching: { cancel: () => void; retry: () => void; failed?: boolean; shuffle?: boolean; leave?: () => void } | undefined
let session: ReturnType<typeof plan> | undefined
let lastMix: Progress | undefined
let shuffleRescanned = false
let shuffleSetup = false
let shuffleTrouble: HoldTrouble | undefined
let section: Library | Speed | Learn | BigLearn | BigStart | PosePage | undefined
// Suspend the case picker (including its training round) while the normal
// scanner, search and lesson screens own rendering and input.
let pllSetup: { speed: Speed; id: string; title: string; state: string; hold: string; notation: boolean } | undefined
let pickerState: TrickPicker | undefined
let view:
  | 'home'
  | 'solver'
  | 'lessons'
  | 'practice'
  | 'try'
  | 'hold'
  | 'turn'
  | 'milestone'
  | 'tricks'
  | 'teach'
  | 'own'
  | 'done' = 'home'
let exampleStep = 0
let detail: 'play' | 'result' | 'why' | 'goal' | 'example' = 'play'

const reloadIfUpdated = watchUpdates(() => view === 'home' && !section && !setup && !choices && !searching)
const engine = await createEngine()
const scramble = engine.apply(solved, longDemo)
const scramble2 = engine.apply(solved2, "R U2 F' R U' F2 R' U R2 F")

const navigation = new Navigation(openAnchor)

function closeSection() {
  if (!(section instanceof Library)) section?.dispose()
  section = undefined
}
function leavePage(withinGuide = false) {
  shuffleRescanned = false
  shuffleSetup = false
  shuffleTrouble = undefined
  arrived = -1
  closeSection()
  pllSetup = undefined
  if (withinGuide) live?.reset()
  else stopLive()
  closeSetup()
  searching?.cancel()
  searching = undefined
}

// Only these entry points are meaningful without the originating lesson.
// The pose lab requests camera access on entry. Lesson links stay manual.
function openAnchor(name: string) {
  leavePage()
  // #2x2/solver opens the 2x2. Other screens are 3x3 only, and a bare
  // anchor keeps whichever cube we used last.
  const [first, ...rest] = name.split('/')
  if (first === '5x5' || first === '7x7') {
    setSize(first === '5x5' ? 5 : 7)
    name = rest.join('/')
    // A solve in progress is saved. A review or a search can't be reopened.
    if (name === 'solve' && resumable()) return resume()
    if (name !== 'solver') name = ''
  } else if (first === '2x2') {
    name = rest.join('/')
    setSize(['', 'solver', 'patterns', 'patterns/undo', 'colors'].includes(name) ? 2 : 3)
  } else if (first === 'learn' && (rest[0] === '5x5' || rest[0] === '7x7')) {
    setSize(rest[0] === '5x5' ? 5 : 7)
  } else if (name) setSize(3)
  // Learn v2 has no page that offers to go on with its shuffle, so do that.
  if (name === 'solve' && savedRoute()?.learn !== undefined) return resume()
  choices = session = lastMix = pickerState = undefined
  view = name === 'practice' || name === 'lessons' || name === 'solver' ? name : 'home'
  detail = 'play'
  const [place, ...path] = name.split('/')
  if (place === 'speed') section = new Speed(render, path)
  if (place === 'pose' && ['3','5','7'].includes(path[0])) section = new PosePage(Number(path[0]))
  if (place === 'learn' && bigSize()) {
    const n = bigSize()!
    const cube = cubeOf(path.slice(1), n)
    if (n === 7 && cube && !planned(cube, n) && !engine.bigProblems(cube).length) return planLink(cube, n, () => openAnchor(name))
    loadLive(`learn${n}`, path[2] ?? '')
    section = BigLearn.open(engine, n, path.slice(1), render, lessonExits(n, true)) ??
      bigStart(n, path.length > 1 && !['scan', 'review'].includes(path[1]))
  } else if (place === 'learn') section = new Learn(engine, { changed: rememberPage, speak, redraw: render, restarted, shuffle: shuffleLearned }, path.join('/'))
  if (name === 'library' || name.startsWith('library/')) {
    section = new Library(engine, () => go('lessons'), render, name.split('/')[1])
  }
  if (name === 'colors') return openSetup('manual')
  if (name === 'patterns' || name === 'patterns/undo') {
    choices = {
      source: name === 'patterns' ? 'solved' : 'pattern',
      cube: { start: solvedCube(), practice: false, index: 0 },
    }
  }
  render()
}

const bigStart = (n: Big, invalid = false) =>
  new BigStart(engine, n, {
    enter: (manual) => {
      closeSection()
      setup = learnBig(n, manual)
      render()
    },
    open: (lesson) => {
      loadLive(`learn${n}`, lesson.start)
      openLesson(lesson)
    },
    redraw: render,
    exits: lessonExits(n, true),
  }, invalid)
function openLesson(lesson: BigLearn) {
  leavePage()
  session = undefined
  section = lesson
  render()
}
// Back leads the way we came: from Learn v2, or from a cube in the solver.
function lessonExits(n: Big, learning: boolean): Exits {
  const review = (start: string, palette?: Progress['palette']) => {
    closeSection()
    return reviewCube({ start, palette, index: 0, practice: false })
  }
  return {
    replace: () => navigation.replaceNext(),
    back: (start, palette) => {
      if (learning) {
        closeSection()
        setup = learnBig(n, true).open(start, palette)
      } else review(start, palette)
      render()
    },
    review: (state, palette) => {
      review(state, palette)
      render()
    },
    solve: (state, palette) => review(state, palette).action('big-solve'),
  }
}
// Scan or enter a cube for the lesson. Leaving leads to the page of Learn v2.
const learnBig = (n: Big, manual: boolean, cancel = () => openAnchor(`learn/${n}x${n}`)) => {
  session = undefined
  view = 'home'
  return scanBig(n, manual, undefined, cancel)
}

function scanBig(n: Big, manual: boolean, check?: BigCheck, leave?: () => void, rescan?: BigCallbacks['rescan']) {
  const jump = (index: number) => {
    const { progress } = session!
    delete progress.corrections
    progress.index = index
    if (progress.route?.shuffle) progress.route.ask = index
    go('hold')
  }
  const cancel = leave ?? (() => {
    closeSetup()
    render()
  })
  const shuffle = (start: string, palette?: Progress['palette']) =>
    startShuffle({ start, practice: false, index: 0, palette }, leave ? { learn: '' } : fromLearn())
  const learn = (state: string, palette?: Progress['palette']) => {
    whenPlanned(state, n, 'big-learn', () => openLesson(new BigLearn(engine, centers(state, n), render, lessonExits(n, !!leave), palette)))
  }
  prepareLesson(n) // while they scan
  return new BigSetup(engine, { changed: rememberPage, speak, cancel, show, begin: start, shuffle, jump, learn, rescan }, n, check, manual, !!leave)
}

function pageName() {
  if (section instanceof BigLearn || section instanceof BigStart) return section.page
  if (setup instanceof BigSetup) return setup.page
  const name = screenName()
  if (size() === 3) return name
  const prefix = `${size()}x${size()}`
  return name ? `${prefix}/${name}` : prefix
}
function screenName() {
  if (section) return section.page
  if (searching) return 'search'
  if (choices)
    return choices.source === 'solved'
      ? 'patterns'
      : choices.source === 'pattern'
        ? 'patterns/undo'
        : 'patterns/cube'
  if (setup) return setup.page
  if (detail === 'example') return 'example'
  if (pickerState) return pickerState.page
  if (view === 'home') return ''
  if (view === 'practice' || view === 'solver' || view === 'lessons') return view
  // Not saved yet: a reload must not open the solve that is.
  if (session && previewShuffle(session.progress)) return 'shuffle'
  return detail === 'play' ? 'solve' : 'preview'
}

function rememberPage() {
  // Share the immutable plan, not the current playhead. Visiting a past
  // screen doesn't edit the saved solve: only a new decision or turn does.
  const cube = size()
  const choice = liveChoice()
  const saved = {
    view,
    detail,
    exampleStep,
    lastMix,
    choices: choices && { ...choices },
    session: session && { ...session, progress: { ...session.progress } },
    section: section?.snapshot(),
    pllSetup: pllSetup && { ...pllSetup, speed: pllSetup.speed.snapshot() },
    setup: setup?.snapshot(),
    picker: pickerState?.snapshot(),
    retry: searching?.retry,
    lesson: lesson && { ...lesson },
    hunting: { ...hunting },
    shuffleTrouble,
  }
  navigation.show(pageName(), () => {
    if (section instanceof BigLearn && saved.section instanceof BigLearn && section.restoreLive(saved.section)) return
    // A browser Back from an in-guide example is still the same camera session.
    leavePage(
      !!session &&
        !!saved.session &&
        !session.progress.route &&
        !saved.session.progress.route &&
        session.progress.start === saved.session.progress.start,
    )
    setSize(cube)
    useChoice(choice)
    ;({
      view,
      detail,
      exampleStep,
      lastMix,
      session,
      choices,
      setup,
      section,
      pllSetup,
      picker: pickerState,
    } = saved)
    lesson = saved.lesson && { ...saved.lesson }
    hunting = { ...saved.hunting }
    shuffleTrouble = saved.shuffleTrouble
    if (saved.retry) return saved.retry()
    render()
  })
}

function restarted() {
  navigation.startOver()
  render()
}

function speak(cues: (Cue | LayerMove)[]) {
  narration = cues
  narrate(sound ? cues : [])
}
let drawn: [state: string, options: CubeOptions] | undefined
look.at = (other) => {
  if (!drawn || !model) return
  const [state, options] = drawn
  if (other) model.show(other.state, { interactive: true, behind: options.behind, ...other.options })
  else show(state, options)
}
function show(state: string, options: CubeOptions = {}) {
  drawn = [state, options]
  $('#model').append(holder)
  try {
    model ??= new Cube(holder, cubeStyle())
    model.show(state, {
      interactive: true,
      ...options,
      onPick: (id) => {
        if (pickerState?.pick('piece-' + id)) render()
      },
    })
  } catch {
    holder.innerHTML = `<div class="flat">${[...'UFRDLB'].map((f) => grid(side(state, f))).join('')}</div>`
    $('.spin')?.remove()
  }
}
// A saved solve only resumes on the cube it was made for.
const resumable = (): Resume => {
  try {
    const saved: Progress | null = JSON.parse(localStorage.progress ?? 'null')
    if (sizeOf(saved?.start ?? '') === size()) return saved!.route?.shuffle ? 'shuffle' : 'solve'
  } catch {
    // Nothing we can go on with.
  }
}
const savedRoute = () => (resumable() ? (JSON.parse(localStorage.progress) as Progress).route : undefined)
function resume() {
  const progress: Progress = JSON.parse(localStorage.progress)
  loadLive('solve', progress.start)
  // They pick the cube up again: say how to hold it.
  if (bigSize() && progress.route?.shuffle) progress.route.ask = progress.index
  return start(progress)
}
// Turn the whole 2x2 on screen to match the cube in the person's hands, and
// plan the same route from there. A 2x2 has no centers to say which way is up.
function regrip(rotation: string) {
  const { timeline, progress } = session!
  const route = progress.route!
  const state = engine.apply(timeline[progress.index], rotation)
  const moves = engine.two(state, route.target)
  if (moves === null) return
  const target = engine.apply(state, moves)
  session = plan(engine, { ...progress, start: state, index: 0, route: { ...route, moves, target } })
  go(view) // saves the new grip, too
}
function closeSetup() {
  setup?.dispose()
  setup = undefined
}
function start(progress: Progress, setUpShuffle = false) {
  closeSetup()
  shuffleSetup = setUpShuffle
  shuffleTrouble = bigSize() && progress.route?.shuffle ? new HoldTrouble() : undefined
  lastMix = undefined
  session = plan(engine, progress)
  // The page of a lesson never asks for a hold of its own just to shuffle.
  go(progress.choosing && canPick(session.turns, progress.index) ? 'tricks' : lessonShuffle() || progress.corrections ? 'turn' : 'hold')
}
function prepare(drill: Drill, palette?: Progress['palette']) {
  const target = engine.apply(solved, drill.moves)
  start({ start: solved, practice: drill, index: 0, palette, route: { target, moves: drill.moves } })
}
function startFast(progress: Progress, target = solvedCube(), kind: Kind = {}) {
  if (progress.start.length === 24) {
    // The 2x2 is small enough to solve exactly, right away, held any way.
    const moves = engine.two(progress.start, target)
    if (moves === null) {
      searching = { retry: () => startFast(progress, target, kind), cancel: () => {}, failed: true }
      return render()
    }
    const end = engine.apply(progress.start, moves)
    return start({ ...progress, route: { moves, target: end, ...kind, optimal: true } })
  }
  if (kind.learn !== undefined && !kind.hold) kind = { ...kind, hold: lessonHold(engine, target), ask: 0 }
  // Keep the inverse recipe as a verified fallback, especially for Superflip.
  const preset = target === solved && patterns.find((p) => engine.apply(solved, p.moves) === progress.start)
  searching = {
    shuffle: kind.shuffle,
    leave: leaveShuffle(progress, kind),
    retry: () => startFast(progress, target, kind),
    cancel: search(
      progress.start,
      target,
      (result) => {
        if (!result) {
          searching!.failed = true
          render()
          return
        }
        searching = undefined
        start({ ...progress, route: { ...result, target, ...kind } })
      },
      preset ? inverse(preset.moves) : undefined,
    ),
  }
  render()
}
// From this cube to a well-mixed one.
function startShuffle(cube: Progress, from: Kind = {}) {
  const n = bigSize()
  const learning = from.learn !== undefined
  const hold = from.hold ?? (learning && !n ? 'DF' : 'UF')
  const kind = { ...from, hold, ask: (learning || n) && !from.hold ? 0 : undefined, shuffle: true }
  if (n) return start({ ...cube, route: { ...shuffleBig(cube.start, n, Math.random, hold), ...kind } }, true)
  const target = learning ? '' : randomCube(engine)
  searching = {
    shuffle: true,
    leave: leaveShuffle(cube, from),
    retry: () => startShuffle(cube, from),
    cancel: () => {},
  }
  if (learning) {
    const learnLimit = 19
    let attempts = 0
    let best: { moves: string[]; target: string; turns: number } | undefined
    const next = () => {
      attempts++
      const moves = byCenters(3, hold, easyTurns(3, 24, hold))
      const target = engine.apply(cube.start, layersOnly(moves).join(' '))
      searching!.cancel = search(target, solved, (route) => {
        if (!route) {
          searching!.failed = true
          return render()
        }
        const turns = route.moves.split(' ').length
        if (!best || turns > best.turns) best = { moves, target, turns }
        if (turns >= learnLimit || attempts >= 10) {
          searching = undefined
          const chosen = turns >= learnLimit ? { moves, target } : best!
          start({ ...cube, route: { ...kind, moves: chosen.moves.join(' '), target: chosen.target } }, true)
        } else next()
      })
    }
    next()
  } else {
    searching.cancel = search(target, solved, (route) => {
      if (route && route.moves.split(' ').length <= limits3.well) startShuffle(cube, from)
      else startFast(cube, target, { ...from, shuffle: true })
    })
  }
  render()
}
// Learn v2 mixes the real cube too, held as it is, and gets it back.
function shuffleLearned(start: string, palette: Progress['palette'], learn: string, hold?: string) {
  leavePage()
  session = undefined
  view = 'home'
  startShuffle({ start, practice: false, index: 0, palette }, { learn, hold })
}
const fromLearn = (): Kind | undefined => {
  const learn = session?.progress.route?.learn
  const hold = session && currentHold(session)
  return learn === undefined ? undefined : { learn: '', hold }
}
// The way back to where Learn v2 started the shuffle.
function leaveShuffle({ start, palette }: Progress, { learn, hold }: Kind) {
  if (learn === undefined) return
  return () => {
    const n = bigSize()
    if (n) return lessonExits(n, true).back(start, palette)
    openAnchor(learn || `learn/${learnCube(engine, start, palette, undefined, hold)}`)
  }
}
// Back from the first turn of a shuffle leads to where it started.
function exitShuffle() {
  const { progress } = session!, leave = leaveShuffle(progress, progress.route!)
  if (leave) return leave()
  if (progress.route!.fromHome) return go('home')
  reviewCube(progress)
  render()
}
// The review of a cube we already know, with its choices.
function reviewCube({ start, palette }: Progress) {
  stopLive()
  session = undefined
  view = 'solver'
  detail = 'play'
  const n = bigSize()
  return (setup = n ? scanBig(n, true).open(start, palette) : new Setup(engine, setupCallbacks('manual'), 'manual', undefined, true).open(start, palette))
}
function setupPll(speed: Speed, action: string) {
  const goal = speed.setupGoal
  if (!goal) return
  speed.dispose()
  section = undefined
  pllSetup = { speed, ...goal, notation: true }
  if (action === 'pll-solved') return startFast({ start: solved, index: 0, practice: 'pll' }, pllSetup.state)
  openSetup(action === 'pll-scan' ? 'scan' : 'manual')
}
function returnToSpeed(ready = false) {
  const { speed } = pllSetup!
  leavePage()
  session = undefined
  view = 'home'
  detail = 'play'
  section = speed
  if (ready) speed.finishSetup()
  render()
}
function fromHere() {
  const {
    timeline,
    progress: { practice, index, palette },
  } = session!
  return { start: timeline[index], practice, index: 0, palette }
}
function showPatterns(cube: Progress = { start: solvedCube(), index: 0, practice: false }) {
  choices = { source: cube.start === solvedCube() ? 'solved' : 'scanned', cube }
  render()
}
function pickPattern(id: string) {
  const { source, cube } = choices!
  const { moves } = findPattern(id)!
  const target = engine.apply(solvedCube(), moves)
  if (source === 'scanned') return startFast(cube, target, { pattern: id })
  if (source === 'pattern')
    return start({ ...cube, start: target, route: { target: solvedCube(), moves: inverse(moves) } })
  start({ ...cube, route: { moves, target, pattern: id } })
}
// Shuffles on the page of a lesson: all of a big cube, and those of Learn v2.
const lessonShuffle = () => {
  const route = session?.progress.route
  return !!route && (route.learn !== undefined || (!!route.shuffle && !!bigSize()))
}
const startLive = () =>
  lessonShuffle() || bigSize() ? new TurnsLive(engine, session!, {
    advance: liveAdvance,
    changed: () => go('turn'),
    redraw: render,
    found: (start) => startShuffle({ ...fromHere(), start }, fromLearn()),
    rescan: (state, palette, ready) => resumeShuffle(bigSize() ?? 3, state, palette, ready),
  }, shuffleTrouble) : small() ? new Live2(render, liveAdvance) : new Live(engine, render, liveAdvance)
function stopLive() {
  live?.stop()
  live = undefined
}
const learned = () => {
  try {
    return new Set<string>(JSON.parse(localStorage.learned || '[]'))
  } catch {
    return new Set<string>()
  }
}
function lessonNow() {
  if (!lesson || !session) return
  const trick = session.turns[lesson.start]?.trick
  if (!trick) return
  const start = session.timeline[lesson.start]
  const short = !lesson.long && learned().has(lessonKey(engine, start, trick))
  return teach(engine, start, trick, { short, found: lesson.found, from: lesson.from })
}
// Decide whether this screen belongs to a lesson, and to which sentence.
// A turn reached without one (resume, a jump in the move list, going back)
// opens its lesson at that turn; a trick's first turn starts with the grip.
function syncLesson() {
  if (view !== 'turn' && view !== 'teach') return
  const { turns, progress } = session!
  if (explanation !== 'teacher' || progress.route) {
    lesson = undefined
    if (view === 'teach') leaveLesson()
    return
  }
  if (view === 'turn') {
    const turn = turns[progress.index]
    if (!turn?.trick) return void (lesson = undefined)
    const start = progress.index - turn.step + 1
    const fresh = lesson?.start !== start
    if (fresh) lesson = { start, frame: 0 }
    const built = lessonNow()!
    const here = built.frames.findIndex((f) => f.turn === turn.step - 1)
    if (!fresh || turn.step > 1 || live?.observed || detail !== 'play') lesson!.frame = here
    if (built.frames[lesson!.frame].kind !== 'turn') view = 'teach'
    return built
  }
  const built = lessonNow()
  if (built?.frames[lesson!.frame]) return built
  lesson = undefined
  leaveLesson()
}
// Without a lesson there is no “teach” screen: continue where the playhead is.
function leaveLesson() {
  const { turns, progress } = session!
  const turn = turns[progress.index]
  view = !turn ? 'done' : turn.trick && turn.step > 1 ? 'turn' : turn.trick ? 'tricks' : 'hold'
  if (view === 'tricks') {
    pickerState = new TrickPicker(engine, session!.timeline[progress.index], turns[progress.index - 1]?.trick)
    hunting = {}
  }
}
function beginLesson(trick: Trick, found?: Found) {
  const from = pickerState?.orientation
  const planned = branch(engine, session!, trick)
  if (!planned) {
    if (pickerState) pickerState.rethink = true
    return render()
  }
  session = planned
  lesson = { start: session.progress.index, frame: 0, found, from }
  go('teach')
}
function stepLesson(built: Lesson, by: 1 | -1) {
  const { turns, progress } = session!
  const to = lesson!.frame + by
  if (to >= built.frames.length) {
    // Whoever recognized the case gets the short version next time.
    const known = learned()
    if (lesson!.mistake) known.delete(built.key)
    else known.add(built.key)
    localStorage.learned = JSON.stringify([...known])
    return go(progress.index < turns.length ? 'tricks' : 'done')
  }
  if (to < 0) {
    progress.index = lesson!.start
    // Back to the search itself. The last layer has none, only the list of tricks.
    huntNext = turns[lesson!.start].trick!.stage > 2 ? { list: true } : { ready: true }
    return go('tricks')
  }
  lesson = { ...lesson!, frame: to, answer: undefined, wrong: undefined, tried: false }
  progress.index = lesson.start + built.frames.slice(0, to).filter((f) => f.kind === 'turn').length
  go(built.frames[to].kind === 'turn' ? 'turn' : 'teach')
}
function huntTap(piece: string) {
  if (!pickerState || !session) return
  const result = judge(session.timeline[session.progress.index], pickerState.options, piece)
  if ('trick' in result) return beginLesson(result.trick, 'tap')
  hunting.note = result.note
  render()
}
function advance() {
  const { turns, progress } = session!
  const now = arrived = ++progress.index
  const built = explanation === 'teacher' && turns[now - 1].trick ? lessonNow() : undefined
  if (built) {
    lesson = { ...lesson!, frame: lesson!.frame + 1, answer: undefined, wrong: undefined, tried: false }
    const frame = built.frames[lesson.frame]
    if (frame) return go(frame.kind === 'turn' ? 'turn' : 'teach')
    lesson.frame--
    return stepLesson(built, 1)
  }
  if (turns[now - 1].trick && turns[now]?.step === 1) return go('tricks')
  // Enabling the teacher mid-piece must not replace the move in hand.
  if (explanation === 'teacher' && !progress.route && canPick(turns, now)) return go('tricks')
  go(turns[now] && turns[now].stage !== turns[now - 1].stage ? 'milestone' : 'turn')
}
// Shuffles and big cubes keep Live on from the hold screen to the last turn.
const liveThroughout = () => !!session && (!!session.progress.route?.shuffle || isBig(session.progress.start))
function liveAdvance(count = 1) {
  if (view === 'hold') return go('turn')
  // The next key press was meant for the turn that Live has just seen.
  if (live instanceof TurnsLive) passedAt = performance.now()
  session!.progress.index += count - 1
  advance()
}
function setupCallbacks(mode: string): SetupCallbacks {
  const interactive =
    mode === 'check' && (pickerState || (session && session.turns[session.progress.index]?.trick))
  return {
      speak,
      changed: rememberPage,
      cancel: () => {
        if (pllSetup && !session) return returnToSpeed()
        closeSetup()
        if (mode === 'patterns-scan') return showPatterns()
        render()
      },
      begin: (state, palette, action) => {
        if (pllSetup) return startFast({ start: state, practice: 'pll', index: 0, palette }, pllSetup.state)
        const progress: Progress = {
          start: state,
          practice: mode === 'check' ? (session?.drill ?? false) : false,
          index: 0,
          palette,
        }
        if (action === 'shuffle') return startShuffle(progress, fromLearn())
        if (action === 'patterns') return showPatterns(progress)
        const route = mode === 'check' ? session?.progress.route : undefined
        if (action === 'fast' || route) startFast(progress, route?.target, { pattern: route?.pattern, shuffle: route?.shuffle, learn: route?.learn, hold: route?.hold })
        else start(interactive ? { ...progress, choosing: true } : progress)
      },
      jump: (index, palette) => {
        closeSetup()
        delete session!.progress.corrections
        session!.progress.index = index
        // A check can calibrate a manual solve or practice for Live mode.
        session!.progress.palette ??= palette
        go(interactive && canPick(session!.turns, index) ? 'tricks' : view === 'try' ? 'try' : 'hold')
      },
    }
}
function openSetup(mode: string) {
  stopLive()
  choices = undefined
  closeSetup()
  const n = bigSize()
  if (n) {
    if (mode === 'check' && session?.progress.route?.shuffle) {
      setup = scanBig(n, false, undefined, undefined, (state, palette) => resumeShuffle(n, state, palette))
      return render()
    }
    const check =
      mode === 'check' && session
        ? { timeline: session.timeline, current: session.progress.index, shuffling: !!session.progress.route?.shuffle }
        : undefined
    setup = scanBig(n, mode === 'manual', check)
    return render()
  }
  // Stop the render loop while the camera is in use.
  model?.show(solvedCube())
  const callbacks = setupCallbacks(mode)
  if (small()) {
    const check = mode === 'check' && session ? { timeline: session.timeline, current: session.progress.index } : undefined
    setup = new Setup2(engine, callbacks, mode, check)
    return render()
  }
  setup = new Setup(
    engine,
    callbacks,
    mode,
    mode === 'check' && session
      ? {
          preparing: session.preparing,
          trying: view === 'try',
          shuffling: !!session.progress.route?.shuffle,
          timeline: session.timeline,
          current: session.progress.index,
          palette: session.progress.palette,
        }
      : undefined,
    view === 'solver',
    pllSetup?.id,
  )
  render()
}
function resumeShuffle(n: 3 | Big, state: string, palette?: Progress['palette'], ready?: (where?: string) => void) {
  shuffleSetup = false
  const { progress, timeline, turns } = session!
  const { index } = progress, route = progress.route!
  const start = n === 3 ? state : steady(state, progress.start)
  const at = timeline.reduce((best, cube, i) =>
    cube === start && (best < 0 || Math.abs(i - index) < Math.abs(best - index)) ? i : best, -1)
  const next = { ...progress, palette: palette ?? progress.palette }
  delete next.corrections
  delete next.regrasp
  setLive(true)
  const continueAt = (turn: number) => {
    if (!ready) return
    ready(session!.progress.index < session!.turns.length
      ? t(`Continuing at turn ${turn}.`, `Weiter geht’s mit Zug ${turn}.`)
      : t('The shuffle is complete.', 'Der Würfel ist fertig gemischt.'))
    navigation.replaceNext()
  }
  if (at >= 0) {
    next.index = at
    next.route = { ...route, ask: at }
    session = { ...session!, progress: next }
    continueAt((route.offset ?? 0) + at + 1)
    return go('turn', true)
  }

  if (n === 3) return startShuffle({ ...next, start, index: 0 }, fromLearn())

  // Moves are in center notation, so the same suffix works from the new cube.
  const hold = currentHold(session!)
  const rest: string[] = turns.slice(index).map(turn => turn.move)
  let target = layersOnly(rest).reduce(turnFixed, start)
  if (gradeBig(target, n).grade !== 'well') {
    const endingHold = rest.reduce((grip, move) => afterHold(n, grip, local(grip, move)), hold)
    const extra = shuffleBig(target, n, Math.random, endingHold)
    rest.push(...extra.moves.split(' '))
    target = extra.target
  }
  next.start = start
  next.index = 0
  next.route = { ...route, moves: rest.join(' '), target, hold, ask: 0, offset: (route.offset ?? 0) + index }
  session = plan(engine, next)
  continueAt((next.route.offset ?? 0) + 1)
  go(ready ? 'turn' : 'hold', true)
}

function editBigShuffle(n: Big) {
  const current = fromHere()
  stopLive()
  setup = scanBig(n, true, undefined, undefined, (state, palette) => resumeShuffle(n, state, palette))
    .open(current.start, current.palette)
  render()
}

const recordingAfterShuffleScan = () =>
  view === 'done' && shuffleRescanned && live instanceof TurnsLive && live.recordingActive ? live : undefined

// Opening a shuffle from home is a preview until its first turn is done. Leave
// the previous solve and its Live setting intact if they back out before that.
const previewShuffle = ({ index, route }: Progress) =>
  !index && route?.offset === undefined && !!route?.fromHome && !(resumable() && savedRoute()?.moves === route.moves)
function go(to: typeof view, rescanned = false) {
  shuffleRescanned = rescanned
  closeSection()
  searching?.cancel()
  searching = undefined
  choices = undefined
  closeSetup()
  detail = 'play'
  pickerState = undefined
  // That page shows how to hold it beside the turn.
  view = to === 'hold' && lessonShuffle() && bigSize() && !rescanned ? 'turn' : to
  if (view !== 'hold') returned = false
  if (view !== 'turn' && view !== 'teach') lesson = undefined
  if (view === 'home' || view === 'practice' || view === 'solver' || view === 'lessons') {
    session = undefined
    pllSetup = undefined
    lastMix = undefined
  }
  if (session) {
    if (session.progress.index) shuffleSetup = false
    if (session.progress.index >= session.turns.length && !session.progress.corrections) {
      if (session.preparing && session.drill) {
        // Even when a scan changed the path to the exercise, the answer
        // must undo the original drill, not return to a user's old scramble.
        const { drill, timeline, progress } = session
        lastMix = progress
        session = plan(engine, {
          start: timeline.at(-1)!,
          index: 0,
          practice: drill,
          palette: progress.palette,
          route: { target: solved, moves: inverse(drill.moves) },
        })
        view = 'try'
      } else if (view !== 'teach' || !lesson) view = 'done' // a lesson may still check its last turn
    }
    if (view === 'tricks') {
      const {
        progress: { index },
        timeline,
        turns,
      } = session
      pickerState = new TrickPicker(engine, timeline[index], turns[index - 1]?.trick)
      session.progress.choosing = true
      hunting = huntNext
      huntNext = {}
      if (hunting.selected) pickerState.selected = hunting.selected
      // There is nothing to hunt for in the last layer: read the pattern.
      const first = pickerState.options[0]
      if (explanation === 'teacher' && !hunting.list && !session.progress.route && first?.stage > 2)
        return beginLesson(first)
    } else delete session.progress.choosing
    if (view === 'done' && !recordingAfterShuffleScan()) stopLive()
    if (!session.progress.practice && !previewShuffle(session.progress)) {
      if (view === 'done') localStorage.removeItem('progress')
      else localStorage.progress = JSON.stringify(session.progress)
    }
  }
  render()
}
function phaseTimeline(current: number, done?: boolean[]) {
  const phases = Array.from({ length: 7 }, (_, i) => {
    const name = stageName(i)
    const complete = done ? done[i] : i < current
    const label = complete ? `${name} – ${t('done', 'geschafft')}` : name
    const available =
      view === 'tricks' &&
      detail === 'play' &&
      (explanation !== 'teacher' || hunting.list) &&
      pickerState?.root &&
      pickerState.options.some((o) => o.stage === i)
    const badge = `<b>${complete ? icon('Check', 16) : i + 1}</b><span>${name}</span>`
    return `<li class="${complete ? 'complete' : ''}" ${i === current ? 'aria-current="step"' : ''} aria-label="${label}" title="${label}">
      ${available ? `<button data-action="aim-${i}" aria-label="${name}">${badge}</button>` : badge}</li>`
  })
  return `<ol class="phase-list${done ? ' achievements' : ''}" aria-label="${t('Solving stages', 'Lösungsschritte')}">${phases.join('')}</ol>`
}
function lessonToggle(action: string, on: boolean, symbol: Icon, label: string, short: string) {
  return `<button data-action="${action}" aria-pressed="${on}" aria-label="${label}">
    ${icon(symbol, 19)}<span>${label}</span><b>${short}</b><i></i></button>`
}

// A finished stage of a big cube goes on after a look at it.
function passMilestone() {
  passing = window.setTimeout(() => {
    if (document.hidden) return passMilestone()
    passedAt = performance.now()
    go('turn')
  }, 2000)
}

function render() {
  clearTimeout(passing)
  if (section instanceof Speed) section.dispose()
  const active = !setup && !searching && !choices && !section ? session : undefined
  const taught = active ? syncLesson() : undefined
  const guide = !!active && !active.progress.route
  const canLive =
    guide ||
    (active && active.progress.practice !== 'demo' &&
      (view === 'turn' || (liveThroughout() && (view === 'hold' || view === 'milestone'))))
  if (active && liveThroughout()) {
    if (!previewShuffle(active.progress)) keepLive('solve', active.progress.start)
    if (canLive && liveOn() && !document.hidden) live ??= startLive()
  }
  if (!active || !canLive && !recordingAfterShuffleScan()) stopLive()
  else if (view === 'turn' && detail === 'play') live?.prepare(active)
  else if (view === 'hold' && liveThroughout() && !returned) live?.hold(active)
  else if (live instanceof TurnsLive) live.watch(active)
  else live?.watch()
  speak([])
  header(sound)
  if (searching || choices || !setup) rememberPage()
  if (searching) {
    const title = searching.shuffle
      ? searching.failed
        ? t('I couldn’t find a way to mix it.', 'Ich weiß nicht, wie ich ihn mischen soll.')
        : t('Picking a good shuffle…', 'Ich suche eine gute Mischung…')
      : searching.failed
      ? t('I couldn’t find a shortcut.', 'Ich habe keine Abkürzung gefunden.')
      : t('Looking for a shortcut…', 'Ich suche eine Abkürzung…')
    main.innerHTML = `<section class="work">${back('stop-search')}${icon(searching.shuffle ? 'Shuffle' : 'Zap', 44)}<h2 role="status">${title}</h2></section>`
    return
  }
  if (choices) {
    usePalette(choices.cube.palette)
    main.innerHTML = picker(engine, choices.source)
    speak([choices.source])
    return
  }
  if (setup) return setup.render()
  usePalette(view === 'home' ? undefined : session?.progress.palette)
  if (section instanceof PosePage) return section.mount(main)
  if (section instanceof Learn || section instanceof BigLearn || section instanceof BigStart) return section.mount(show)
  if (section) {
    main.innerHTML = section.render()
    if (section instanceof Speed)
      return section.mount(show)
    const example = section.example
    if (example) {
      show(example.state, { move: example.move, piece: example.piece, orientation: example.hold })
      if (!document.hidden && example.local) speak([example.local])
    }
    return
  }
  if (view === 'practice') {
    main.innerHTML = practicePicker(engine)
    speak(['chooseDrill'])
    return
  }
  if (view === 'home') {
    reloadIfUpdated()
    main.innerHTML = home(engine, resumable())
    return
  }
  if (view === 'solver' || view === 'lessons') {
    main.innerHTML = startPage(view === 'lessons')
    const n = bigSize()
    show(n ? bigMix(n) : small() ? scramble2 : scramble)
    narration = ['home']
    return
  }
  const {
    timeline,
    turns,
    drill,
    preparing,
    progress: { index, practice, route },
  } = session!
  const state = timeline[index]
  const big = isBig(state)
  if (lessonShuffle() && (view === 'hold' || view === 'turn')) {
    const eyes = live instanceof TurnsLive ? live : undefined
    const finishSetup = shuffleSetup && eyes?.canSetUp && view === 'turn' && !index && !session!.progress.corrections
      ? () => { shuffleSetup = false; render() } : undefined
    const shown = mountShuffle(session!, view === 'turn', eyes, show, shuffleRescanned, finishSetup)
    if (!document.hidden) speak(view === 'turn' && shown ? [shown] : [])
    return
  }
  let carry: string | undefined
  let display = state
  const pattern = findPattern(route?.pattern)?.id
  const pllLabel = pllSetup && `${pllSetup.title} · ${pllSetup.id}`
  const notation = pllSetup?.notation ?? preferNotation
  const shuffling = !!route?.shuffle
  const symbol = drill || pllSetup || shuffling ? 'Shuffle' : pattern ? 'Puzzle' : 'Zap'
  const demo = practice === 'demo'
  const more = btn('more-patterns', t('Patterns', 'Muster'), 'Puzzle', 'link')
  const check = demo ? '' : btn('check', t('Check my cube', 'Würfel prüfen'), 'ScanLine', 'link')
  const resultLink = btn(
    'result',
    route ? t('Show result', 'Ergebnis') : t('Result', 'Ergebnis'),
    'Pause',
    'link',
  )
  const trick = turns[index]?.trick
  // The grip is part of the current plan, not an explanation preference.
  const entry = view === 'hold' && guide && canPick(turns, index) && explanation === 'teacher'
  const hold = view === 'done' && pllSetup ? pllSetup.hold : (trick?.hold ?? currentHold(session!))
  const offer =
    guide &&
    !entry &&
    canPick(turns, index) &&
    (view === 'hold' || (view === 'turn' && detail === 'play' && !live?.observed))
  const shown = pickerState ? pickerState.example : (trick ?? turns[index]?.guided)
  const canShowTranscript = guide || (turns.length > 0 && view !== 'try')
  const settings = `<div class="lesson-options">
    ${guide ? lessonToggle('explain', explanation === 'teacher', 'Lightbulb', t('Teacher explains', 'Lehrer erklärt'), t('Teacher', 'Lehrer')) : ''}
    ${guide ? lessonToggle('teaching', explanation === 'coach', 'BookOpen', t('Explain turns', 'Züge erklären'), t('Coach', 'Erklären')) : ''}
    ${canShowTranscript ? lessonToggle('notation', notation, 'ListOrdered', t('Notation and transcript', 'Notation und Zugfolge'), 'Notation') : ''}
    ${canLive ? lessonToggle('live', !!live, 'Camera', t('Live mode', 'Live-Modus'), 'Live') : ''}
  </div>`
  // Pickers and lessons may be looking ahead or checking the previous piece.
  // Keep the stage of that piece until its lesson is over, even on the last turn.
  const focus = lesson
    ? turns[lesson.start]?.trick
    : (pickerState?.selected ?? pickerState?.options[0] ?? trick)
  const currentStage = pickerState?.goal ?? focus?.stage ?? turns[index]?.stage ?? 7
  // Temporary disruptions mid-trick aren't lost achievements.
  const anchor = lesson?.start ?? (trick ? index - turns[index].step + 1 : index)
  const done = pickerState?.done ?? (focus ? engine.tricks(timeline[anchor]).done : undefined)
  const solve = (body: string, style = '', exit = 'lessons') => {
    const previousScroll = transcript.scrollTop
    main.innerHTML = `<section class="work solve${guide ? ' guide' : ''} ${style}">
      ${back(guide ? 'lessons' : exit)}${settings}
      ${guide ? phaseTimeline(currentStage, done) : ''}
      <div class="split">${body}</div></section>`
    const split = $('.solve .split')
    if (notation && canShowTranscript) transcript.show(split, turns, index, previousScroll)
    // A big cube's screens keep a place for the camera, so that nothing moves.
    live?.show(main.querySelector<HTMLElement>('.rest-views') ?? split)
  }
  if (detail === 'example' && shown) {
    const start = pickerState ? state : timeline[index - turns[index].step + 1]
    const example = trickExample(engine, start, shown, exampleStep)
    const close = btn(
      'close-example',
      t('Back to my cube', 'Zurück zu meinem Würfel'),
      'RotateCcw',
      'primary',
    )
    solve(trickGuide(shown, exampleStep, example, !pickerState && !trick, close + check), 'trick-guide')
    show(example.state, { move: example.move, piece: shown.pieces[0], orientation: shown.hold })
    if (!document.hidden && example.move) speak([example.local[exampleStep - 1]])
    return
  }
  const search =
    pickerState?.root && explanation === 'teacher' && !hunting.list ? hunt(pickerState.options) : undefined
  if (pickerState && search) {
    const extras = btn('hunt-list', t('All tricks', 'Alle Tricks'), 'Puzzle', 'link') + check
    // The first piece of a step is introduced by the step itself.
    const intro = !hunting.ready && pickerState.previous?.stage !== search.stage
    solve(
      `<div class="teach-stage"><div class="stage"><div id="model"></div></div>
        ${intro ? '' : tool('reset-view', t('Reset view', 'Ansicht zurücksetzen'), 'RotateCcw')}</div>
      <div class="instructions">${phaseBar(search.stage, 0)}${huntView(search, hunting.note ?? '', intro, extras)}</div>`,
      'teach hunt',
    )
    show(state, { orientation: search.hold, glide: intro, onTap: intro ? undefined : huntTap })
    return
  }
  if (taught && lesson && !live?.observed && detail === 'play') {
    const frame = taught.frames[lesson.frame]
    const lessonTrick = turns[lesson.start].trick!
    const turning = frame.kind === 'turn'
    const tried = frame.kind === 'demo' && lesson.tried
    const outcome = tried ? engine.apply(frame.state, frame.move!) : frame.state
    const links =
      (turning ? resultLink : '') +
      (tried ? btn('teach-again', t('Watch again', 'Nochmal ansehen'), 'RotateCcw', 'link') : '') +
      (taught.short && index === lesson.start && !turning
        ? btn('teach-long', t('Explain again', 'Nochmal erklären'), 'Lightbulb', 'link')
        : '') +
      check
    const { copy, nav } = lessonView(
      taught,
      lesson.frame,
      lesson,
      links,
      turning && notation ? turns[index].local : '',
    )
    solve(
      `<div class="teach-stage"><div class="stage"><div id="model"></div></div>
        ${frame.under ? underside(outcome, lessonTrick, turning) : ''}</div>
      <div class="instructions">${phaseBar(lessonTrick.stage, frame.phase)}${copy}${nav}</div>`,
      'teach',
    )
    $('.guide.teach').dataset.kind = frame.kind
    show(frame.state, {
      move: turning || tried ? frame.move : undefined,
      duration: tried ? 1100 : undefined,
      marks: frame.marks,
      spot: frame.spot,
      look: looks[frame.look],
      orientation: frame.hold ?? lessonTrick.hold,
      glide: true,
    })
    if (!document.hidden) speak(turning ? [turns[index].local] : [])
    return
  }
  if (pickerState) {
    const { selected, selectable, result, root } = pickerState
    const look = pickerState.orientation
    if (selected && result) display = engine.apply(state, trickLesson(selected).moves)
    const previous = result ? 'outcome' : 'picker-prev'
    solve(
      `<div class="stage"><div id="model"></div>
      ${selectable ? tool('reset-view', t('Reset view', 'Ansicht zurücksetzen'), 'RotateCcw') : ''}</div>
      <div class="instructions">${pickerState.render(!demo)}
      <div class="picker-tools">${tool(previous, t('Back', 'Zurück'), 'ArrowLeft')}
      ${!root && !result && !pickerState.rethink ? btn('all-tricks', t('All tricks', 'Alle Tricks'), 'Puzzle', 'link') : ''}
      ${pickerState.rethink ? '' : btn('guided', t('Automatic plan', 'Automatische Zugfolge'), 'ListOrdered', 'link guided')}
      ${check}</div></div>`,
      'picking',
    )
    show(display, { piece: selected?.pieces[0], orientation: look, selectable, glide: !!selected })
    if (!document.hidden && selected && !result)
      speak(['hold', colorCue('top', look[0]), colorCue('front', look[1])])
    return
  }
  let words: (Cue | LayerMove)[]
  let content = '',
    forward = '',
    footer = check,
    move,
    piece
  if (view === 'own' && trick) {
    const compare = detail === 'goal'
    const turn = turns[index]
    if (compare) display = timeline[index + turn.total]
    piece = turn.piece
    const setup = trick.setup ? `${t('First', 'Zuerst')}: ${turnWords(instruction(turn.local))}` : ''
    content = `<span class="goal">${trickTitle(trick.id)}</span>${holdLabel(hold)}
      <h2>${compare ? t('Does yours match?', 'Sieht deiner auch so aus?') : t('Your turn!', 'Du bist dran!')}</h2>
      <p class="note">${compare ? t('Look at all six sides. Not sure? Check your cube.', 'Vergleiche alle sechs Seiten. Unsicher? Prüfe deinen Würfel.') : `${setup} ${t('Try the trick from memory.', 'Probiere den Trick aus dem Kopf.')}`}</p>
      ${btn('play', t('Show me from the start', 'Von Anfang an zeigen'), 'CirclePlay', 'link')}`
    forward = compare
      ? next('matched', t('It matches!', 'Stimmt überein!'))
      : next('compare', t('Compare', 'Vergleichen'))
    words = compare ? ['result'] : trick.setup ? [turn.local] : []
  } else if (view === 'try' && drill) {
    const hint = detail === 'why'
    // A check can put us partway through the challenge. Only give a hint
    // if it describes the actual position on screen.
    const exercise = index ? drills.find((d) => engine.apply(solved, d.moves) === state) : drill
    const cue = hint && exercise ? exercise.hint : 'ready'
    if (cue === 'hintCorner') piece = 'URF'
    content = `<span class="goal">${icon('Shuffle')}${drill.name()}</span>
      <h2>${hint ? t('A little hint', 'Ein kleiner Tipp') : t('Your turn!', 'Du bist dran!')}</h2>
      <p class="muted">${turnWords(t(...lines[cue]))}</p>
      <div class="row extras">${exercise ? btn(hint ? 'hide-hint' : 'hint', hint ? t('Hide hint', 'Tipp ausblenden') : t('Hint', 'Tipp'), 'Lightbulb', 'link') : ''}
      ${btn('reveal', t('Show me', 'Zeig’s mir'), 'CirclePlay', 'link')}</div>`
    forward = btn('solved-it', t('I solved it!', 'Geschafft!'), 'Check', 'primary')
    words = [cue]
  } else if (view === 'hold') {
    const beginning = preparing && state === solved && !pllSetup
    const title = drill
      ? drill.name()
      : demo
        ? t('Watch a demo', 'Demo ansehen')
        : state.length === 24
          ? t('Match the picture', 'Wie im Bild')
          : t('Hold it like this', 'Halte ihn so')
    const up = colorName(hold[0]),
      front = colorName(hold[1])
    const note = beginning
      ? t(...lines.prepare)
      : state.length === 24
        ? t(
            'Hold your cube any way you like. Turn the picture until it looks just like yours.',
            'Halte deinen Würfel, wie du magst. Dreh das Bild, bis es genauso aussieht wie deiner.',
          )
      : demo
        ? t(...lines.demo)
        : t(
            `Look at the centers. Keep ${up.toLowerCase()} on top and ${front.toLowerCase()} facing you.`,
            `Schau auf die Mittelsteine. Halte ${up} nach oben und ${front} zu dir.`,
          )
    const compact = pllSetup && notation
    const grip =
      state.length === 24
        ? `<div class="row regrip">${btn('regrip-y', t('Turn sideways', 'Seitlich drehen'), 'RotateCw', 'link')}${btn('regrip-x', t('Tip forward', 'Nach vorne kippen'), 'RotateCcw', 'link')}</div>`
        : holdLabel(hold)
    content = `<h2>${title}</h2>${compact ? '' : `<p>${note}</p>`}${grip}`
    forward = next('play', liveThroughout() ? ready() : t('I’m ready!', 'Bin bereit!'))
    const changeMode = state.length === 24 || big
      ? ''
      : route
      ? btn('learn', t('Teach me', 'Zeig’s mir'), 'BookOpen', 'link')
      : btn('fast', t('Fast solve', 'Schnell lösen'), 'Zap', 'link')
    if (compact) {
      // A cube check can resume the setup partway through the route.
      const moves = turns
        .slice(index)
        .map((turn) => turn.local)
        .join(' ')
      content += `<code class="pll-moves">${moves}</code>`
      forward = btn('pll-ready', t('I did the moves', 'Züge gemacht'), 'Check', 'primary')
      footer = `<div class="row extras">${btn('play', t('Step by step', 'Schritt für Schritt'), 'CirclePlay', 'link')}${check}</div>`
    } else if (beginning)
      footer = btn('check', t('Already mixed? Scan it', 'Schon gemischt? Scannen'), 'ScanLine', 'link')
    else if (pattern) footer = more
    else if (demo) footer = changeMode
    else if (big || shuffling) footer = check
    else if (!drill && !pllSetup)
      footer = `<div class="row extras">${changeMode}${more}${guide ? check : ''}</div>`
    if (entry) forward = next('tricks', t('Let’s go!', 'Los geht’s!'))
    if (route) {
      const count = turns.length - index
      const label =
        route.optimal && !shuffling && !pattern && !drill && !pllSetup
          ? t('Shortest solution', 'Kürzeste Lösung')
          : (pllLabel ?? stageName(7, big && !shuffling ? 'fast' : turns[index].goal))
      content =
        `<span class="goal">${icon(symbol)} ${label} · ${count} ${count === 1 ? t('turn', 'Zug') : t('turns', 'Züge')}</span>` +
        content
    }
    words = demo
      ? ['demo']
      : state.length === 24
        ? ['holdAny']
        : [beginning ? 'prepare' : 'hold', colorCue('top', hold[0]), colorCue('front', hold[1])]
    if (pattern) words.unshift(pattern as Cue)
  } else if (view === 'milestone') {
    if (big && arrived === index) passMilestone()
    const title = t('Great work!', 'Gut gemacht!')
    const [last, following] = [turns[index - 1], turns[index]]
    const note = milestone(last.stage)
    content = `<span class="goal">${icon('Check')}${stageName(last.stage, last.goal)}</span>
      <h2>${title}</h2><p>${note}</p>`
    forward = next('play', stageName(following.stage, following.goal))
    // Only the 3x3's stages have a recording.
    words = milestones.slice(turns[index - 1].stage, turns[index - 1].stage + 1)
  } else if (view === 'done' && pllSetup) {
    const { id, title } = pllSetup
    content = `<span class="goal">${icon('Check')}${title}</span>
      <h2>${t(`${id} is ready!`, `${id} ist bereit!`)}</h2>
      <p>${t('Turn the whole cube to practice in this grip.', 'Dreh den ganzen Würfel zum Üben in diese Position.')}</p>
      ${holdLabel(hold)}`
    forward = next('pll-practice', t(`Practice ${id}`, `${id} üben`))
    words = ['mixReady', colorCue('top', hold[0]), colorCue('front', hold[1])]
  } else if (view === 'done' && shuffling) {
    // A big cube's shuffle was only judged by its colors.
    const title = big ? t('Shuffled!', 'Fertig gemischt!') : t('Well mixed!', 'Gut gemischt!')
    content = `<span class="trophy">${icon('Shuffle', 58)}</span><h2>${title}</h2>
      ${shuffleRescanned ? `<small role="status">${t('Cube updated. The shuffle is complete.', 'Würfel aktualisiert. Der Würfel ist fertig gemischt.')}</small>` : ''}
      <p>${t('Your cube is ready. What now?', 'Dein Würfel ist bereit. Und jetzt?')}</p>`
    const learning = route.learn !== undefined
    const solveIt = t('Solve it', 'Lösen'), learnIt = t('Learn to solve it', 'Lösen lernen')
    forward = learning ? next('learn-mixed', learnIt) : next('fast', solveIt)
    footer = `<div class="row extras">${btn('shuffle', t('Shuffle again', 'Noch mal mischen'), 'Shuffle', 'link')}${check}</div>`
    const other = learning ? btn('fast', solveIt, 'Zap') : btn('learn-mixed', learnIt, 'BookOpen')
    footer = `<div class="row ways">${other}${big ? recordButton('record-shuffled') : ''}</div>${footer}`
    words = ['mixReady']
  } else if (view === 'done') {
    const title = t('You did it!', 'Geschafft!')
    const note = pattern
      ? t(
          `You made a pattern: ${stageName(7, pattern)}!`,
          `Dein Muster ist fertig: ${stageName(7, pattern)}!`,
        )
      : t('All six sides match. Nice work!', 'Alle sechs Seiten stimmen. Gut gemacht!')
    content = `<span class="trophy">${icon('Trophy', 58)}</span><h2>${title}</h2><p>${note}</p>`
    forward = btn('home', t('Back home', 'Zur Startseite'), 'Home', 'primary')
    if (pattern) {
      forward = next('fast', t('Solve it', 'Würfel lösen'))
      footer = more
    } else if (drill) {
      forward = next('practice', t('More practice', 'Weiter üben'))
      footer = btn('repeat-drill', t('Try again', 'Noch mal'), 'RotateCcw', 'link')
    } else if (demo) footer = btn('long-demo', t('Watch a longer demo', 'Längere Demo'), 'Shuffle', 'link')
    words = [pattern ? 'patternDone' : 'done']
  } else {
    const turn = turns[index] ?? turns.at(-1)!
    const stage = pllLabel ?? stageName(turn.stage, turn.goal)
    const fix = detail === 'play' ? correction(session!) : undefined
    const targetHold = !fix && turn.targetHold
    const letter = fix ? local(hold, fix.move) as Move : turn.local
    const title = targetHold ? gripInstruction(targetHold) : turnWords(instruction(letter))
    const why = route || trick ? undefined : explain(turn, state, timeline[index + 1])
    // Count just this stage, so the child sees a reachable goal rather
    // than a hundred turns still to go.
    const stageTurns = turns.filter((t) => t.stage === turn.stage && !t.trick)
    const number = stageTurns.indexOf(turn) + 1
    const newStage = number === 1
    const goal = `<div class="goal">${route ? icon(symbol) : turn.piece ? [...turn.piece].map(dot).join('') : dot('D')} ${stage}${notation && !big ? `<code>${turn.local}</code>` : ''}</div>`
    const beat = explanation !== 'none' ? turn.beat : undefined
    const goalLink = btn('goal', t('Goal', 'Ziel'), 'BookOpen', 'link')
    const after = detail === 'result',
      thinking = detail === 'why'
    forward = next('advance', demo ? t('Next turn', 'Weiter') : didIt())
    if (live?.observed) {
      const half = live.phase === 'half'
      display = engine.apply(state, live.observed)
      move = half ? live.observed : (inverse(live.observed) as Move)
      const seen = route?.hold ? (local(route.hold, move) as Move) : localMove(move, trick)
      content = `<span class="goal">${icon(half ? 'RotateCcw' : 'Undo2')}${half ? t('Halfway there!', 'Halb geschafft!') : t('Let’s turn it back', 'Zug rückgängig machen')}</span>
        <h2>${turnWords(instruction(seen))}</h2><p class="muted">${half ? t('One more turn in the same direction.', 'Noch einmal in dieselbe Richtung.') : t('That looks like a different turn. I’ll wait until your cube matches again.', 'Das sieht nach einem anderen Zug aus. Ich warte, bis dein Würfel wieder passt.')}</p>`
      words = [half ? 'liveHalf' : 'liveUndo', seen]
      forward = half
        ? next('advance', t('I did it!', 'Geschafft!'))
        : btn('check', t('Check my cube', 'Würfel prüfen'), 'ScanLine', 'primary')
      if (!half) footer = ''
    } else if (trick) {
      const preview = detail === 'goal'
      piece = turn.piece
      if (preview || after) display = timeline[index + (after ? 1 : turn.total - turn.step + 1)]
      else move = turn.move
      const note =
        preview || after
          ? t('Just look. Don’t turn yet!', 'Nur schauen. Noch nicht drehen!')
          : explanation === 'coach'
            ? turnWords(trickBeat(trick, turn.step))
            : ''
      content = `<div class="goal">${trickTitle(trick.id)} · ${turn.step}/${turn.total}${notation ? `<code>${turn.local}</code>` : ''}</div>
        <div class="progress"><i style="width:${(100 * turn.step) / turn.total}%"></i></div>
        ${holdLabel(hold)}
        <h2>${preview ? t('After the trick', 'Nach dem Trick') : after ? t('After this turn', 'Nach diesem Zug') : title}</h2>
        ${note ? `<aside class="reason"><p class="note">${note}</p></aside>` : ''}
        ${detail === 'play' ? `<div class="row explain">${btn('why', t('Explain trick', 'Trick erklären'), 'Lightbulb', 'link')}${goalLink}${resultLink}</div>` : ''}`
      words = preview ? ['coachGoal'] : after ? ['result'] : [turn.local]
    } else if (detail === 'goal') {
      // Preview the end of this piece's full lesson, not just the next
      // turn or a generic solved cube. Never move the physical playhead.
      display = timeline[index + turn.total - turn.step + 1]
      const cue = turn.goal as Cue
      const face = turn.stage === 2 ? turn.piece[0] : turn.stage >= 3 ? 'D' : 'U'
      const target = `<div class="target-face">${grid(side(display, face))}${face === 'U' ? t('Top', 'Oben') : face === 'D' ? t('Bottom', 'Unten') : colorName(face)}</div>`
      content = `<span class="goal">${icon('BookOpen')}${stage}</span>
        <h2>${t('Our goal', 'Unser Ziel')}</h2>
        <div class="goal-preview">${target}<p class="note">${turnWords(cueText(cue))}</p></div>
        <strong>${t('Just look. Don’t turn yet!', 'Nur schauen. Noch nicht drehen!')}</strong>`
      words = ['coachGoal', cue]
    } else {
      move = after || targetHold ? undefined : turn.move
      if (targetHold && !after) carry = hold
      if (after) display = timeline[index + 1]
      if (fix) {
        display = fix.state!
        move = fix.move as Move
        if (fix.undo) forward = next('advance', turnedBack())
      }
      piece = thinking || (beat && !after) ? turn.piece : undefined
      const cue = beat && !thinking && !after ? coachCue(beat, turn.step, newStage) : undefined
      const note = after
        ? t('It should look like this after the turn.', 'So soll es nach der Drehung aussehen.')
        : cue
          ? turnWords(cueText(cue))
          : why?.text
      const trick =
        beat && cue
          ? `<div class="trick-name">${trickName(beat)}
        <span>${Array.from({ length: beat.length }, (_, i) => `<i class="${i + 1 === beat.number ? 'now' : i < beat.number ? 'past' : ''}"></i>`).join('')}</span>
      </div>`
          : ''
      content = `${goal}
        <div class="progress"><i style="width:${(100 * number) / stageTurns.length}%"></i></div>
        <small>${t('Turn', 'Drehung')} ${number} ${t('of', 'von')} ${stageTurns.length}</small>
        ${big ? turnLetters(letter) : activeTrick(turn)}<h2>${title}</h2>
        ${fix ? `<p class="fix">${fix.text}</p>` : ''}
        ${beat || detail !== 'play' ? `<aside class="reason">${trick}<p class="note">${note}</p></aside>` : ''}
        <div class="row explain">
          ${!route && !thinking ? btn('why', t('Why?', 'Warum?'), 'Lightbulb', 'link') : ''}
          ${beat ? goalLink : ''}
          ${after ? (route ? btn('play', t('Replay', 'Nochmal'), 'RotateCcw', 'link') : '') : resultLink}
        </div>`
      words = after ? ['result'] : thinking && why ? [why.cue] : cue ? [cue, turn.move] : targetHold ? [] : [letter]
      if (detail === 'play' && newStage && !pattern && !drill && !pllSetup && !shuffling)
        words.unshift(route ? 'fast' : stages[turn.stage])
    }
  }
  const action =
    view === 'done' && index
      ? 'prev'
      : drill
        ? 'practice'
        : pattern
          ? 'home'
          : pllSetup
            ? 'pll-cancel'
            : route?.learn !== undefined
              ? 'leave-shuffle'
            : shuffling && view === 'hold' && !index
              ? 'review-start'
            : route && !demo
              ? 'solver'
              : 'lessons'
  const preview = guide && view === 'turn' && detail !== 'play'
  if (preview) forward = next('play', t('Back to my turn', 'Zurück zum Zug'))
  const previous = preview
    ? ''
    : view === 'own'
      ? tool('back-own', t('Back', 'Zurück'), 'ArrowLeft')
      : view === 'turn' ||
          (view === 'try' && lastMix && !index) ||
          (big && index && view === 'milestone') ||
          (guide && index && (view === 'done' || view === 'milestone' || view === 'hold'))
        ? tool('prev', t('Previous turn', 'Vorige Drehung'), 'ArrowLeft')
        : ''
  // On a big cube, say which layers turn and show where the turn leads.
  const ahead = big && view === 'turn' && move ? turnBig(display, move) : undefined
  const finishingRecording = recordingAfterShuffleScan()
  const roomy = !!finishingRecording || big && view !== 'done'
  solve(
    `${roomy ? '<div class="turn-views">' : ''}<div class="stage"><div id="model"></div>
      ${offer ? btn('tricks', explanation === 'teacher' ? t('Start lesson', 'Lektion starten') : t('Pick a trick', 'Trick wählen'), 'Puzzle', 'try-tricks') : ''}</div>${roomy ? `<div class="rest-views">${ahead ? restViews() : ''}</div></div>` : ''}
      <div class="instructions">
        <div class="lesson-copy">${content}</div>
        <div class="step-buttons${liveThroughout() ? ' dock' : ''}">${previous}${forward}</div>
        <div class="lesson-footer">${footer}</div>
      </div>`,
    guide && view === 'hold' ? 'entry' : '',
    action,
  )
  if (finishingRecording) finishingRecording.showDone(main.querySelector('.rest-views')!, session!)
  show(display, {
    move, piece, carry, orientation: shuffling && view === 'turn' && (carry || detail === 'result') ? turns[index + 1]?.hold ?? session!.endHold : hold, glide: guide && view === 'hold',
    heads: big || (shuffling && state.length === 54),
    after: ahead ? { state: ahead, ...restCanvases() } : undefined,
  })
  if (!document.hidden) speak(words)
}

// What a scan offers once it has seen enough. Of several cubes the keys never
// pick one unseen: they only step in, and the cubes take over from there.
const ANSWER = '.which button:not(:disabled), #scan-help [data-action^=review-]'
const press = (button: HTMLButtonElement) => (button.closest('.which') ? button.focus() : button.click())

document.addEventListener('keydown', (e) => {
  const big = !!bigSize()
  const reviewing = setup instanceof BigSetup || (setup instanceof Setup && /^(review|search)$/.test(setup.page))
  if (setup ? !reviewing : !big && view === 'home' && !section) return
  if (e.defaultPrevented || e.isComposing) return
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
  if (section instanceof Learn && [' ', 'ArrowRight', 'Enter'].includes(e.key) &&
      section.blockAdvance(e.repeat) && !(e.target as HTMLElement).closest('dialog, input, textarea, select, button:not(.primary)')) {
    e.preventDefault()
    return
  }
  const scanning = section instanceof BigLearn || section instanceof Learn ? section.rescanning : live instanceof TurnsLive && live.rescan
  const scanKey = rescanKey(e.key)
  if (scanning && scanKey) {
    const target = e.target as HTMLElement
    if (target.closest('dialog, input, select, textarea')) return
    if (scanKey === 'stay' && e.key !== 'ArrowRight' && target.closest('.live-tools button, .scan-progress + button')) return
    e.preventDefault()
    if (e.repeat) return
    if (scanKey !== 'stay' || e.key !== 'ArrowRight' && target.closest('.learn-live [data-action=learn-rescan]')) {
      if (section instanceof BigLearn || section instanceof Learn) section.action('learn-cancel-scan')
      else if (live instanceof TurnsLive) live.action('learn-cancel-scan')
    }
    return
  }
  if (e.key === 'Escape' && scanKey) {
    if (live instanceof TurnsLive) return void live.action(scanKey)
    if (section instanceof Learn) return section.action(scanKey)
  }
  if (e.key === 'Escape' && setup instanceof BigSetup && setup.rescanning) return setup.action('cancel')
  const leaving = e.key === 'Escape' && !!setup?.page.endsWith('/record')
  if (!leaving && e.key !== ' ' && e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
  const target = e.target as HTMLElement
  if (target.isContentEditable || target.closest('dialog, input:not([type=checkbox]), textarea, select'))
    return
  if (e.key === ' ' && target.closest('button, input, summary')) return // Keep native keyboard activation.
  if (section instanceof Speed) {
    const control = e.key === ' ' ? 'pll-play' : e.key === 'ArrowLeft' ? 'pll-prev' : 'pll-next'
    const step = e.key === 'ArrowLeft' ? 'tutorial-prev' : 'tutorial-next'
    const button = main.querySelector<HTMLButtonElement>(`[data-action="${control}"], [data-action="${step}"]`)
    if (!button) return // The timer handles Space during execution drills.
    e.preventDefault()
    if (!e.repeat) button.click()
    return
  }
  const step = main.querySelector('[data-lesson-step]')
  if (step) {
    if (view === 'turn' && !section && e.key !== 'ArrowLeft' && performance.now() - passedAt < 700) return e.preventDefault()
    const button = stepKey(step, e.key)
    if (!button) return
    e.preventDefault()
    if (!e.repeat) button.click()
    return
  }
  if (section instanceof Learn || section instanceof BigLearn || section instanceof BigStart) {
    // In the editor the arrows on a color or a square aren't meant for the page.
    if (target.closest('.board, .palette, .paint-tools .tool')) return
    // Every screen has one way forward. The scanner takes a picture, unless
    // it has seen enough to go on.
    const button = main.querySelector<HTMLButtonElement>(
      e.key === 'ArrowLeft' ? '.work > .back, .hero > .back' : ANSWER,
    ) ?? (e.key === 'ArrowLeft' ? null : main.querySelector<HTMLButtonElement>(
      '[data-action=take], :is(.learn, .hero, .work) .primary:not(:disabled)'))
    if (!button) return
    e.preventDefault()
    if (!e.repeat) press(button)
    return
  }

  // Follow the visible controls, including the return action in a preview.
  const prev = leaving || e.key === 'ArrowLeft'
  // This press was meant for the screen that has just gone on by itself.
  if (!prev && performance.now() - passedAt < 700) return e.preventDefault()
  const shuffling = !!session?.progress.route?.shuffle
  const selector = main.querySelector('.planning')
    ? prev ? '.planning > .back' : '.planning .primary'
    : big && !setup && view === 'home'
    ? prev ? '.welcome .back' : '[data-action=solver]'
    : big && !setup && view === 'solver'
    ? prev ? '.hero .back' : '.hero .primary'
    : setup instanceof BigSetup && setup.page.endsWith('/scan') && !prev
    ? main.querySelector(ANSWER) ? ANSWER : '[data-action=take]'
    : reviewing || ((shuffling || big) && view === 'hold' && prev)
    ? prev ? '.work > .back' : '.work .primary:not(:disabled)'
    : (shuffling || big) && view === 'done' && !prev
    ? '.step-buttons .primary'
    : main.querySelector('.example-controls')
    ? `.example-controls button:${prev ? 'first' : 'last'}-child`
    : main.querySelector('.guide')
      ? view === 'turn' && detail !== 'play'
        ? '.step-buttons [data-action=play]'
        : prev
          ? '.step-buttons .tool, .picker-tools .tool'
          : '.step-buttons .primary, .step-buttons .secondary, .picker-tools .primary, [data-action=outcome].primary'
      : big && view === 'turn' && !prev
        ? ':is(.step-buttons, .dock) .primary'
        : `[data-action="${prev ? 'prev' : view === 'turn' ? 'advance' : 'play'}"]`
  const button = main.querySelector<HTMLButtonElement>(selector)
  if (!button) return
  e.preventDefault()
  if (!e.repeat) press(button)
})
document.addEventListener('change', (e) => {
  const target = e.target as HTMLSelectElement
  if (target.id === 'cube-style') {
    localStorage.cubeStyle = target.value
    $('#cube-style-name').textContent = target.selectedOptions[0].text
    model?.setStyle(cubeStyle())
  }
  if (target.id === 'language') {
    language(target.value)
    render()
  }
})
// Painting with the keyboard draws the squares anew. Stay on the same one, or
// the next Space would leave the page.
function refocus(e: MouseEvent, action: string) {
  if (e.detail || !/^(big-cell|big-paint|square|paint-[URFDLB]|fill|roll|undo)/.test(action)) return
  main.querySelector<HTMLElement>(`[data-action="${action}"]`)?.focus()
}
document.addEventListener('click', (e) => {
  const control = (e.target as Element).closest<HTMLElement>('[data-action]')
  const action = control?.dataset.action
  if (!action) return
  // After a mouse click, Space goes on with the lesson instead of pressing
  // the same button again. Keyboard users keep their focus.
  if ((section instanceof Learn || lessonShuffle() || bigSize()) && e.detail) control.blur()
  if (action === 'sound') {
    sound = !sound
    localStorage.sound = String(sound)
    header(sound)
    speak(narration)
    return
  }
  if (action === 'home' || action === 'solver' || action === 'lessons') return go(action)
  if (action === 'learn' && bigSize()) return openAnchor(`learn/${size()}x${size()}`)
  if (['library', 'learn', 'speed'].includes(action) || action.startsWith('speed/')) return openAnchor(action)
  if (section instanceof Speed && ['pll-solved', 'pll-scan', 'pll-manual'].includes(action))
    return setupPll(section, action)
  if (section instanceof BigLearn && (action === 'learn-enter-current' || action === 'learn-rescan' && section.cameraMissing)) {
    const lesson = section.snapshot()
    closeSection()
    setup = scanBig(bigSize()!, false, undefined, () => openLesson(lesson.snapshot()), (state, palette) => {
      const resumed = lesson.snapshot()
      resumed.acceptScan(state, palette, () => {
        setLive(true)
        openLesson(resumed)
      })
    }).open(lesson.editable, lesson.palette)
    return render()
  }
  if (section) {
    section.action(action)
    return refocus(e, action)
  }
  if (pllSetup && (action === 'pll-practice' || action === 'pll-cancel'))
    return returnToSpeed(action === 'pll-practice')
  if (action === 'stop-search') {
    if (pllSetup && !setup) return returnToSpeed()
    const leave = session ? undefined : searching?.leave
    searching?.cancel()
    searching = undefined
    return leave ? leave() : render()
  }
  if (action === 'patterns-scan') return openSetup(action)
  if (choices) {
    if (action === 'patterns-back') choices = undefined
    else if (action === 'patterns-pattern') choices.source = 'pattern'
    else if (action === 'patterns-solved') choices.source = 'solved'
    else if (action.startsWith('pattern-')) return pickPattern(action.slice(8))
    return render()
  }
  if (setup instanceof BigSetup) {
    setup.action(action)
    return refocus(e, action)
  }
  if (action === 'scan' || action === 'manual' || action === 'check') return openSetup(action)
  if (setup) return setup.action(action)
  if (action === 'patterns') return showPatterns()
  if (action === 'resume') return resume()
  if (action === 'shuffle-solved' && bigSize()) {
    useChoice({ on: true })
    return startShuffle({ start: solvedCube(), practice: false, index: 0, palette: lastPalette(size()) }, { fromHome: true })
  }
  const chosen = /^size-(\d)$/.exec(action)
  if (chosen) {
    setSize(Number(chosen[1]) as Size)
    return go('home')
  }
  if (action === 'practice') return go('practice')
  if (action.startsWith('drill-')) return prepare(drills[Number(action.slice(6))])
  if (action === 'demo') return start({ start: engine.apply(solved, shortDemo), practice: 'demo', index: 0 })
  if (action === 'long-demo') return start({ start: scramble, practice: 'demo', index: 0 })
  if (!session) return
  if (action === 'pll-ready' && pllSetup && view === 'hold') {
    session.progress.index = session.turns.length
    return go('done')
  }
  // Back from a milestone or a teacher's check can reopen the very same
  // turn Live last saw. Don't count its still-visible result a second time.
  if (action === 'prev' && view !== 'turn' && !session.progress.route) live?.reset()
  if (action.startsWith('jump-')) {
    // Jump to the state *before* this turn. Never carry an observation
    // (especially a half-finished double turn) across a manual seek.
    if (session.progress.route) stopLive()
    else live?.reset()
    lesson = undefined
    delete session.progress.corrections
    session.progress.index = Number(action.slice(5))
    return go('turn')
  }
  if (lessonShuffle()) {
    if (action === 'learn-letters') return main.querySelector<HTMLDialogElement>('.letter-key')?.showModal()
    const n = bigSize()
    if (action === 'learn-enter-current' && n) return editBigShuffle(n)
    if (action === 'learn-side-scan' || action === 'learn-enter-current') return openSetup('check')
    if (live instanceof TurnsLive && live.rescan) {
      if (action === 'prev' || action === 'leave-shuffle') return void live.action('learn-cancel-scan')
      if (action === 'advance' || action === 'play') return
    }
    if (action === 'learn-rescan' && !live) {
      setLive(true)
      live = startLive()
      if (n && live instanceof TurnsLive && live.canSetUp) {
        live.action(action)
        return render()
      }
    }
    if (action === 'learn-rescan' && n && live instanceof TurnsLive && !live.canSetUp) return editBigShuffle(n)
  }
  if (action === 'notation') {
    if (pllSetup) pllSetup.notation = !pllSetup.notation
    else {
      preferNotation = !preferNotation
      localStorage.notation = String(preferNotation)
    }
    render()
    return
  }
  if (action === 'live' || action === 'live-retry') {
    setLive(!live || action === 'live-retry')
    if (live && action === 'live') stopLive()
    else live = startLive()
    returned = false
    return render()
  }
  if (action === 'mirror') return // Camera handles this on the button, not as a lesson action.
  if (action === 'live-replay') return render()
  if (action === 'live-flip') return live?.flip()
  if (live instanceof TurnsLive && live.action(action)) return
  if (action === 'explain' || action === 'teaching') {
    const mode = action === 'explain' ? 'teacher' : 'coach'
    setExplanation(explanation === mode ? 'none' : mode)
    if (pickerState?.root && explanation === 'teacher') return go('tricks')
    if (view === 'teach' && lesson) {
      const turn = session.turns[session.progress.index]
      if (!turn) return go('done')
      // A found piece may still be shown in the search grip. Don't skip the regrip.
      if (lesson.frame === 0 && lesson.from && lesson.from !== turn.trick?.hold) return go('hold')
      if (session.progress.index !== lesson.start && turn.step === 1) return go('tricks')
      return go('turn')
    }
    return render()
  }
  if (action === 'tricks') return go('tricks')
  if ((action === 'hunt-list' || action === 'hunt-go') && pickerState) {
    if (action === 'hunt-list') hunting.list = true
    else hunting.ready = true
    return render()
  }
  if (
    lesson &&
    explanation === 'teacher' &&
    (view === 'teach' || view === 'turn') &&
    detail === 'play' &&
    !live?.observed
  ) {
    const built = lessonNow()
    const frame = built?.frames[lesson.frame]
    if (built && frame) {
      if (action === 'prev') return stepLesson(built, -1)
      if (action === 'teach-next') {
        if (frame.kind === 'ask' && lesson.answer !== frame.correct) return
        return stepLesson(built, 1)
      }
      if (action.startsWith('teach-answer-')) {
        lesson.answer = Number(action.slice(13))
        if (lesson.answer !== frame.correct) {
          lesson.mistake = true
          lesson.wrong = [...(lesson.wrong ?? []), lesson.answer]
        }
        return render()
      }
      if (action === 'teach-try' || action === 'teach-again') {
        lesson.tried = true
        return render()
      }
      if (action === 'teach-long') {
        lesson = { ...lesson, long: true, frame: Number(!!lesson.found), answer: undefined, wrong: undefined }
        return go('teach')
      }
    }
  }
  if (action === 'close-example' || action.startsWith('example-')) {
    if (action === 'close-example') detail = 'play'
    else exampleStep = Number(action.slice(8))
    return render()
  }
  if (action === 'why' || action === 'explain-guided') {
    exampleStep = 0
    detail =
      action === 'explain-guided' || pickerState || session.turns[session.progress.index]?.trick
        ? 'example'
        : 'why'
    return render()
  }
  if (pickerState) {
    if (action === 'reset-view') return model?.resetView()
    if (action === 'picker-prev') {
      if (pickerState.parent) pickerState = pickerState.parent.snapshot()
      else if (hunting.list && explanation === 'teacher' && hunt(pickerState.options)) hunting.list = false
      else return go('hold')
      return render()
    }
    if (action === 'hold') {
      if (hunting.ready && pickerState.previous?.stage !== pickerState.options[0]?.stage) {
        hunting = {}
        return render()
      }
      return go('hold')
    }
    if (
      action === 'recommend' &&
      explanation === 'teacher' &&
      pickerState.root &&
      !hunting.list &&
      hunt(pickerState.options)
    )
      return beginLesson(pickerState.options[0], 'shown')
    if (action === 'guided' || action === 'begin-trick' || action === 'own-trick') {
      const planned = branch(engine, session, action === 'guided' ? undefined : pickerState.selected)
      if (planned) {
        if (action === 'guided' && explanation === 'teacher') setExplanation('none')
        session = planned
        return go(action === 'guided' ? 'hold' : action === 'own-trick' ? 'own' : 'turn')
      }
      pickerState.rethink = true
    } else {
      pickerState.pick(action)
      if (action.startsWith('family-')) model?.resetView()
    }
    return render()
  }
  if (view === 'own') {
    if (action === 'back-own') {
      if (detail === 'play') {
        huntNext = { list: true, selected: session.turns[session.progress.index].trick }
        return go('tricks')
      }
      detail = 'play'
      return render()
    }
    if (action === 'play') return go('turn')
    if (action === 'matched') {
      session.progress.index += session.turns[session.progress.index].total - 1
      return advance()
    }
    if (action === 'compare') detail = 'goal'
    return render()
  }
  if (action === 'repeat-drill' && session.drill) return prepare(session.drill, session.progress.palette)
  if (view === 'try') {
    if (action === 'prev' && lastMix) {
      session = plan(engine, { ...lastMix, index: lastMix.index - 1, palette: session.progress.palette })
      return go('turn')
    }
    if (action === 'reveal') return go('turn')
    if (action === 'solved-it') {
      session.progress.index = session.turns.length
      return go('done')
    }
    detail = action === 'hint' ? 'why' : 'play'
    return render()
  }
  if (action === 'more-patterns') return showPatterns(fromHere())
  if ((action === 'regrip-x' || action === 'regrip-y') && session.progress.route) return regrip(action[7])
  if (action === 'review-start') {
    reviewCube(session.progress)
    return render()
  }
  // They still hold the big cube as the last turn left it.
  if (action === 'shuffle') return startShuffle(fromHere(), fromLearn() ?? (lessonShuffle() ? { hold: currentHold(session) } : {}))
  if (action === 'leave-shuffle') return exitShuffle()
  if (action === 'record-shuffled') {
    const { timeline, progress } = session
    setup = scanBig(bigSize() as Big, true).open(timeline.at(-1)!, progress.palette).record(session.turns.map(t => t.local).join(' '), progress.route?.hold ?? 'UF')
    return render()
  }
  if (action === 'learn-mixed') {
    const { start, palette } = fromHere()
    const n = bigSize()
    if (n) {
      const hold = currentHold(session)
      return whenPlanned(start, n, 'learn-mixed', () => openLesson(new BigLearn(engine, centers(start, n), render, lessonExits(n, true), palette).fromHold(hold)))
    }
    return openAnchor(`learn/${learnCube(engine, start, palette, undefined, currentHold(session))}`)
  }
  // A big cube's search has a screen of its own.
  if (action === 'fast' && bigSize()) return reviewCube(fromHere()).action('big-solve')
  if (action === 'fast') return startFast(fromHere())
  if (action === 'learn') return start(fromHere())
  if (action === 'advance') {
    if (shuffleSetup && live instanceof TurnsLive && live.canSetUp && main.querySelector('.getting-set-up')) {
      shuffleSetup = false
      if (!session.turns[session.progress.index]?.targetHold) return render()
    }
    if (live instanceof TurnsLive) {
      if (live.did()) return
    } else {
      if (finishRegrasp(session)) return go('turn')
      const fix = correction(session)
      if (fix && !applyTurns(session, [fix.move])) return go('turn')
    }
    return advance()
  }
  if (action === 'prev') {
    if (live instanceof TurnsLive) live.back()
    else if (session.progress.corrections || session.progress.regrasp) stepBack(session)
    if (session.progress.index === 0) {
      if (lessonShuffle()) return exitShuffle()
      if (liveThroughout()) {
        live?.reset()
        returned = true
      }
      return go(lastMix && !session.preparing ? 'try' : 'hold')
    }
    session.progress.index--
    go('turn')
  }
  if (action === 'play' || action === 'result' || action === 'goal') {
    if (view === 'milestone' && explanation === 'teacher' && canPick(session.turns, session.progress.index))
      return go('tricks')
    if (view === 'hold' || view === 'milestone') return go('turn')
    detail = action
    render()
  }
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden && live) {
    stopLive()
    render()
  } else if (!document.hidden && !live && liveOn() && !setup && !searching && !choices &&
    (section ? section instanceof Learn || section instanceof BigLearn : liveThroughout())) render()
})
window.addEventListener('pagehide', () => {
  if (!(section instanceof Library)) section?.dispose()
  stopLive()
  closeSetup()
  speak([])
})
window.addEventListener('pageshow', (e) => {
  if (!e.persisted) return
  // pagehide closed the scanner. Return to the source picker rather than
  // leaving its suspended case attached to the home screen.
  if (pllSetup && !session && !searching) return returnToSpeed()
  render()
})
openAnchor(location.hash.slice(1))
