import { type CubeOptions } from './cube'
import { back, btn, colorName, dot, type Icon, icon, next, t, tool } from './ui'

// The form of the lessons for anything else worth explaining: one picture,
// one sentence, one button. A course is a handful of short chapters.
export type Course = {
  key: string // localStorage: "<step> <a bit per chapter read>"
  names: () => string[]
  script: () => (() => Step)[][]
}

export type CubeView = {
  states: string[] // painted as shown, one more than moves
  moves?: string[]
  play?: [from: number, to: number] // animate these moves once
  rate?: number
  loop?: string // a single move, repeated with its arrow
  marks?: string[]
  look?: [pitch: number, yaw: number]
}
export type Ask = {
  pictures?: { id: string; svg: string; name?: string }[] // tap one of these; otherwise the options are words
  named?: boolean // caption the pictures once the answer is found
  options?: string[]
  answer: string
  right: string
  wrong: (pick: string) => string
}
export type Step = {
  title: string
  text: string
  cube?: CubeView
  figure?: string
  list?: string // what to do, in order; the sentence follows it
  below?: string // belongs to the sentence: move chunks, a color key
  ask?: Ask
  find?: Find
  drill?: Drill
  links?: string
  forward?: string
}

// Tap the cube to find something. Each tap is answered the way the lessons
// answer it; the right one outlines all the pieces in question.
export type Find = {
  pieces: string[]
  tap: (piece: string) => { text: string; found?: boolean }
  reveal: string
}
// Try it on a real cube, then say how it went.
export type Drill = { yes: string; no: string; labels: [no: string, yes: string] }

export const prime = (moves: string) => moves.replaceAll("'", '′')
export const color = (c: string) => `<span class="swatch">${dot(c)}${colorName(c)}</span>`
export const stage = `<div class="stage"><div id="model"></div></div>`
export const steps = (items: string[], icons?: Icon[]) =>
  `<ol class="teach-steps">${items.map((s, i) => `<li><b>${icons ? icon(icons[i], 16) : i + 1}</b><span>${s}</span></li>`).join('')}</ol>`
export const chunked = (groups: string[]) =>
  `<div class="pll-chunks">${groups.map((group) => `<code>${prime(group)}</code>`).join('')}</div>`
export const again = () => btn('tutorial-replay', t('Watch again', 'Nochmal ansehen'), 'RotateCcw', 'link')

// Remember where a learner stopped, and which chapters they have read to
// the end. Opening a later chapter from the list doesn't finish the others.
function saved(course: Course) {
  const [step, read = ''] = (localStorage.getItem(course.key) ?? '').split(' ')
  return { step: Number(step) || 0, read: course.names().map((_, i) => read[i] === '1') }
}
export function progress(course: Course) {
  const { step, read } = saved(course)
  let end = 0
  const chapter = course.script().findIndex((steps) => (end += steps.length) > step)
  return {
    started: localStorage.getItem(course.key) !== null,
    done: read.every(Boolean),
    chapter: Math.max(0, chapter),
    finished: read,
  }
}

export class Tutorial {
  private step = 0
  private read: boolean[]
  private pick = ''
  private missed: string[] = []
  private note = ''
  private found = false
  private watched = false
  private drilled = ''
  private timer?: number

  constructor(
    readonly course: Course,
    private redraw: () => void,
    chapter?: number,
  ) {
    const { step, read } = saved(course)
    const starts = this.starts
    this.read = read
    // A finished tutorial starts over. An unfinished one continues.
    this.go(chapter !== undefined ? (starts[chapter] ?? 0) : step < starts.at(-1)! - 1 ? step : 0)
  }

  private get starts() {
    let n = 0
    return [0, ...this.course.script().map((chapter) => (n += chapter.length))]
  }

  private get chapter() {
    return this.starts.filter((start) => start <= this.step).length - 1
  }

  private get current() {
    return this.course.script().flat()[this.step]()
  }

