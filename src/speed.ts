import './speed.css'
import type { CubeOptions } from './cube'
import { cases, diagram, frames, sequence, yellowUp, type PLL } from './pll'
import { chapterNames, learnOrder, Tutorial, tutorialProgress, twoLook } from './pll-tutorial'
import { Training } from './training'
import { $, back, btn, icon, t, tool } from './ui'

const modes = ['recognize', 'recall', 'execute', 'stats'] as const
const credit = () =>
  `<div class="pll-credit">${t('Based on', 'Nach')} <a href="https://www.cube.academy/pll-algs" target="_blank" rel="noopener noreferrer">CubeHead’s PLL Algs v1.1 ↗</a></div>`
// The six 2-look cases head the list. The rest follow by what moves.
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

// Don't contact YouTube until the learner asks for the demonstration.
function showVideo({ id, videoStart }: PLL) {
  const video = 'QVXKNAjl_0k'
  const title = `CubeHead · ${id} ${t('perm', 'Perm')}`
  const dialog = document.createElement('dialog')
  dialog.className = 'pll-video'
  dialog.setAttribute('aria-label', title)
  dialog.innerHTML = `<form method="dialog"><strong>${title}</strong>
      <button class="btn link" autofocus>${t('Close', 'Schließen')}</button></form>
    ${
      navigator.onLine
        ? `<iframe title="${title}" src="https://www.youtube-nocookie.com/embed/${video}?start=${videoStart}&amp;playsinline=1&amp;autoplay=1&amp;rel=0"
            referrerpolicy="strict-origin-when-cross-origin" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>`
        : `<p>${t('You need an internet connection for the video. The 3D demo works offline.', 'Für das Video brauchst du Internet. Die 3D-Animation funktioniert auch offline.')}</p>`
    }
    <a class="btn link" target="_blank" rel="noopener noreferrer" href="https://www.youtube.com/watch?v=${video}&amp;t=${videoStart}s">${t('Open on YouTube', 'Auf YouTube öffnen')} ↗</a>`
  dialog.onclose = () => dialog.remove() // Stop playback, including on Escape.
  $('.pll-detail').append(dialog)
  dialog.showModal()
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
  private tutorial?: Tutorial
  private settingUp = false
  private training?: Training
  private step = 0
  private playing = false
  private rate = 1
  private timeout?: number

  constructor(
    private redraw: () => void,
    id?: string,
    chapter?: string,
  ) {
    if (id === 'tutorial') this.tutorial = new Tutorial(redraw, chapter ? Number(chapter) - 1 : undefined)
    this.current = cases.find((p) => p.id === id)
  }

  get page() {
    if (this.settingUp) return 'speed/setup'
    if (this.training) return 'speed/training'
    if (this.tutorial) return 'speed/tutorial'
    return this.current ? `speed/${this.current.id}` : 'speed'
  }

  snapshot(): Speed {
    const copy = new Speed(this.redraw, this.current?.id)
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

  private get pool() {
    return load('pllSelection', 'Ua Ub')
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
      } else if (action === 'tutorial-practice') {
        const pool = cases.filter((p) => twoLook.includes(p.id))
        this.training = new Training('recognize', pool, () => this.endTraining(), this.redraw)
      } else this.tutorial.action(action)
      return this.redraw()
    }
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
      if (action === 'pll-video') {
        if (this.playing) {
          this.playing = false
          this.redraw()
        }
        $('[data-action="pll-video"]').focus({ preventScroll: true })
        return showVideo(this.current)
      }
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
  mount(show: (state: string, options?: CubeOptions) => void) {
    if (this.settingUp) return
    if (this.training) return this.training.mount()
    if (this.tutorial) return this.tutorial.mount(show)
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
      show(yellowUp(states[this.step]), { move, duration: duration * 0.85 })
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
    const timestamp = `${Math.floor(p.videoStart / 60)}:${String(p.videoStart % 60).padStart(2, '0')}`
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
          ${btn('pll-setup', t('Set up my cube', 'Würfel vorbereiten'), 'Box', 'primary')}
          <div class="pll-spot">${diagram(states[0])}<div><h3>${t('How to spot it', 'So erkennst du ihn')}</h3><p>${t(...p.spot)}</p></div></div>
          <div class="reason"><h3>${t('Finger tricks', 'Fingertricks')}</h3><p>${t(...p.tip)}</p>
            <button class="btn link" data-action="pll-video" aria-haspopup="dialog">${icon('CirclePlay')}${t('CubeHead on YouTube', 'CubeHead auf YouTube')} · ${timestamp}</button>
          </div>
          ${p.auf ? `<p><b>AUF:</b> ${t(`Finish this example with ${p.auf} to line up the top layer.`, `Richte hier die obere Ebene zum Schluss mit ${p.auf} aus.`)}</p>` : ''}
          <details><summary>${t('Reading the moves', 'Züge lesen')}</summary><p>${t('R, L, U, D, F, B turn the right, left, top, bottom, front and back faces clockwise as you look at each one. ′ reverses a turn. 2 means twice. M turns the middle slice like L. For x or y, turn the whole cube like R or U.', 'R, L, U, D, F, B drehen die rechte, linke, obere, untere, vordere und hintere Seite im Uhrzeigersinn, wenn du darauf schaust. ′ kehrt die Richtung um, 2 heißt zweimal. M dreht die Mitte wie L. Für x oder y drehst du den ganzen Würfel wie R oder U.')}</p></details>
          ${trainButtons(1, true)}${credit()}
        </div>
      </div>
    </section>`
  }

  private setupPage(p: PLL) {
    return `<section class="work pll-setup">
      ${back('pll-cancel-setup')}
      <h2>${t(`Set up ${p.id}`, `${p.id} aufbauen`)}</h2>
      ${diagram(frames(p)[0])}
      <p>${t('I’ll show you how to get to this position. What does your cube look like now?', 'Ich zeige dir den Weg zu dieser Stellung. Wie sieht dein Würfel jetzt aus?')}</p>
      ${btn('pll-solved', t('My cube is solved', 'Mein Würfel ist gelöst'), 'Box', 'primary')}
      ${btn('pll-scan', t('Scan my cube', 'Würfel scannen'), 'Camera')}
      ${btn('pll-manual', t('Enter colors', 'Farben wählen'), 'Palette', 'link')}
    </section>`
  }

  render(): string {
    if (this.settingUp) return this.setupPage(this.setupCase!)
    if (this.training) return this.training.render()
    if (this.tutorial) return this.tutorial.render()
    if (this.current) return this.detail(this.current)
    const selected = this.pool
    const learned = load('pllLearned')
    const card = (p: PLL) => `<div class="pll-card" data-picked="${selected.includes(p)}">
      <button data-action="case-${p.id}">${diagram(frames(p)[0])}<b>${p.id}${learned.includes(p) ? `<span aria-label="${t('Learned', 'Gelernt')}">${icon('Check', 16)}</span>` : ''}</b></button>
      <button data-action="pick-${p.id}" aria-pressed="${selected.includes(p)}" aria-label="${t('Train', 'Üben')}: ${p.id}"><i>${icon('Check', 14)}</i></button>
    </div>`
    const first = learnOrder.map((id) => cases.find((p) => p.id === id)!)
    const upcoming = first.find((p) => !learned.includes(p))
    const { started, done, chapter, finished } = tutorialProgress()
    const names = chapterNames()
    // Until the tutorial is finished it is the way in. Afterwards it steps aside.
    const course = done
      ? btn('speed/tutorial', t('Repeat the tutorial', 'Tutorial wiederholen'), 'BookOpen', 'link')
      : `<div class="pll-start">
        <h3>${icon('BookOpen', 24)}${started ? t('Your tutorial', 'Dein Tutorial') : t('New here? Start with the tutorial', 'Neu hier? Starte mit dem Tutorial')}</h3>
        <p>${t('Six short chapters: what speedcubing is, how to read the pictures and moves, and your first algorithm.', 'Sechs kurze Kapitel: was Speedcubing ist, wie du Bilder und Züge liest, und dein erster Algorithmus.')}</p>
        <ol>${names.map((name, i) => `<li><button data-action="speed/tutorial/${i + 1}" class="${finished[i] ? 'done' : ''}"><b>${finished[i] ? icon('Check', 15) : i + 1}</b>${name}</button></li>`).join('')}</ol>
        ${btn('speed/tutorial', (started ? `${t('Continue', 'Weiter')}: ${names[chapter]}` : t('Start the tutorial', 'Tutorial starten')) + icon('ArrowRight'), undefined, 'primary')}
      </div>`
    return `<section class="work pll">
      ${back('home')}${btn('pll-stats', t('Stats', 'Statistik'), 'ChartColumn', 'link pll-corner')}
      <h2>Speedcubing</h2>
      <p>${t('Finish the cube in one go: spot the case on top, then play its algorithm from memory.', 'Lös den Würfel in einem Rutsch: Erkenne den Fall oben und spiel seinen Algorithmus auswendig.')}</p>
      ${course}
      <div class="pll-presets">
        <small>${t('Tick cases to train them together', 'Hake Fälle an, um sie zusammen zu üben')}</small>
        ${btn('pick-all', t('All', 'Alle'), undefined, 'link')}
        ${btn('pick-two', t('First six', 'Erste sechs'), undefined, 'link')}
        ${btn('pick-learned', `${t('Learned', 'Gelernt')} (${learned.length})`, undefined, 'link', !learned.length)}
        ${btn('pick-none', t('Clear', 'Keine'), undefined, 'link')}
      </div>
      <section class="pll-family pll-first">
        <h3>${t('Your first six', 'Deine ersten sechs')}</h3>
        <p>${t('Learn them in this order. Tap a picture to study its case.', 'Lern sie in dieser Reihenfolge. Tippe auf ein Bild, um den Fall zu lernen.')}
          ${upcoming ? `<button class="btn link" data-action="speed/${upcoming.id}">${t('Next up', 'Als Nächstes')}: ${upcoming.id}${icon('ArrowRight', 18)}</button>` : ''}</p>
        <div>${first.map(card).join('')}</div>
      </section>
      <section class="pll-family pll-rest">
        <h3>${t('The other 15', 'Die anderen 15')}</h3>
        <p>${t('For later. Once you know all 21, one look is enough.', 'Für später. Wer alle 21 kennt, braucht nur noch einen Blick.')}</p>
      </section>
      <div class="pll-groups">${families()
        .map((name, i) => {
          const rest = cases.filter((p) => p.family === i && !first.includes(p))
          return rest.length
            ? `<section class="pll-family${rest.length > 4 ? ' wide' : ''}"><h3>${name}</h3><div>${rest.map(card).join('')}</div></section>`
            : ''
        })
        .join('')}</div>
      ${credit()}
      <div class="pll-dock">
        <small aria-live="polite">${selected.length} ${t('selected', 'ausgewählt')}${selected.length < 2 ? t(' · Pick two or more for recognition', ' · Zum Erkennen mindestens zwei') : ''}</small>
        ${trainButtons(selected.length)}
      </div>
    </section>`
  }
}
