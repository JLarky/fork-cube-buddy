import './speed.css'
import { type Course, progress, Tutorial } from './course'
import type { CubeOptions } from './cube'
import { type Case, sequence } from './moves'
import { preview } from './patterns'
import { target, yellowUp } from './pll'
import { built } from './pll-tutorial'
import { type CaseSet, type Drill, f2l, oll, pll, sets } from './sets'
import { crossCourse } from './speed-courses'
import { Training } from './training'
import { $, back, btn, icon, type Icon, t, tool } from './ui'

const modes = ['recognize', 'recall', 'execute', 'stats'] as const
const ids = (list: Case[]) => list.map((p) => p.id).join(' ')
function load(set: CaseSet, key: 'Selection' | 'Learned', fallback = '') {
  const saved = (localStorage.getItem(set.id + key) ?? fallback).split(' ')
  return set.cases.filter((p) => saved.includes(p.id))
}
const learned = (set: CaseSet) => load(set, 'Learned')
const firstOf = (set: CaseSet) => set.first.map((id) => set.cases.find((p) => p.id === id)!)
// PLL keeps the addresses it had when it was the only sheet.
const address = (set: CaseSet, place: string) => (set === pll ? `speed/${place}` : `speed/${set.id}/${place}`)

// Don't contact YouTube until the learner asks for the demonstration.
function showVideo(set: CaseSet, c: Case) {
  const video = c.video ?? set.video
  const title = `CubeHead · ${set.label(c)}`
  const dialog = document.createElement('dialog')
  dialog.className = 'pll-video'
  dialog.setAttribute('aria-label', title)
  dialog.innerHTML = `<form method="dialog"><strong>${title}</strong>
      <button class="btn link" autofocus>${t('Close', 'Schließen')}</button></form>
    ${
      navigator.onLine
        ? `<iframe title="${title}" src="https://www.youtube-nocookie.com/embed/${video}?start=${c.videoStart}&amp;playsinline=1&amp;autoplay=1&amp;rel=0"
            referrerpolicy="strict-origin-when-cross-origin" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>`
        : `<p>${t('You need an internet connection for the video. The 3D demo works offline.', 'Für das Video brauchst du Internet. Die 3D-Animation funktioniert auch offline.')}</p>`
    }
    <a class="btn link" target="_blank" rel="noopener noreferrer" href="https://www.youtube.com/watch?v=${video}&amp;t=${c.videoStart}s">${t('Open on YouTube', 'Auf YouTube öffnen')} ↗</a>`
  dialog.onclose = () => dialog.remove() // Stop playback, including on Escape.
  $('.pll-detail').append(dialog)
  dialog.showModal()
}

const drillButtons: Record<Drill, [() => string, Icon]> = {
  recognize: [() => t('Recognize', 'Erkennen'), 'ScanLine'],
  recall: [() => t('Recall', 'Abrufen'), 'Lightbulb'],
  execute: [() => t('Time it', 'Stoppen'), 'Timer'],
}
function trainButtons(set: CaseSet, n: number, single = false) {
  return `<div class="pll-modes">${set.drills
    .filter((drill) => !single || drill !== 'recognize')
    .map((drill, i) => {
      const [label, symbol] = drillButtons[drill]
      return btn(
        `pll-${drill}`,
        label(),
        symbol,
        i ? 'secondary' : 'primary',
        n < (drill === 'recognize' ? 2 : 1),
      )
    })
    .join('')}</div>`
}

// The way in to a sheet or a step: chapters to tap until all are read,
// then a quiet link to read them again.
function courseCard(course: Course, at: string, heading: string, about: string) {
  const { started, done, chapter, finished } = progress(course)
  const names = course.names()
  if (done) return btn(at, t('Repeat the tutorial', 'Tutorial wiederholen'), 'BookOpen', 'link')
  return `<div class="pll-start">
    <h3>${icon('BookOpen', 24)}${started ? t('Your tutorial', 'Dein Tutorial') : heading}</h3>
    <p>${about}</p>
    <ol>${names.map((name, i) => `<li><button data-action="${at}/${i + 1}" class="${finished[i] ? 'done' : ''}"><b>${finished[i] ? icon('Check', 15) : i + 1}</b>${name}</button></li>`).join('')}</ol>
    ${btn(at, (started ? `${t('Continue', 'Weiter')}: ${names[chapter]}` : t('Start the tutorial', 'Tutorial starten')) + icon('ArrowRight'), undefined, 'primary')}
  </div>`
}

