import '@fontsource-variable/nunito'
import '@fontsource/caveat/latin-700.css'
import './style.css'
import { watchUpdates } from './pwa'
import { Cube, type CubeOptions } from './cube'
import { coachCue, cueText, trickName } from './coach'
import { narrate } from './speech'
import { drills, shortDemo, longDemo, practicePicker, type Drill } from './practice'
import { lines, milestones, stages, type Cue, type Move } from './lines'
import { usePalette, colorCue } from './palette'
import { createEngine, side, solved } from './engine'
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
  instruction,
  inverse,
  localMove,
  plan,
  stageName,
  milestone,
  trickLesson,
  type Progress,
} from './lessons'
import { TrickPicker, achievement, activeTrick, holdLabel, trickExample, trickGuide } from './tricks'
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
import { patterns, picker } from './patterns'
import { Setup } from './setup'
import { search } from './search'
import { Live } from './live'
import { Transcript } from './transcript'
import { Speed } from './speed'
import { pllTarget } from './pll'
import { Library } from './library'
import { home, startPage } from './home'
import { Navigation } from './navigation'

const main = $('main')
const holder = document.createElement('div')
holder.className = 'scene'
let model: Cube | undefined
let sound = localStorage.sound === 'true'
let teaching = localStorage.teaching === 'true'
let preferNotation = localStorage.notation === 'true'
// Teach each trick like a lesson: find the piece, see where it goes and
// why, then turn. Without it the trick screens only list the turns.
let explaining = localStorage.explain !== 'false'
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
let hunting: { note?: string; list?: boolean; ready?: boolean } = {}
let huntNext: typeof hunting = {} // how the next search opens
const transcript = new Transcript()
let narration: Cue[] = []
let live: Live | undefined
let setup: Setup | undefined
let choices: { source: 'solved' | 'pattern' | 'scanned'; cube: Progress } | undefined
let searching: { cancel: () => void; retry: () => void; failed?: boolean } | undefined
let session: ReturnType<typeof plan> | undefined
let lastMix: Progress | undefined
let section: Library | Speed | undefined
// Suspend the case picker (including its training round) while the normal
// scanner, search and lesson screens own rendering and input.
let pllSetup: { speed: Speed; id: string; state: string; hold: string; notation: boolean } | undefined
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

const navigation = new Navigation(openAnchor)

function leavePage() {
  if (section instanceof Speed) section.dispose()
  section = pllSetup = undefined
  stopLive()
  closeSetup()
  searching?.cancel()
  searching = undefined
}

// Only these entry points are meaningful without the originating lesson.
// Never let an external link start the camera or change saved progress.
function openAnchor(name: string) {
  leavePage()
  choices = session = lastMix = pickerState = undefined
  view = name === 'practice' || name === 'lessons' || name === 'solver' ? name : 'home'
  detail = 'play'
  if (name === 'speed' || name.startsWith('speed/')) section = new Speed(render, name.split('/')[1])
  if (name === 'library' || name.startsWith('library/')) {
    section = new Library(engine, () => go('lessons'), render, name.split('/')[1])
  }
  if (name === 'colors') return openSetup('manual')
  if (name === 'patterns' || name === 'patterns/undo') {
    choices = {
      source: name === 'patterns' ? 'solved' : 'pattern',
      cube: { start: solved, practice: false, index: 0 },
    }
  }
  render()
}

function pageName() {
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
  return detail === 'play' ? 'solve' : 'preview'
}

function rememberPage() {
  // Share the immutable plan, not the current playhead. Visiting a past
  // screen doesn't edit the saved solve: only a new decision or turn does.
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
  }
  navigation.show(pageName(), () => {
    leavePage()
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
    if (saved.retry) return saved.retry()
    render()
  })
}