  snapshot() {
    return Object.assign(Object.create(Tutorial.prototype) as Tutorial, this, {
      timer: undefined,
      read: [...this.read],
    })
  }

  dispose() {
    clearTimeout(this.timer)
  }

  private go(step: number, skipped = false) {
    const starts = this.starts
    if (skipped) this.read[this.chapter] = true
    this.step = Math.max(0, Math.min(step, starts.at(-1)! - 1))
    if (this.step === starts[this.chapter + 1] - 1) this.read[this.chapter] = true
    this.pick = this.note = this.drilled = ''
    this.missed = []
    this.found = this.watched = false
    localStorage.setItem(this.course.key, `${this.step} ${this.read.map(Number).join('')}`)
  }

  action(action: string) {
    const { ask, find } = this.current
    if (action === 'tutorial-next') this.go(this.step + 1)
    else if (action === 'tutorial-prev') this.go(this.step - 1)
    else if (action === 'tutorial-skip') this.go(this.starts[this.chapter + 1], true)
    else if (action === 'tutorial-replay') this.watched = false
    else if (action === 'tutorial-reveal' && find) {
      this.found = true
      this.note = find.reveal
    } else if (action.startsWith('tutorial-drill-')) this.drilled = action.slice('tutorial-drill-'.length)
    else if (action.startsWith('tutorial-pick-') && ask && this.pick !== ask.answer) {
      this.pick = action.slice('tutorial-pick-'.length)
      if (this.pick !== ask.answer) this.missed = [...this.missed, this.pick]
    }
  }

  private tap(find: Find, piece: string) {
    if (this.found) return
    const { text, found = false } = find.tap(piece)
    this.note = text
    this.found = found
    this.redraw()
  }

  mount(show: (state: string, options?: CubeOptions) => void) {
    const { cube, find } = this.current
    if (!cube) return
    const { states, moves = [], play, rate = 700 } = cube
    const marked = find ? (this.found ? find.pieces : []) : (cube.marks ?? [])
    const marks = marked.map((piece) => ({ piece }))
    const { look } = cube
    if (cube.loop) {
      const { loop } = cube
      if (/^[URFDLB]/.test(loop)) return show(states[0], { marks, look, move: loop })
      // The repeating arrow sits on an outer layer. Replay anything else without it.
      const again = () => {
        show(states[0], { marks, look, move: loop, duration: 1250 })
        this.timer = window.setTimeout(again, 3000)
      }
      return again()
    }
    if (find) return show(states[0], { marks, look, onTap: (piece) => this.tap(find, piece) })
    if (!play || this.watched) return show(states[play ? play[1] : 0], { marks, look })
    // Highlight the chunk being played. Leave a moment to read first.
    const ends: number[] = []
    for (const code of document.querySelectorAll('.pll-chunks code'))
      ends.push((ends.at(-1) ?? 0) + code.textContent!.split(' ').length)
    let i = play[0]
    const turn = () => {
      if (i === play[1]) {
        this.watched = true
        return this.redraw()
      }
      show(states[i], { marks, look, move: moves[i], duration: rate * 0.85 })
      document
        .querySelectorAll('.pll-chunks code')
        .forEach((code, n) => code.classList.toggle('now', i < ends[n] && i >= (ends[n - 1] ?? 0)))
      i++
      this.timer = window.setTimeout(turn, rate)
    }
    show(states[i], { marks, look })
    this.timer = window.setTimeout(turn, 900)
  }

  private question(ask: Ask) {
    const solved = this.pick === ask.answer
    if (ask.pictures)
      return `<div class="pll-pair">${ask.pictures
        .map(({ id, svg, name = id }, i) => {
          const state =
            id === ask.answer ? (solved ? 'correct' : '') : this.missed.includes(id) && !solved ? 'wrong' : ''
          const label = ask.named && solved ? `<b>${name}</b>` : ''
          return `<button class="${state}" data-action="tutorial-pick-${id}" aria-label="${label ? name : i + 1}" aria-pressed="${this.pick === id}">${svg}${label}</button>`
        })
        .join('')}</div>`
    return `<div class="teach-choices" data-count="${ask.options!.length}">${ask
      .options!.map((option) => {
        const state = option === this.pick ? (solved ? ' correct' : ' wrong') : ''
        return `<button class="btn${state}" data-action="tutorial-pick-${option}" ${solved || this.missed.includes(option) ? 'disabled' : ''}><code>${option}</code></button>`
      })
      .join('')}</div>`
  }