export class Speed {
  private set?: CaseSet
  private current?: Case
  private tutorial?: Tutorial
  private settingUp = false
  private training?: Training
  private step = 0
  private playing = false
  private rate = 1
  private timeout?: number

  // speed, speed/cross, speed/<sheet>, speed/<sheet>/<case> and
  // speed/<sheet>/tutorial/<chapter>. Without a sheet it is PLL.
  constructor(
    private redraw: () => void,
    path: string[] = [],
  ) {
    let [place, id, chapter] = path
    const from = (n?: string) => (n ? Number(n) - 1 : undefined)
    if (place === 'cross') this.tutorial = new Tutorial(crossCourse, redraw, from(id))
    else if (place) {
      this.set = sets.find((s) => s.id === place)
      if (!this.set) [this.set, id, chapter] = [pll, place, id]
      if (id === 'tutorial') this.tutorial = new Tutorial(this.set.course, redraw, from(chapter))
      this.current = this.set.cases.find((p) => p.id === id)
    }
  }

  get page() {
    if (this.settingUp) return 'speed/setup'
    if (this.training) return 'speed/training'
    if (!this.set) return this.tutorial ? 'speed/cross' : 'speed'
    if (this.tutorial) return address(this.set, 'tutorial')
    return this.current ? address(this.set, this.current.id) : `speed/${this.set.id}`
  }

  snapshot(): Speed {
    const copy = new Speed(this.redraw)
    copy.set = this.set
    copy.current = this.current
    copy.step = this.step
    copy.rate = this.rate
    copy.settingUp = this.settingUp
    copy.tutorial = this.tutorial?.snapshot()
    copy.training = this.training?.snapshot(() => copy.endTraining())
    return copy
  }

  dispose() {
    clearTimeout(this.timeout)
    this.tutorial?.dispose()
    this.training?.dispose()
  }

  get setupCase() {
    return this.training?.setupCase ?? this.current
  }

  // Where “Set up my cube” has to end, and what to call it on the way.
  get setupGoal() {
    const c = this.setupCase
    if (!c || !this.set) return
    const { title } = this.set
    return {
      id: this.set.name(c),
      title: t(`${title} setup`, `${title} vorbereiten`),
      ...target(this.set.start(c)),
    }
  }

  finishSetup() {
    this.settingUp = false
    this.step = 0
    this.training?.finishSetup()
  }

  private endTraining() {
    this.dispose()
    this.training = undefined
    this.redraw()
  }

  private pool(set: CaseSet) {
    return load(set, 'Selection', set.first.slice(0, 2).join(' '))
  }

  private train(mode: Drill | 'stats', pool: Case[]) {
    this.training = new Training(this.set!, mode, pool, () => this.endTraining(), this.redraw)
  }

