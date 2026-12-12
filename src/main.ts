import '@fontsource-variable/nunito'
import '@fontsource/caveat/latin-700.css'
import './style.css'
import { Cube } from './cube'
import { usePalette } from './palette'
import { createEngine, side, solved } from './engine'
import { $, back, btn, colorName, dot, grid, header, home, icon, language, next, t, tool } from './ui'
import { explain, instruction, plan, stageName, milestone, type Progress } from './lessons'
import { patterns, picker } from './patterns'
import { Setup } from './setup'
import { search } from './search'
import { Transcript } from './transcript'

const engine = await createEngine()
const scramble = engine.apply(solved, "R B' L U2 D F2 R U' L2 B D2")
const main = $('main')
const holder = document.createElement('div')
holder.className = 'scene'
let model: Cube | undefined
let sound = localStorage.sound === 'true'
let teaching = localStorage.teaching === 'true'
let notation = localStorage.notation === 'true'
const transcript = new Transcript()
let narration = ''
let setup: Setup | undefined
let choices: { source: 'solved' | 'pattern' | 'scanned'; cube: Progress } | undefined
let searching: { cancel: () => void; failed?: boolean } | undefined
let session: ReturnType<typeof plan> | undefined
let view: 'home' | 'hold' | 'turn' | 'milestone' | 'done' = 'home'
let detail: 'play' | 'result' | 'why' = 'play'

// Ask for the voice list early. Some browsers populate it asynchronously.
window.speechSynthesis?.getVoices()
let pendingVoice: AbortController | undefined