  render() {
    const s = this.current
    const names = this.course.names()
    const starts = this.starts
    const chapter = this.chapter
    const length = starts[chapter + 1] - starts[chapter]
    const last = this.step === starts.at(-1)! - 1
    const { ask } = s
    const answered = !!ask && this.pick === ask.answer
    const failed = !!ask && !!this.pick && !answered
    const playing = !!s.cube?.play && !this.watched
    const say = (words: string, tone = '') =>
      words && `<p class="teach-note ${tone}" aria-live="polite">${words}</p>`
    // An answer takes the place of the prompt, so the pictures stay put.
    let text = failed ? say(ask!.wrong(this.pick), 'warn') : answered ? say(ask!.right, 'good') : say(s.text)
    let extra = ''
    let links = playing ? '' : (s.links ?? '')
    let waiting = !!ask && !answered
    if (s.find) {
      if (this.note) text = say(this.note, this.found ? 'good' : 'warn')
      links = this.found ? '' : btn('tutorial-reveal', t('Show me', 'Zeig sie mir'), 'Lightbulb', 'link')
      waiting = !this.found
    }
    if (s.drill) {
      const [no, yes] = s.drill.labels
      waiting = !this.drilled
      links = this.drilled
        ? ''
        : btn('tutorial-drill-skip', t('No cube at hand', 'Kein Würfel zur Hand'), undefined, 'link')
      if (this.drilled === 'yes') text = say(s.drill.yes, 'good')
      else {
        extra = `<div class="teach-choices" data-count="2">${btn('tutorial-drill-no', no)}${btn('tutorial-drill-yes', yes, 'Check')}</div>`
        if (this.drilled === 'no') {
          text = say(s.drill.no, 'warn')
          links = btn('solver', t('Solve my cube', 'Würfel lösen'), 'Zap', 'link')
        }
      }
    }
    // Without a cube, the pictures to choose from are the picture.
    const pictures = ask && this.question(ask)
    const visual = s.cube ? stage : ask?.pictures ? pictures : (s.figure ?? '')
    const forward =
      s.forward ?? next('tutorial-next', last ? t('Done', 'Fertig') : t('Next', 'Weiter'), waiting)
    // A cube with a question below it gives up some of its room.
    const tight = !!s.cube && (!!ask?.pictures || !!s.drill)
    return `<section class="work solve teach pll-course${tight ? ' tight' : ''}">
      ${back('tutorial-exit')}
      <div class="teach-phases" aria-label="${t('Chapters', 'Kapitel')}">
        <span class="now">${chapter + 1}/${names.length} · ${names[chapter]}</span>
        <ol>${names.map((name, i) => `<li class="${i === chapter ? 'now' : i < chapter ? 'done' : ''}" title="${name}">${i === chapter ? `<i style="width:${(100 * (this.step - starts[chapter] + 1)) / length}%"></i>` : ''}</li>`).join('')}</ol>
      </div>
      <div class="split">
        <div class="teach-stage">${visual}</div>
        <div class="instructions">
          <div class="teach-copy">
            <h2>${s.title}</h2>
            ${s.list ?? ''}${text}${s.below ?? ''}${pictures !== visual ? (pictures ?? '') : ''}${extra}
          </div>
          <div class="teach-links">${links}</div>
          <div class="step-buttons teach-nav">${tool(this.step ? 'tutorial-prev' : 'tutorial-exit', t('Back', 'Zurück'), 'ArrowLeft')}${forward}</div>
        </div>
      </div>
    </section>`
  }
}