  action(action: string) {
    if (action === 'pll-setup' || action === 'pll-cancel-setup') {
      this.playing = false
      this.settingUp = action === 'pll-setup'
      return this.redraw()
    }
    if (this.training) return this.training.action(action)
    if (this.tutorial) {
      if (action === 'tutorial-exit') {
        // Don't let a running demo reach for a cube that is no longer there.
        this.tutorial.dispose()
        this.tutorial = undefined
      } else if (action === 'tutorial-practice' && this.set) this.train('recognize', firstOf(this.set))
      else this.tutorial.action(action)
      return this.redraw()
    }
    const set = this.set
    if (!set) return
    const mode = modes.find((m) => `pll-${m}` === action)
    if (mode) {
      this.playing = false
      this.train(mode, mode === 'stats' ? set.cases : this.current ? [this.current] : this.pool(set))
    } else if (action === 'pll-back') {
      const id = this.current?.id
      this.current = undefined
      this.playing = false
      this.redraw()
      document.querySelector<HTMLElement>(`[data-action="case-${id}"]`)?.focus()
      return
    } else if (action.startsWith('case-')) {
      this.current = set.cases.find((p) => p.id === action.slice(5))
      this.step = 0
    } else if (this.current) {
      const n = sequence(this.current).length
      if (action === 'pll-video') {
        if (this.playing) {
          this.playing = false
          this.redraw()
        }
        $('[data-action="pll-video"]').focus({ preventScroll: true })
        return showVideo(set, this.current)
      }
      if (action === 'pll-learned') {
        const known = learned(set)
        localStorage.setItem(
          set.id + 'Learned',
          ids(set.cases.filter((p) => known.includes(p) !== (this.current === p))),
        )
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
      const pool = this.pool(set)
      const known = learned(set)
      const selected = set.cases.filter((p) => {
        if (action === 'pick-all') return true
        if (action === 'pick-none') return false
        if (action === 'pick-two') return set.first.includes(p.id)
        if (action === 'pick-learned') return known.includes(p)
        return pool.includes(p) !== (action === `pick-${p.id}`)
      })
      localStorage.setItem(set.id + 'Selection', ids(selected))
      this.redraw()
      document.querySelector<HTMLElement>(`[data-action="${action}"]`)?.focus({ preventScroll: true })
      return
    }
    this.redraw()
  }

  // Keep the cube and playback controls mounted for the whole sequence.
  // The solve engine's playhead, progress, and camera are never involved.
  mount(show: (state: string, options?: CubeOptions) => void) {
    if (this.settingUp) return
    if (this.training) return this.training.mount()
    if (this.tutorial) return this.tutorial.mount(show)
    if (!this.current || !this.set) return
    const moves = sequence(this.current)
    const states = this.set.frames(this.current)
    const look = this.set.look?.(this.current)
    const duration = 650 / this.rate
    const play = () => {
      if (this.step === moves.length) {
        this.playing = false
        this.redraw()
        return
      }
      const move = moves[this.step]
      show(yellowUp(states[this.step]), { look, move, duration: duration * 0.85 })
      this.step++
      $('.pll-position').textContent = `${this.step} / ${moves.length}`
      document
        .querySelectorAll('.pll-notation button')
        .forEach((el, i) => el.setAttribute('aria-current', this.step === i + 1 ? 'step' : 'false'))
      this.timeout = window.setTimeout(play, duration)
    }
    if (this.playing) play()
    else show(yellowUp(states[this.step]), { look })
  }

  private credit(set: CaseSet) {
    const [href, label] = set.credit
    return `<div class="pll-credit">${t('Based on', 'Nach')} <a href="${href}" target="_blank" rel="noopener noreferrer">${label} ↗</a></div>`
  }

  private detail(set: CaseSet, p: Case) {
    const known = learned(set).includes(p)
    const timestamp = `${Math.floor(p.videoStart / 60)}:${String(p.videoStart % 60).padStart(2, '0')}`
    const last = sequence(p).length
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
    return `<section class="work pll-detail" data-set="${set.id}">
      ${back('pll-back')}
      <button class="btn link pll-corner" data-action="pll-learned" aria-pressed="${known}">${icon(known ? 'Check' : 'Plus', 18)}${known ? t('Learned', 'Gelernt') : t('Mark learned', 'Als gelernt markieren')}</button>
      <div class="pll-study">
        <div class="pll-view">
          <h2>${set.label(p)}</h2>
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
          ${btn('pll-setup', t('Set up my cube', 'Würfel vorbereiten'), 'Box', 'primary')}
          <div class="pll-spot">${set.picture(p)}<div><h3>${t('How to spot it', 'So erkennst du ihn')}</h3><p>${t(...p.spot)}</p></div></div>
          <div class="reason"><h3>${set === f2l ? t('How it works', 'So funktioniert er') : t('Finger tricks', 'Fingertricks')}</h3><p>${t(...p.tip)}</p>
            <button class="btn link" data-action="pll-video" aria-haspopup="dialog">${icon('CirclePlay')}${t('CubeHead on YouTube', 'CubeHead auf YouTube')} · ${timestamp}</button>
          </div>
          ${p.auf ? `<p><b>AUF:</b> ${t(`Finish this example with ${p.auf} to line up the top layer.`, `Richte hier die obere Ebene zum Schluss mit ${p.auf} aus.`)}</p>` : ''}
          <details><summary>${t('Reading the moves', 'Züge lesen')}</summary><p>${set.words().reading}</p></details>
          ${trainButtons(set, 1, true)}${this.credit(set)}
        </div>
      </div>
    </section>`
  }

  private setupPage(set: CaseSet, p: Case) {
    const name = set.name(p)
    return `<section class="work pll-setup">
      ${back('pll-cancel-setup')}
      <h2>${t(`Set up ${name}`, `${name} aufbauen`)}</h2>
      ${set.picture(p)}
      <p>${t('I’ll show you how to get to this position. What does your cube look like now?', 'Ich zeige dir den Weg zu dieser Stellung. Wie sieht dein Würfel jetzt aus?')}</p>
      ${btn('pll-solved', t('My cube is solved', 'Mein Würfel ist gelöst'), 'Box', 'primary')}
      ${btn('pll-scan', t('Scan my cube', 'Würfel scannen'), 'Camera')}
      ${btn('pll-manual', t('Enter colors', 'Farben wählen'), 'Palette', 'link')}
    </section>`
  }

  // The four steps in the order of a solve, and one button for what to
  // learn next: both last-layer steps in two looks first, then the start.
  private overview() {
    const read = (course: Course) => progress(course).done
    const count = (set: CaseSet) => `${learned(set).length} / ${set.cases.length} ${t('learned', 'gelernt')}`
    const lesson = (course: Course) =>
      read(course)
        ? `${icon('Check', 15)}${t('Tutorial read', 'Tutorial gelesen')}`
        : t('Short tutorial', 'Kurzes Tutorial')
    const knows = (set: CaseSet) => firstOf(set).every((p) => learned(set).includes(p))
    const step = (
      n: number,
      action: string,
      level: Parameters<typeof built>[0],
      name: string,
      about: string,
      state: string,
    ) =>
      `<button class="btn cfop-step" data-action="${action}">${preview(built(level))}
        <strong><b>${n}</b>${name}</strong><span>${about}</span><small>${state}</small></button>`
    const todo: [boolean, string, string][] = [
      [read(pll.course), 'speed/tutorial', t('Start with the tutorial', 'Mit dem Tutorial starten')],
      [knows(pll), 'speed/pll', t('PLL: your first six', 'PLL: deine ersten sechs')],
      [read(oll.course), 'speed/oll/tutorial', t('OLL: the tutorial', 'OLL: das Tutorial')],
      [knows(oll), 'speed/oll', t('OLL: your first ten', 'OLL: deine ersten zehn')],
      [read(crossCourse), 'speed/cross', t('The cross underneath', 'Das Kreuz von unten')],
      [read(f2l.course), 'speed/f2l/tutorial', t('F2L: the tutorial', 'F2L: das Tutorial')],
      [knows(f2l), 'speed/f2l', t('F2L: the four ways in', 'F2L: die vier Wege hinein')],
    ]
    const upcoming = todo.find(([done]) => !done)
    const fresh = !progress(pll.course).started
    return `<section class="work pll cfop">
      ${back('home')}
      <h2>Speedcubing</h2>
      <p>${t('Speedcubers build the same layers as you, in four big steps. Together they’re called <b>CFOP</b>.', 'Speedcuber bauen dieselben Ebenen wie du, in vier großen Schritten. Zusammen heißen sie <b>CFOP</b>.')}</p>
      <div class="cfop-steps">
        ${step(1, 'speed/cross', 'cross', t('Cross', 'Kreuz'), t('Four edges, built underneath', 'Vier Kanten, unten gebaut'), lesson(crossCourse))}
        ${step(2, 'speed/f2l', 'layers', 'F2L', t('Two layers, pair by pair', 'Zwei Ebenen, Paar für Paar'), count(f2l))}
        ${step(3, 'speed/oll', 'top', 'OLL', t('The whole top turns yellow', 'Oben wird alles gelb'), count(oll))}
        ${step(4, 'speed/pll', 'all', 'PLL', t('The last pieces go home', 'Die letzten Steine nach Hause'), count(pll))}
      </div>
      <div class="pll-start cfop-next">
        <h3>${icon('ListOrdered', 24)}${fresh ? t('New here? Start at the end', 'Neu hier? Fang hinten an') : t('Your next stop', 'Dein nächster Halt')}</h3>
        <p>${t('Learn the steps in this order: <b>PLL</b>, <b>OLL</b>, <b>cross</b>, <b>F2L</b>. The last steps are the quickest to learn, and you need them in every solve.', 'Lern die Schritte in dieser Reihenfolge: <b>PLL</b>, <b>OLL</b>, <b>Kreuz</b>, <b>F2L</b>. Die letzten Schritte lernst du am schnellsten, und du brauchst sie bei jedem Würfel.')}</p>
        ${upcoming ? btn(upcoming[1], upcoming[2] + icon('ArrowRight'), undefined, 'primary') : ''}
      </div>
      <div class="pll-credit">${t('Algorithms from', 'Algorithmen von')} <a href="https://www.cube.academy/3x3-algorithms-overview" target="_blank" rel="noopener noreferrer">CubeHead’s Cube Academy ↗</a></div>
    </section>`
  }

  render(): string {
    const set = this.set
    if (this.settingUp && set) return this.setupPage(set, this.setupCase!)
    if (this.training) return this.training.render()
    if (this.tutorial) return this.tutorial.render()
    if (!set) return this.overview()
    if (this.current) return this.detail(set, this.current)
    const words = set.words()
    const selected = this.pool(set)
    const known = learned(set)
    const card = (p: Case) => `<div class="pll-card" data-picked="${selected.includes(p)}">
      <button data-action="case-${p.id}">${set.picture(p)}<b>${set.name(p)}${known.includes(p) ? `<span aria-label="${t('Learned', 'Gelernt')}">${icon('Check', 16)}</span>` : ''}</b></button>
      <button data-action="pick-${p.id}" aria-pressed="${selected.includes(p)}" aria-label="${t('Train', 'Üben')}: ${set.name(p)}"><i>${icon('Check', 14)}</i></button>
    </div>`
    const first = firstOf(set)
    const upcoming = first.find((p) => !known.includes(p))
    const heading = t('New here? Start with the tutorial', 'Neu hier? Starte mit dem Tutorial')
    return `<section class="work pll" data-set="${set.id}">
      ${back('speed')}${btn('pll-stats', t('Stats', 'Statistik'), 'ChartColumn', 'link pll-corner')}
      <h2>${set.title}</h2>
      <p>${words.intro}</p>
      ${courseCard(set.course, address(set, 'tutorial'), heading, words.lesson)}
      <div class="pll-presets">
        <small>${t('Tick cases to train them together', 'Hake Fälle an, um sie zusammen zu üben')}</small>
        ${btn('pick-all', t('All', 'Alle'), undefined, 'link')}
        ${btn('pick-two', words.preset, undefined, 'link')}
        ${btn('pick-learned', `${t('Learned', 'Gelernt')} (${known.length})`, undefined, 'link', !known.length)}
        ${btn('pick-none', t('Clear', 'Keine'), undefined, 'link')}
      </div>
      <section class="pll-family pll-first">
        <h3>${words.first[0]}</h3>
        <p>${words.first[1]}
          ${upcoming ? `<button class="btn link" data-action="${address(set, upcoming.id)}">${t('Next up', 'Als Nächstes')}: ${set.name(upcoming)}${icon('ArrowRight', 18)}</button>` : ''}</p>
        <div>${first.map(card).join('')}</div>
      </section>
      <section class="pll-family pll-rest">
        <h3>${words.rest[0]}</h3>
        <p>${words.rest[1]}</p>
      </section>
      <div class="pll-groups">${set
        .families()
        .map((name, i) => {
          const rest = set.cases.filter((p) => p.family === i && !first.includes(p))
          return rest.length
            ? `<section class="pll-family${rest.length > 4 ? ' wide' : ''}"><h3>${name}</h3><div>${rest.map(card).join('')}</div></section>`
            : ''
        })
        .join('')}</div>
      ${this.credit(set)}
      <div class="pll-dock">
        <small aria-live="polite">${selected.length} ${t('selected', 'ausgewählt')}${selected.length < 2 && set.drills.includes('recognize') ? t(' · Pick two or more for recognition', ' · Zum Erkennen mindestens zwei') : ''}</small>
        ${trainButtons(set, selected.length)}
      </div>
    </section>`
  }
}