function speak(text: string) {
  narration = text
  if (!window.speechSynthesis) return
  pendingVoice?.abort()
  speechSynthesis.cancel()
  $('#voice-status').textContent = ''
  if (!sound || !text) return

  const locale = t('en-US', 'de-DE')
  const request = (pendingVoice = new AbortController())
  function tryVoice() {
    if (request.signal.aborted) return
    const voices = speechSynthesis.getVoices()
    const tag = (v: SpeechSynthesisVoice) => v.lang.replace('_', '-').toLowerCase()
    const voice =
      voices.find((v) => tag(v) === locale.toLowerCase()) ??
      voices.find((v) => tag(v).split('-')[0] === locale.slice(0, 2))
    // Setting lang alone can still cause Safari to use the default English voice.
    if (!voice) return
    request.abort()
    const speech = new SpeechSynthesisUtterance(text)
    speech.voice = voice
    speech.lang = voice.lang.replace('_', '-')
    speech.rate = 0.85
    speechSynthesis.speak(speech)
  }
  tryVoice()
  if (request.signal.aborted) return
  speechSynthesis.addEventListener('voiceschanged', tryVoice, { signal: request.signal })
  const timer = window.setTimeout(() => {
    tryVoice()
    if (request.signal.aborted) return
    request.abort()
    $('#voice-status').textContent = t('No English voice available.', 'Keine deutsche Stimme verfügbar.')
  }, 2000)
  request.signal.addEventListener('abort', () => clearTimeout(timer))
}
function show(state: string, move?: string, piece?: string) {
  $('#model').append(holder)
  try {
    model ??= new Cube(holder)
    model.show(state, { interactive: true, move, piece })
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
  session = plan(engine, progress)
  go('hold')
}
function undoPattern(progress: Progress, moves: string) {
  const inverse = moves
    .split(' ')
    .reverse()
    .map((m) => (m.endsWith('2') ? m : m.length === 1 ? m + "'" : m[0]))
    .join(' ')
  start({ ...progress, route: { target: solved, moves: inverse } })
}
function startFast(progress: Progress, target = solved, pattern?: string) {
  // In particular, Superflip has a known 20-turn recipe but can take a long
  // time to rediscover within the worker's budget.
  if (target === solved) {
    const preset = patterns.find((p) => engine.apply(solved, p.moves) === progress.start)
    if (preset) return undoPattern(progress, preset.moves)
  }
  searching = {
    cancel: search(progress.start, target, (moves) => {
      if (moves === null) {
        searching!.failed = true
        render()
        return
      }
      searching = undefined
      start({ ...progress, route: { moves, target, pattern } })
    }),
  }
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
  if (source === 'pattern') return undoPattern({ ...cube, start: target }, moves)
  start({ ...cube, route: { moves, target, pattern: id } })
}
function openSetup(mode: string) {
  choices = undefined
  closeSetup()
  // Stop the render loop while the camera is in use.
  model?.show(solved)
  setup = new Setup(
    engine,
    {
      speak,
      cancel: () => {
        closeSetup()
        if (mode === 'patterns-scan') return showPatterns()
        render()
      },
      begin: (state, palette, action) => {
        const progress = { start: state, practice: false, index: 0, palette }
        if (action === 'patterns') return showPatterns(progress)
        const route = mode === 'check' ? session?.progress.route : undefined
        if (action === 'fast' || route) startFast(progress, route?.target, route?.pattern)
        else start(progress)
      },
      jump: (index) => {
        closeSetup()
        session!.progress.index = index
        go('hold')
      },
    },
    mode,
    mode === 'check' && session
      ? {
          timeline: session.timeline,
          current: session.progress.index,
          palette: session.progress.palette,
        }
      : undefined,
  )
  setup.render()
}
function go(to: typeof view) {
  searching?.cancel()
  searching = undefined
  choices = undefined
  closeSetup()
  detail = 'play'
  view = to
  if (session && view !== 'home') {
    if (session.progress.index >= session.turns.length) view = 'done'
    if (!session.progress.practice) {
      if (view === 'done') localStorage.removeItem('progress')
      else localStorage.progress = JSON.stringify(session.progress)
    }
  }
  render()
}
function phaseTimeline(current: number) {
  const phases = Array.from({ length: 7 }, (_, i) => {
    const name = stageName(i)
    const complete = i < current
    const label = complete ? `${name} – ${t('done', 'geschafft')}` : name
    return `<li class="${complete ? 'complete' : ''}" ${i === current ? 'aria-current="step"' : ''} aria-label="${label}" title="${label}">
      <b>${complete ? icon('Check', 16) : i + 1}</b><span>${name}</span></li>`
  })
  return `<ol class="phase-list" aria-label="${t('Solving stages', 'Lösungsschritte')}">${phases.join('')}</ol>`
}
function render() {
  speak('')
  header(sound)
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
    speak($('.patterns p').textContent!)
    return
  }
  if (setup) return setup.render()
  usePalette(view === 'home' ? undefined : session?.progress.palette)
  if (view === 'home') {
    main.innerHTML = home(Boolean(localStorage.progress))
    show(scramble)
    narration = t(
      'Let’s solve your cube! Scan your cube or enter the colors.',
      'Löse deinen Würfel! Scanne deinen Würfel oder wähle die Farben.',
    )
    return
  }
  const {
    timeline,
    turns,
    progress: { index, practice, route },
  } = session!
  const state = timeline[index]
  const pattern = route?.pattern
  const symbol = pattern ? 'Puzzle' : 'Zap'
  const more = btn('more-patterns', t('Patterns', 'Muster'), 'Puzzle', 'link')
  const check = btn('check', t('Check my cube', 'Würfel prüfen'), 'ScanLine', 'link')
  let content = '',
    forward = '',
    footer = practice ? '' : check,
    words = '',
    move,
    piece
  if (view === 'hold') {
    const title = practice ? t('Let’s practice!', 'Lass uns üben!') : t('Hold it like this', 'Halte ihn so')
    const up = colorName('U'),
      front = colorName('F')
    const note = practice
      ? t(
          'Watch the cube on screen. We’ll solve it together, one turn at a time.',
          'Schau auf den Würfel am Bildschirm. Wir lösen ihn gemeinsam, Zug für Zug.',
        )
      : t(
          `Look at the centers. Keep ${up.toLowerCase()} on top and ${front.toLowerCase()} facing you.`,
          `Schau auf die Mitten. Halte ${up} nach oben und ${front} zu dir.`,
        )
    content = `<h2>${title}</h2><p>${note}</p><div class="orientation"><div>${dot('U')}${t(`${up} on top`, `${up} oben`)}</div><div>${dot('F')}${t(`${front} in front`, `${front} vorne`)}</div></div>`
    forward = next('play', t('I’m ready!', 'Bin bereit!'))
    const changeMode = route
      ? btn('learn', t('Teach me', 'Zeig’s mir'), 'BookOpen', 'link')
      : btn('fast', t('Fast solve', 'Schnell lösen'), 'Zap', 'link')
    footer = pattern ? more : practice ? changeMode : `<div class="row extras">${changeMode}${more}</div>`
    if (route) {
      const count = turns.length - index
      content =
        `<span class="goal">${icon(symbol)} ${stageName(7, pattern)} · ${count} ${count === 1 ? t('turn', 'Zug') : t('turns', 'Züge')}</span>` +
        content
    }
    words = `${pattern ? stageName(7, pattern) + '. ' : ''}${title}. ${note}`
  } else if (view === 'milestone') {
    const title = t('Great work!', 'Gut gemacht!')
    const note = milestone(turns[index - 1].stage)
    content = `<span class="goal">${icon('Check')}${stageName(turns[index - 1].stage)}</span>
      <h2>${title}</h2><p>${note}</p>`
    forward = next('play', stageName(turns[index].stage))
    words = `${title} ${note}`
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
    } else if (practice)
      footer = btn('long-demo', t('Try a bigger challenge', 'Mehr üben'), 'Shuffle', 'link')
    words = `${title} ${note}`
  } else {
    const turn = turns[index]
    const stage = stageName(turn.stage, turn.goal)
    const title = instruction(turn.move)
    const why = route ? '' : explain(turn, state, timeline[index + 1])
    // Count just this stage, so the child sees a reachable goal rather
    // than a hundred turns still to go.
    const stageTurns = turns.filter((t) => t.stage === turn.stage)
    const number = stageTurns.indexOf(turn) + 1
    const newStage = number === 1
    const goal = `<div class="goal">${route ? icon(symbol) : turn.piece ? [...turn.piece].map(dot).join('') : dot('D')} ${stage}${notation ? `<code>${turn.move}</code>` : ''}</div>`
    const after = detail === 'result',
      thinking = detail === 'why'
    move = after ? undefined : turn.move
    piece = thinking ? turn.piece : undefined
    const note = after
      ? t('It should look like this after the turn.', 'So soll es nach der Drehung aussehen.')
      : why
    content = `${goal}
      <div class="progress"><i style="width:${(100 * number) / stageTurns.length}%"></i></div>
      <small>${t('Turn', 'Drehung')} ${number} ${t('of', 'von')} ${stageTurns.length}</small>
      <h2>${title}</h2>
      ${(!route && teaching) || detail !== 'play' ? `<aside class="reason"><p class="note">${note}</p></aside>` : ''}
      <div class="row explain">${route ? '' : btn(thinking ? 'play' : 'why', thinking ? t('Got it', 'Verstanden') : teaching ? t('Explain', 'Erklären') : t('Why?', 'Warum?'), thinking ? 'CirclePlay' : 'Lightbulb', 'link')}
      ${btn(after ? 'play' : 'result', after ? t('Replay', 'Nochmal') : t('Show result', 'Ergebnis'), after ? 'RotateCcw' : 'Pause', 'link')}</div>
    `
    forward = next('advance', practice ? t('Next turn', 'Weiter') : t('I did it!', 'Geschafft!'))
    words = detail === 'play' ? `${newStage ? stage + '. ' : ''}${title}` : note
  }
  const action = (view === 'done' || view === 'milestone') && index ? 'prev' : 'home'
  const previous = view === 'turn' ? tool('prev', t('Previous turn', 'Vorige Drehung'), 'ArrowLeft') : ''
  const settings = `<div class="lesson-options">
    ${
      route
        ? ''
        : `<button data-action="teaching" aria-pressed="${teaching}" aria-label="${t('Explain every turn', 'Jeden Zug erklären')}">
      ${icon('BookOpen', 19)}<span>${t('Explain every turn', 'Jeden Zug erklären')}</span><b>${t('Explain', 'Erklären')}</b><i></i></button>`
    }
    ${
      turns.length
        ? `<button data-action="notation" aria-pressed="${notation}" aria-label="${t('Notation and transcript', 'Notation und Zugfolge')}">
      ${icon('ListOrdered', 19)}<span>${t('Notation and transcript', 'Notation und Zugfolge')}</span><b>Notation</b><i></i></button>`
        : ''
    }
  </div>`
  const previousScroll = transcript.scrollTop
  main.innerHTML = `<section class="work solve">${back(action)}${settings}
    ${route ? '' : phaseTimeline(turns[index]?.stage ?? 7)}
    <div class="split"><div class="stage"><div id="model"></div></div>
      <div class="instructions">
        <div class="lesson-copy">${content}</div>
        <div class="step-buttons">${previous}${forward}</div>
        <div class="lesson-footer">${footer}</div>
      </div>
    </div></section>`
  if (notation && turns.length) transcript.show($('.solve .split'), turns, index, previousScroll)
  show(detail === 'result' ? timeline[index + 1] : state, move, piece)
  speak(words)
}