function speak(cues: Cue[]) {
  narration = cues
  narrate(sound ? cues : [])
}
function show(state: string, options: CubeOptions = {}) {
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
function closeSetup() {
  setup?.dispose()
  setup = undefined
}
function start(progress: Progress) {
  closeSetup()
  lastMix = undefined
  session = plan(engine, progress)
  go(progress.choosing && canPick(session.turns, progress.index) ? 'tricks' : 'hold')
}
function prepare(drill: Drill, palette?: Progress['palette']) {
  const target = engine.apply(solved, drill.moves)
  start({ start: solved, practice: drill, index: 0, palette, route: { target, moves: drill.moves } })
}
function startFast(progress: Progress, target = solved, pattern?: string) {
  // Keep the inverse recipe as a verified fallback, especially for Superflip.
  const preset = target === solved && patterns.find((p) => engine.apply(solved, p.moves) === progress.start)
  searching = {
    retry: () => startFast(progress, target, pattern),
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
        start({ ...progress, route: { ...result, target, pattern } })
      },
      preset ? inverse(preset.moves) : undefined,
    ),
  }
  render()
}
function setupPll(speed: Speed, action: string) {
  const p = speed.setupCase
  if (!p) return
  speed.dispose()
  section = undefined
  pllSetup = { speed, id: p.id, ...pllTarget(p), notation: true }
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
function showPatterns(cube: Progress = { start: solved, index: 0, practice: false }) {
  choices = { source: cube.start === solved ? 'solved' : 'scanned', cube }
  render()
}
function pickPattern(id: string) {
  const { source, cube } = choices!
  const { moves } = patterns.find((p) => p.id === id)!
  const target = engine.apply(solved, moves)
  if (source === 'scanned') return startFast(cube, target, id)
  if (source === 'pattern')
    return start({ ...cube, start: target, route: { target: solved, moves: inverse(moves) } })
  start({ ...cube, route: { moves, target, pattern: id } })
}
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
  if (!explaining || progress.route) {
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
    if (!fresh || turn.step > 1) lesson!.frame = here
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
  const now = ++progress.index
  const built = explaining && turns[now - 1].trick ? lessonNow() : undefined
  if (built) {
    lesson = { ...lesson!, frame: lesson!.frame + 1, answer: undefined, wrong: undefined, tried: false }
    const frame = built.frames[lesson.frame]
    if (frame) return go(frame.kind === 'turn' ? 'turn' : 'teach')
    lesson.frame--
    return stepLesson(built, 1)
  }
  if (turns[now - 1].trick && turns[now]?.step === 1) return go('tricks')
  go(turns[now] && turns[now].stage !== turns[now - 1].stage ? 'milestone' : 'turn')
}
function openSetup(mode: string) {
  stopLive()
  choices = undefined
  closeSetup()
  const interactive =
    mode === 'check' && (pickerState || (session && session.turns[session.progress.index]?.trick))
  // Stop the render loop while the camera is in use.
  model?.show(solved)
  setup = new Setup(
    engine,
    {
      speak,
      changed: rememberPage,
      cancel: () => {
        if (pllSetup && !session) return returnToSpeed()
        closeSetup()
        if (mode === 'patterns-scan') return showPatterns()
        render()
      },
      begin: (state, palette, action) => {
        if (pllSetup)
          return startFast({ start: state, practice: 'pll', index: 0, palette }, pllSetup.state)
        const progress: Progress = {
          start: state,
          practice: mode === 'check' ? (session?.drill ?? false) : false,
          index: 0,
          palette,
        }
        if (action === 'patterns') return showPatterns(progress)
        const route = mode === 'check' ? session?.progress.route : undefined
        if (action === 'fast' || route) startFast(progress, route?.target, route?.pattern)
        else start(interactive ? { ...progress, choosing: true } : progress)
      },
      jump: (index, palette) => {
        closeSetup()
        session!.progress.index = index
        // A check can calibrate a manual solve or practice for Live mode.
        session!.progress.palette ??= palette
        go(interactive && canPick(session!.turns, index) ? 'tricks' : view === 'try' ? 'try' : 'hold')
      },
    },
    mode,
    mode === 'check' && session
      ? {
          preparing: session.preparing,
          trying: view === 'try',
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
function go(to: typeof view) {
  if (section instanceof Speed) section.dispose()
  section = undefined
  searching?.cancel()
  searching = undefined
  choices = undefined
  closeSetup()
  detail = 'play'
  pickerState = undefined
  view = to
  if (view !== 'turn' && view !== 'teach') lesson = undefined
  if (view === 'home' || view === 'practice' || view === 'solver' || view === 'lessons') {
    session = undefined
    pllSetup = undefined
    lastMix = undefined
  }
  if (session) {
    if (session.progress.index >= session.turns.length) {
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
      // There is nothing to hunt for in the last layer: read the pattern.
      const first = pickerState.options[0]
      if (explaining && !hunting.list && !session.progress.route && first?.stage > 2)
        return beginLesson(first)
    } else delete session.progress.choosing
    if (!session.progress.practice) {
      if (view === 'done') localStorage.removeItem('progress')
      else localStorage.progress = JSON.stringify(session.progress)
    }
  }
  render()
}
function phaseTimeline(current: number, done?: boolean[]) {
  const phases = Array.from({ length: 7 }, (_, i) => {
    const name = done ? achievement(i) : stageName(i)
    const complete = done ? done[i] : i < current
    const label = complete ? `${name} – ${t('done', 'geschafft')}` : name
    const available = pickerState?.root && pickerState.options.some((o) => o.stage === i)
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

function render() {
  if (section instanceof Speed) section.dispose()
  const taught = session && !setup && !searching && !choices && !section ? syncLesson() : undefined
  const canLive =
    (view === 'turn' || view === 'milestone' || view === 'teach') && session?.progress.practice !== 'demo'
  if (!canLive) stopLive()
  // Previewing a result or reading a milestone must never advance a turn.
  if (view !== 'turn' || detail !== 'play') live?.stop()
  else live?.prepare(session!)
  speak([])
  header(sound)
  if (searching || choices || !setup) rememberPage()
  if (searching) {
    const title = searching.failed
      ? t('I couldn’t find a shortcut.', 'Ich habe keine Abkürzung gefunden.')
      : t('Looking for a shortcut…', 'Ich suche eine Abkürzung…')
    main.innerHTML = `<section class="work">${back('stop-search')}${icon('Zap', 44)}<h2 role="status">${title}</h2></section>`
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
  if (section) {
    main.innerHTML = section.render()
    if (section instanceof Speed)
      return section.mount((state, move, duration) => show(state, { move, duration }))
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
    main.innerHTML = home(engine, Boolean(localStorage.progress))
    return
  }
  if (view === 'solver' || view === 'lessons') {
    main.innerHTML = startPage(view === 'lessons')
    show(scramble)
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
  let display = state
  const pattern = patterns.find((p) => p.id === route?.pattern)?.id
  const pllLabel = pllSetup && `${stageName(7, 'pll')} · ${pllSetup.id}`
  const notation = pllSetup?.notation ?? preferNotation
  const symbol = drill || pllSetup ? 'Shuffle' : pattern ? 'Puzzle' : 'Zap'
  const demo = practice === 'demo'
  const more = btn('more-patterns', t('Patterns', 'Muster'), 'Puzzle', 'link')
  const check = btn('check', t('Check my cube', 'Würfel prüfen'), 'ScanLine', 'link')
  const trick = turns[index]?.trick
  const learning = !route && !demo && !drill && !pllSetup
  // A lesson starts with a search. Hold the cube for that, not for the guide.
  const entry = view === 'hold' && learning && canPick(turns, index)
  const quest = entry && explaining ? engine.tricks(state).options[0] : undefined
  const hold = view === 'done' && pllSetup ? pllSetup.hold : (quest?.hold ?? trick?.hold ?? 'UF')
  const offer =
    !route && canPick(turns, index) && (view === 'hold' || (view === 'turn' && detail === 'play' && !live))
  const shown = pickerState ? pickerState.example : (trick ?? turns[index]?.guided)
  if (detail === 'example' && shown) {
    const start = pickerState ? state : timeline[index - turns[index].step + 1]
    const example = trickExample(engine, start, shown, exampleStep)
    main.innerHTML = trickGuide(shown, exampleStep, example, !pickerState && !trick)
    show(example.state, { move: example.move, piece: shown.pieces[0], orientation: shown.hold })
    if (!document.hidden && example.move) speak([example.local[exampleStep - 1]])
    return
  }
  const explainToggle = lessonToggle(
    'explain',
    explaining,
    'Lightbulb',
    t('Teacher explains', 'Lehrer erklärt'),
    t('Teacher', 'Lehrer'),
  )
  const search = pickerState?.root && explaining && !hunting.list ? hunt(pickerState.options) : undefined
  if (pickerState && search) {
    const extras = btn('hunt-list', t('All tricks', 'Alle Tricks'), 'Puzzle', 'link') + (demo ? '' : check)
    // The first piece of a step is introduced by the step itself.
    const intro = !hunting.ready && pickerState.previous?.stage !== search.stage
    main.innerHTML = `<section class="work solve teach hunt">
      ${back('hold')}<div class="lesson-options">${explainToggle}</div>
      ${phaseBar(search.stage, 0)}
      <div class="split"><div class="teach-stage"><div class="stage"><div id="model"></div></div>
        ${intro ? '' : tool('reset-view', t('Reset view', 'Ansicht zurücksetzen'), 'RotateCcw')}</div>
      <div class="instructions">${huntView(search, hunting.note ?? '', intro, extras)}</div></div></section>`
    show(state, { orientation: search.hold, onTap: intro ? undefined : huntTap })
    return
  }
  if (taught && lesson && !live?.observed && detail === 'play') {
    const frame = taught.frames[lesson.frame]
    const lessonTrick = turns[lesson.start].trick!
    const turning = frame.kind === 'turn'
    const tried = frame.kind === 'demo' && lesson.tried
    const outcome = tried ? engine.apply(frame.state, frame.move!) : frame.state
    const links =
      (tried ? btn('teach-again', t('Watch again', 'Nochmal ansehen'), 'RotateCcw', 'link') : '') +
      (taught.short && index === lesson.start && !turning
        ? btn('teach-long', t('Explain again', 'Nochmal erklären'), 'Lightbulb', 'link')
        : '') +
      (turning && !demo ? check : '')
    const { copy, nav } = lessonView(
      taught,
      lesson.frame,
      lesson,
      links,
      turning && notation ? turns[index].local : '',
    )
    const previousScroll = transcript.scrollTop
    main.innerHTML = `<section class="work solve teach" data-kind="${frame.kind}">
      ${back('lessons')}<div class="lesson-options">${explainToggle}
        ${lessonToggle('notation', notation, 'ListOrdered', t('Notation and transcript', 'Notation und Zugfolge'), 'Notation')}
        ${canLive ? lessonToggle('live', !!live, 'Camera', t('Live mode', 'Live-Modus'), 'Live') : ''}</div>
      ${phaseBar(lessonTrick.stage, frame.phase)}
      <div class="split"><div class="teach-stage"><div class="stage"><div id="model"></div></div>
        ${frame.under ? underside(outcome, lessonTrick, turning) : ''}</div>
      <div class="instructions">${copy}${nav}</div></div></section>`
    if (notation) transcript.show($('.solve .split'), turns, index, previousScroll)
    live?.show($('.solve .split'), !turning)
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
    const { selected, selectable, result, root, done } = pickerState
    const look = pickerState.orientation
    if (selected && result) display = engine.apply(state, trickLesson(selected).moves)
    main.innerHTML = `<section class="work solve picking">
      ${back(root || !pickerState.options.length ? 'hold' : 'all-tricks')}
      ${btn('guided', t('Guided solve', 'Mit Anleitung'), 'BookOpen', 'link guided')}
      ${phaseTimeline(selected?.stage ?? pickerState.goal ?? -1, done)}
      <div class="split"><div class="stage"><div id="model"></div>
      ${selectable ? tool('reset-view', t('Reset view', 'Ansicht zurücksetzen'), 'RotateCcw') : ''}</div>
      <div class="instructions">${pickerState.render(demo ? '' : check)}</div></div></section>`
    show(display, { piece: selected?.pieces[0], orientation: look, selectable })
    if (!document.hidden && selected && !result)
      speak(['hold', colorCue('top', look[0]), colorCue('front', look[1])])
    return
  }
  let words: Cue[]
  let content = '',
    forward = '',
    footer = demo ? '' : check,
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
        : t('Hold it like this', 'Halte ihn so')
    const up = colorName(hold[0]),
      front = colorName(hold[1])
    const note = beginning
      ? t(...lines.prepare)
      : demo
        ? t(...lines.demo)
        : t(
            `Look at the centers. Keep ${up.toLowerCase()} on top and ${front.toLowerCase()} facing you.`,
            `Schau auf die Mittelsteine. Halte ${up} nach oben und ${front} zu dir.`,
          )
    const compact = pllSetup && notation
    content = `<h2>${title}</h2>${compact ? '' : `<p>${note}</p>`}${holdLabel(hold)}`
    forward = next('play', t('I’m ready!', 'Bin bereit!'))
    const changeMode = route
      ? btn('learn', t('Teach me', 'Zeig’s mir'), 'BookOpen', 'link')
      : btn('fast', t('Fast solve', 'Schnell lösen'), 'Zap', 'link')
    if (compact) {
      // A cube check can resume the setup partway through the route.
      const moves = turns.slice(index).map((turn) => turn.local).join(' ')
      content += `<code class="pll-moves">${moves}</code>`
      forward = btn('pll-ready', t('I did the moves', 'Züge gemacht'), 'Check', 'primary')
      footer = `<div class="row extras">${btn('play', t('Step by step', 'Schritt für Schritt'), 'CirclePlay', 'link')}${check}</div>`
    } else if (beginning)
      footer = btn('check', t('Already mixed? Scan it', 'Schon gemischt? Scannen'), 'ScanLine', 'link')
    else if (pattern) footer = more
    else if (demo) footer = changeMode
    else if (!drill && !pllSetup) footer = `<div class="row extras">${changeMode}${more}</div>`
    if (quest) {
      // The lesson is the way in. Following the turns stays one tap away.
      forward = next('tricks', t('Let’s go!', 'Los geht’s!'))
      footer = `<div class="teach-entry">${btn('explain', t('Just show the turns', 'Nur die Züge zeigen'), 'CirclePlay', 'link')}${footer}</div>`
    }
    if (route) {
      const count = turns.length - index
      const label =
        route.optimal && !pattern && !drill && !pllSetup
          ? t('Shortest solution', 'Kürzeste Lösung')
          : (pllLabel ?? stageName(7, turns[index].goal))
      content =
        `<span class="goal">${icon(symbol)} ${label} · ${count} ${count === 1 ? t('turn', 'Zug') : t('turns', 'Züge')}</span>` +
        content
    }
    words = demo
      ? ['demo']
      : [beginning ? 'prepare' : 'hold', colorCue('top', hold[0]), colorCue('front', hold[1])]
    if (pattern) words.unshift(pattern)
  } else if (view === 'milestone') {
    const title = t('Great work!', 'Gut gemacht!')
    const note = milestone(turns[index - 1].stage)
    content = `<span class="goal">${icon('Check')}${stageName(turns[index - 1].stage)}</span>
      <h2>${title}</h2><p>${note}</p>`
    forward = next('play', stageName(turns[index].stage))
    words = [milestones[turns[index - 1].stage]]
  } else if (view === 'done' && pllSetup) {
    const { id } = pllSetup
    content = `<span class="goal">${icon('Check')}${stageName(7, 'pll')}</span>
      <h2>${t(`${id} is ready!`, `${id} ist bereit!`)}</h2>
      <p>${t('Turn the whole cube to practice in this grip.', 'Dreh den ganzen Würfel zum Üben in diese Position.')}</p>
      ${holdLabel(hold)}`
    forward = next('pll-practice', t(`Practice ${id}`, `${id} üben`))
    words = ['mixReady', colorCue('top', hold[0]), colorCue('front', hold[1])]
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
    const turn = turns[index]
    const stage = pllLabel ?? stageName(turn.stage, turn.goal)
    const title = turnWords(instruction(turn.local))
    const why = route || trick ? undefined : explain(turn, state, timeline[index + 1])
    // Count just this stage, so the child sees a reachable goal rather
    // than a hundred turns still to go.
    const stageTurns = turns.filter((t) => t.stage === turn.stage && !t.trick)
    const number = stageTurns.indexOf(turn) + 1
    const newStage = number === 1
    const goal = `<div class="goal">${route ? icon(symbol) : turn.piece ? [...turn.piece].map(dot).join('') : dot('D')} ${stage}${notation ? `<code>${turn.local}</code>` : ''}</div>`
    const beat = teaching ? turn.beat : undefined
    const after = detail === 'result',
      thinking = detail === 'why'
    if (live?.observed) {
      const half = live.phase === 'half'
      display = engine.apply(state, live.observed)
      move = half ? live.observed : (inverse(live.observed) as Move)
      content = `<span class="goal">${icon(half ? 'RotateCcw' : 'Undo2')}${half ? t('Halfway there!', 'Halb geschafft!') : t('Let’s turn it back', 'Zug rückgängig machen')}</span>
        <h2>${turnWords(instruction(localMove(move, trick)))}</h2><p class="muted">${half ? t('One more turn in the same direction.', 'Noch einmal in dieselbe Richtung.') : t('That looks like a different turn. I’ll wait until your cube matches again.', 'Das sieht nach einem anderen Zug aus. Ich warte, bis dein Würfel wieder passt.')}</p>`
      words = [half ? 'liveHalf' : 'liveUndo', localMove(move, trick)]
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
          : turnWords(trickBeat(trick, turn.step))
      content = `<div class="goal">${trickTitle(trick.id)} · ${turn.step}/${turn.total}${notation ? `<code>${turn.local}</code>` : ''}</div>
        <div class="progress"><i style="width:${(100 * turn.step) / turn.total}%"></i></div>
        ${holdLabel(hold)}
        <h2>${preview ? t('After the trick', 'Nach dem Trick') : after ? t('After this turn', 'Nach diesem Zug') : title}</h2>
        <aside class="reason"><p class="note">${note}</p></aside>
        ${detail === 'play' ? `<div class="row explain">${btn('why', t('Explain trick', 'Trick erklären'), 'Lightbulb', 'link')}${btn('goal', t('Goal', 'Ziel'), 'BookOpen', 'link')}${btn('result', t('Result', 'Ergebnis'), 'Pause', 'link')}</div>` : ''}`
      forward =
        detail === 'play'
          ? next('advance', demo ? t('Next turn', 'Weiter') : t('I did it!', 'Geschafft!'))
          : next('play', t('Back to my turn', 'Zurück zum Zug'))
      words = preview ? ['coachGoal'] : after ? ['result'] : [turn.local]
    } else if (beat && detail === 'goal') {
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
      forward = btn('play', t('Back to my turn', 'Zurück zum Zug'), 'RotateCcw', 'primary')
      footer = ''
      words = ['coachGoal', cue]
    } else {
      move = after ? undefined : turn.move
      if (after) display = timeline[index + 1]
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
        ${activeTrick(turn)}<h2>${title}</h2>
        ${beat || detail !== 'play' ? `<aside class="reason">${trick}<p class="note">${note}</p></aside>` : ''}
        <div class="row explain">${route ? '' : btn(thinking ? 'play' : 'why', thinking ? t('Got it', 'Verstanden') : t('Why?', 'Warum?'), thinking ? 'CirclePlay' : 'Lightbulb', 'link')}
        ${beat ? btn('goal', t('Goal', 'Ziel'), 'BookOpen', 'link') : ''}
        ${btn(after ? 'play' : 'result', after ? t('Replay', 'Nochmal') : beat ? t('Result', 'Ergebnis') : t('Show result', 'Ergebnis'), after ? 'RotateCcw' : 'Pause', 'link')}</div>
      `
      forward = next('advance', demo ? t('Next turn', 'Weiter') : t('I did it!', 'Geschafft!'))
      words = after ? ['result'] : thinking && why ? [why.cue] : cue ? [cue, turn.move] : [turn.move]
      if (detail === 'play' && newStage && !pattern && !drill && !pllSetup)
        words.unshift(route ? 'fast' : stages[turn.stage])
    }
  }
  const action =
    (view === 'done' || view === 'milestone') && index
      ? 'prev'
      : drill
        ? 'practice'
        : pattern
          ? 'home'
          : pllSetup
            ? 'pll-cancel'
            : route && !demo
              ? 'solver'
              : 'lessons'
  const previous =
    (view === 'turn' && detail !== 'goal') || (view === 'try' && lastMix && !index)
      ? tool('prev', t('Previous turn', 'Vorige Drehung'), 'ArrowLeft')
      : ''
  const canShowTranscript = turns.length && view !== 'try' && view !== 'own'
  const settings = `<div class="lesson-options">
    ${(trick && view === 'turn') || entry ? explainToggle : ''}
    ${route || trick || quest ? '' : lessonToggle('teaching', teaching, 'BookOpen', t('Explain turns', 'Züge erklären'), t('Coach', 'Erklären'))}
    ${canShowTranscript ? lessonToggle('notation', notation, 'ListOrdered', t('Notation and transcript', 'Notation und Zugfolge'), 'Notation') : ''}
    ${canLive ? lessonToggle('live', !!live, 'Camera', t('Live mode', 'Live-Modus'), 'Live') : ''}
  </div>`
  const previousScroll = transcript.scrollTop
  main.innerHTML = `<section class="work solve${quest ? ' entry' : ''}">${back(action)}${settings}
    ${route ? '' : phaseTimeline(turns[index]?.stage ?? 7, trick ? engine.tricks(timeline[index - turns[index].step + 1]).done : undefined)}
    <div class="split"><div class="stage"><div id="model"></div>
      ${offer && !quest ? btn('tricks', t('Pick a trick', 'Trick wählen'), 'Puzzle', 'try-tricks') : ''}</div>
      <div class="instructions">
        <div class="lesson-copy">${content}</div>
        <div class="step-buttons">${previous}${forward}</div>
        <div class="lesson-footer">${footer}</div>
      </div>
    </div></section>`
  if (notation && canShowTranscript) transcript.show($('.solve .split'), turns, index, previousScroll)
  live?.show($('.solve .split'), view !== 'turn' || detail !== 'play')
  show(display, { move, piece, orientation: hold })
  if (!document.hidden) speak(words)
}

document.addEventListener('keydown', (e) => {
  if (setup || (view === 'home' && !section) || e.defaultPrevented || e.isComposing) return
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
  if (e.key !== ' ' && e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
  const target = e.target as HTMLElement
  if (target.isContentEditable || target.closest('dialog, input:not([type=checkbox]), textarea, select')) return
  if (e.key === ' ' && target.closest('button, input, summary')) return // Keep native keyboard activation.
  if (section instanceof Speed) {
    const control = e.key === ' ' ? 'pll-play' : e.key === 'ArrowLeft' ? 'pll-prev' : 'pll-next'
    const button = main.querySelector<HTMLButtonElement>(`[data-action="${control}"]`)
    if (!button) return // The timer handles Space during execution drills.
    e.preventDefault()
    if (!e.repeat) button.click()
    return
  }

  const action =
    detail === 'goal'
      ? 'play'
      : e.key === 'ArrowLeft'
        ? 'prev'
        : view === 'turn'
          ? 'advance'
          : view === 'tricks'
            ? 'hunt-go'
            : view !== 'teach'
              ? 'play'
              : main.querySelector('[data-action="teach-try"]')
                ? 'teach-try'
                : 'teach-next'
  const button =
    main.querySelector<HTMLButtonElement>(
      `.example-controls button:${e.key === 'ArrowLeft' ? 'first' : 'last'}-child`,
    ) ??
    main.querySelector<HTMLButtonElement>(`[data-action="${action}"]`) ??
    // The grip screen before a lesson has its own way forward.
    (action === 'play' ? main.querySelector<HTMLButtonElement>('.entry .step-buttons .primary') : null)
  if (!button) return
  e.preventDefault()
  if (!e.repeat) button.click()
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
document.addEventListener('click', (e) => {
  const action = (e.target as Element).closest<HTMLElement>('[data-action]')?.dataset.action
  if (!action) return
  if (action === 'sound') {
    sound = !sound
    localStorage.sound = String(sound)
    header(sound)
    speak(narration)
    return
  }
  if (action === 'home' || action === 'solver' || action === 'lessons') return go(action)
  if (action === 'library' || action === 'speed' || action.startsWith('speed/')) return openAnchor(action)
  if (section instanceof Speed && ['pll-solved', 'pll-scan', 'pll-manual'].includes(action))
    return setupPll(section, action)
  if (section) return section.action(action)
  if (pllSetup && (action === 'pll-practice' || action === 'pll-cancel'))
    return returnToSpeed(action === 'pll-practice')
  if (action === 'stop-search') {
    if (pllSetup && !setup) return returnToSpeed()
    searching?.cancel()
    searching = undefined
    return render()
  }
  if (action === 'patterns-scan') return openSetup(action)
  if (choices) {
    if (action === 'patterns-back') choices = undefined
    else if (action === 'patterns-pattern') choices.source = 'pattern'
    else if (action === 'patterns-solved') choices.source = 'solved'
    else if (action.startsWith('pattern-')) return pickPattern(action.slice(8))
    return render()
  }
  if (action === 'scan' || action === 'manual' || action === 'check') return openSetup(action)
  if (setup) return setup.action(action)
  if (action === 'patterns') return showPatterns()
  if (action === 'resume') return start(JSON.parse(localStorage.progress))
  if (action === 'practice') return go('practice')
  if (action.startsWith('drill-')) return prepare(drills[Number(action.slice(6))])
  if (action === 'demo') return start({ start: engine.apply(solved, shortDemo), practice: 'demo', index: 0 })
  if (action === 'long-demo') return start({ start: scramble, practice: 'demo', index: 0 })
  if (!session) return
  if (action === 'pll-ready' && pllSetup && view === 'hold') {
    session.progress.index = session.turns.length
    return go('done')
  }
  if (action.startsWith('jump-')) {
    // Jump to the state *before* this turn. Never carry an observation
    // (especially a half-finished double turn) across a manual seek.
    stopLive()
    session.progress.index = Number(action.slice(5))
    return go('turn')
  }
  if (action === 'explain') {
    explaining = !explaining
    localStorage.explain = String(explaining)
    if (pickerState) return go('tricks')
    // Stay with the cube as it is: the same turn, with or without its lesson.
    if (view === 'teach' && lesson && session.progress.index === lesson.start) return go('turn')
    return render()
  }
  if (action === 'tricks') return go('tricks')
  if ((action === 'hunt-list' || action === 'hunt-go') && pickerState) {
    if (action === 'hunt-list') hunting.list = true
    else hunting.ready = true
    return render()
  }
  if (lesson && explaining && (view === 'teach' || view === 'turn') && detail === 'play' && !live?.observed) {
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
    if (action === 'hold') return go('hold')
    if (
      action === 'recommend' &&
      explaining &&
      pickerState.root &&
      !hunting.list &&
      hunt(pickerState.options)
    )
      return beginLesson(pickerState.options[0], 'shown')
    if (action === 'guided' || action === 'begin-trick' || action === 'own-trick') {
      const planned = branch(engine, session, action === 'guided' ? undefined : pickerState.selected)
      if (planned) {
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
    if (action === 'play') return go('turn')
    if (action === 'matched') {
      session.progress.index += session.turns[session.progress.index].total - 1
      return advance()
    }
    detail = 'goal'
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
  if (action === 'fast') return startFast(fromHere())
  if (action === 'learn') return start(fromHere())
  if (action === 'notation') {
    if (pllSetup) pllSetup.notation = !pllSetup.notation
    else {
      preferNotation = !preferNotation
      localStorage.notation = String(preferNotation)
    }
    render()
    return
  }
  if (action === 'teaching') {
    teaching = !teaching
    localStorage.teaching = String(teaching)
    if (detail === 'why' || detail === 'goal') detail = 'play'
    render()
    return
  }
  if (action === 'live' || action === 'live-retry') {
    if (live && action === 'live') stopLive()
    else live = new Live(engine, render, advance)
    return render()
  }
  if (action === 'live-replay') return render()
  if (action === 'live-flip') return live?.flip()
  if (action === 'advance') return advance()
  if (action === 'prev') {
    if (session.progress.index === 0) return go(lastMix && !session.preparing ? 'try' : 'hold')
    session.progress.index--
    go('turn')
  }
  if (action === 'play' || action === 'result' || action === 'goal') {
    if (view === 'hold' || view === 'milestone') return go('turn')
    detail = action
    render()
  }
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden && live) {
    stopLive()
    render()
  }
})
window.addEventListener('pagehide', () => {
  if (section instanceof Speed) section.dispose()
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