document.addEventListener('keydown', (e) => {
  if (setup || view === 'home' || e.defaultPrevented || e.isComposing) return
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
  if (e.key !== ' ' && e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
  const target = e.target as HTMLElement
  if (target.isContentEditable || target.closest('input:not([type=checkbox]), textarea, select')) return
  if (e.key === ' ' && target.closest('button, input')) return // Keep native keyboard activation.

  const action = e.key === 'ArrowLeft' ? 'prev' : view === 'turn' ? 'advance' : 'play'
  const button = main.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)
  if (!button) return
  e.preventDefault()
  if (!e.repeat) button.click()
})
document.addEventListener('change', (e) => {
  const target = e.target as HTMLSelectElement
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
  if (action === 'home') return go('home')
  if (action === 'stop-search') {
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
  if (action === 'demo') return start({ start: engine.apply(solved, "R' D R U F"), practice: true, index: 0 })
  if (action === 'long-demo') return start({ start: scramble, practice: true, index: 0 })
  if (!session) return
  if (action === 'more-patterns') return showPatterns(fromHere())
  if (action === 'fast') return startFast(fromHere())
  if (action === 'learn') return start(fromHere())
  if (action === 'notation') {
    notation = !notation
    localStorage.notation = String(notation)
    render()
    return
  }
  if (action === 'teaching') {
    teaching = !teaching
    localStorage.teaching = String(teaching)
    if (detail === 'why') detail = 'play'
    render()
    return
  }
  if (action === 'advance') {
    const { turns, progress } = session
    const now = ++progress.index
    go(turns[now] && turns[now].stage !== turns[now - 1].stage ? 'milestone' : 'turn')
  }
  if (action === 'prev') {
    if (session.progress.index === 0) return go('hold')
    session.progress.index--
    go('turn')
  }
  if (action === 'play' || action === 'why' || action === 'result') {
    if (view === 'hold' || view === 'milestone') return go('turn')
    detail = action
    render()
  }
})
window.addEventListener('pagehide', () => {
  closeSetup()
  speak('')
})
window.addEventListener('pageshow', (e) => {
  if (e.persisted) render()
})
render()
