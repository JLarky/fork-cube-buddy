import './training.css'
import { type Case, sequence, undo } from './moves'
import { vary } from './pll'
import type { CaseSet } from './sets'
import { back, btn, icon, next, t } from './ui'

const drills = ['recognize', 'recall', 'execute'] as const
type Drill = (typeof drills)[number]
const drillName = (mode: Drill) =>
  ({
    recognize: t('Recognize', 'Erkennen'),
    recall: t('Recall', 'Abrufen'),
    execute: t('Time it', 'Stoppen'),
  })[mode]

function shuffled<T>(items: T[]) {
  const copy = items.slice()
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

// Keep bounded totals per case and mode. Only successful attempts count
// toward best and average times, both here and in the round summary.
type Score = { tries: number; hits: number; total: number; best: number }
type Scores = Record<string, Score>
const statsKey = 'pllTraining.v1'
const empty: Score = { tries: 0, hits: 0, total: 0, best: 0 }
const combine = (a: Score, b: Score): Score => ({
  tries: a.tries + b.tries,
  hits: a.hits + b.hits,
  total: a.total + b.total,
  best: !a.hits ? b.best : !b.hits ? a.best : Math.min(a.best, b.best),
})

function scores(): Scores {
  try {
    const saved = JSON.parse(localStorage.getItem(statsKey) || '{}')
    return Object.fromEntries(
      Object.entries<Score>(saved).filter(
        ([, s]) =>
          s &&
          [s.tries, s.hits, s.total, s.best].every((n) => Number.isFinite(n) && n >= 0) &&
          s.tries > 0 &&
          s.hits <= s.tries,
      ),
    )
  } catch {
    return {}
  }
}

const seconds = (ms: number) => (ms / 1000).toFixed(2).replace('.', t('.', ','))
const time = (ms: number) => `${seconds(ms)} s`
const avg = (s: Score) => (s.hits ? time(s.total / s.hits) : '–')
const best = (s: Score) => (s.hits ? time(s.best) : '–')
const accuracy = (s: Score) => s.hits / s.tries

function totals(s: Score) {
  return `<div class="train-totals">
    <div><small>${t('Correct', 'Richtig')}</small><strong>${s.hits} / ${s.tries}</strong></div>
    <div><small>${t('Average', 'Schnitt')}</small><strong>${avg(s)}</strong></div>
    <div><small>${t('Best', 'Bestzeit')}</small><strong>${best(s)}</strong></div>
  </div>`
}

function algorithm(p: Case) {
  return `<div class="train-moves">${p.groups.map((group) => `<code>${group}</code>`).join(' ')}
    ${p.auf ? `<code class="train-auf">AUF: ${p.auf}</code>` : ''}</div>`
}

export class Training {
  private mode: Drill
  private phase: 'stats' | 'question' | 'help' | 'running' | 'answer' | 'summary' = 'question'
  private readonly fromStats: boolean
  private round: Case[] = []
  private index = 0
  private results: Score[] = []
  private choices: Case[] = []
  private angle = 0
  private tint = 0
  private guess = ''
  private aligned = false
  private prepared = false
  private started?: number
  private elapsed = 0
  private frame = 0
  private keys?: AbortController

  constructor(
    private set: CaseSet,
    mode: Drill | 'stats',
    private pool: Case[],
    private exit: () => void,
    private redraw: () => void,
  ) {
    this.fromStats = mode === 'stats'
    if (mode === 'stats') {
      this.phase = 'stats'
      const saved = scores()
      this.mode = set.drills.find((d) => pool.some((p) => saved[this.key(d, p)])) ?? set.drills[0]
    } else {
      this.mode = mode
      this.begin(pool)
    }
  }

  snapshot(exit = this.exit): Training {
    // Don't restore a ticking timer after navigating away from the workout.
    return Object.assign(Object.create(Training.prototype), this, {
      phase: this.phase === 'running' ? 'question' : this.phase,
      exit,
      started: undefined,
      frame: 0,
      keys: undefined,
    })
  }

  get setupCase() {
    return this.mode === 'execute' && this.phase === 'question' ? this.current : undefined
  }

  finishSetup() {
    this.prepared = true
  }

  // PLL was the first sheet, so its cases go by their bare names.
  private key(mode: Drill, p: Case) {
    return `${mode}:${this.set.id === 'pll' ? '' : this.set.id + '/'}${p.id}`
  }

  private get current() {
    return this.round[this.index]
  }

  private begin(cases: Case[]) {
    this.round = shuffled(cases)
    this.results = []
    this.ask(0)
  }

  private ask(index: number) {
    this.index = index
    this.prepared = false
    this.aligned = false
    this.started = undefined
    this.phase = this.current ? 'question' : 'summary'
    if (this.current && this.mode === 'recognize') {
      // Even when reviewing a single miss, draw distractors from the whole selection.
      const others = shuffled(this.pool.filter((p) => p !== this.current))
      this.choices = shuffled([this.current, ...others.slice(0, 3)])
      this.angle = Math.floor(Math.random() * 4) * 90
      this.tint = Math.floor(Math.random() * 4)
    }
  }

  private record(ok: boolean) {
    const score = { tries: 1, hits: Number(ok), total: ok ? this.elapsed : 0, best: ok ? this.elapsed : 0 }
    const key = this.key(this.mode, this.current)
    const saved = scores()
    saved[key] = combine(saved[key] ?? empty, score)
    try {
      localStorage.setItem(statsKey, JSON.stringify(saved))
    } catch {
      // A full store shouldn't prevent finishing the round.
    }
    this.results = [...this.results, score]
  }

  private get missed() {
    return this.round.filter((_, i) => this.results[i].tries && !this.results[i].hits)
  }

  private get rows() {
    const saved = scores()
    return this.pool
      .map((p) => ({ p, score: saved[this.key(this.mode, p)] }))
      .filter((row) => row.score)
      .sort((a, b) => accuracy(a.score) - accuracy(b.score))
  }

  action(action: string) {
    if (action === 'train-exit') {
      if (!this.fromStats || this.phase === 'stats') return this.exit()
      this.phase = 'stats'
    } else if (this.phase === 'stats') {
      const mode = this.set.drills.find((d) => action === 'train-tab-' + d)
      if (mode) this.mode = mode
      else if (action === 'train-weak')
        this.begin(this.rows.filter((r) => accuracy(r.score) < 0.8).map((r) => r.p))
      else return
    } else if (this.phase === 'summary') {
      if (action === 'train-repeat') this.begin(this.round)
      else if (action === 'train-weak') this.begin(this.missed)
      else return
    } else if (this.mode === 'recognize' && this.phase === 'question' && action === 'train-help') {
      this.phase = 'help'
    } else if (this.phase === 'help') {
      if (action === 'train-align') this.aligned = true
      else if (action === 'train-next') {
        // Keep results indexed by question without recording a guess or time.
        this.results = [...this.results, empty]
        this.ask(this.index + 1)
      } else return
    } else if (this.phase === 'answer') {
      if (this.mode === 'execute' && action === 'train-discard') this.ask(this.index)
      else if (this.mode === 'recognize' && action === 'train-next') this.ask(this.index + 1)
      else if (this.mode !== 'recognize' && (action === 'train-yes' || action === 'train-no')) {
        this.record(action === 'train-yes')
        this.ask(this.index + 1)
      } else return
    } else if (this.mode === 'execute' && this.phase === 'question') {
      if (action !== 'train-start') return
      this.started = performance.now()
      this.phase = 'running'
    } else {
      if (this.mode === 'execute' && action !== 'train-stop') return
      if (this.mode === 'recall' && action !== 'train-reveal') return
      this.elapsed = performance.now() - this.started!
      if (this.mode === 'recognize') {
        const choice = this.choices.find((p) => action === 'train-pick-' + p.id)
        if (!choice) return
        this.guess = choice.id
        this.record(choice === this.current)
      }
      this.phase = 'answer'
    }
    this.redraw()
  }

  mount() {
    if (this.phase === 'question' && this.mode !== 'execute') this.started ??= performance.now()
    if (this.mode !== 'execute' || (this.phase !== 'question' && this.phase !== 'running')) return
    const button = document.querySelector<HTMLButtonElement>('.train-clock')!
    this.keys = new AbortController()
    document.addEventListener(
      'keydown',
      (e) => {
        if (
          e.key !== ' ' ||
          e.defaultPrevented ||
          e.isComposing ||
          e.altKey ||
          e.ctrlKey ||
          e.metaKey ||
          e.shiftKey
        )
          return
        const target = e.target as HTMLElement
        if (target !== button && (target.isContentEditable || target.closest('button,input,textarea,select')))
          return
        e.preventDefault()
        if (!e.repeat) button.click()
      },
      { signal: this.keys.signal },
    )
    if (this.phase === 'running') {
      const digits = button.querySelector('strong')!
      const tick = () => {
        digits.textContent = seconds(performance.now() - this.started!)
        this.frame = requestAnimationFrame(tick)
      }
      tick()
    }
  }

  dispose() {
    this.keys?.abort()
    cancelAnimationFrame(this.frame)
  }

  private recognize(p: Case) {
    if (this.phase === 'question')
      return `<h2>${this.set.words().question}</h2>
      <div class="train-choices">${this.choices.map((c) => btn(`train-pick-${c.id}`, this.set.name(c))).join('')}</div>
      ${btn('train-help', t('Show me how', 'Erklär’s mir'), 'Lightbulb', 'link')}`
    const ok = this.guess === p.id
    const name = this.set.name(p)
    const guess = this.set.name(this.choices.find((c) => c.id === this.guess)!)
    return `<span class="train-verdict ${ok ? 'train-right' : 'train-miss'}">${ok ? icon('Check', 19) + t('Correct!', 'Richtig!') : t(`You chose ${guess}`, `Du hast ${guess} gewählt`)} · ${time(this.elapsed)}</span>
      <h2>${t(`It’s ${name}`, `Das ist ${name}`)}</h2><p>${t(...p.spot)}</p>
      ${next('train-next', this.index + 1 === this.round.length ? t('See results', 'Zum Ergebnis') : undefined)}`
  }

  private recall(p: Case) {
    return `<h2>${this.set.name(p)}</h2>${
      this.phase === 'question'
        ? `
      <p>${t('Can you remember the moves? Say them or trace them with your fingers.', 'Kennst du die Züge noch? Sag sie auf oder mach sie mit den Fingern nach.')}</p>
      ${btn('train-reveal', t('Show algorithm', 'Algorithmus zeigen'), 'BookOpen', 'primary')}`
        : `
      ${algorithm(p)}<p>${t(...p.tip)}</p>
      <div class="train-grade">${btn('train-no', t('Not yet', 'Noch nicht'))}${btn('train-yes', t('Got it!', 'Gewusst!'), 'Check', 'primary')}</div>`
    }`
  }

  private execute(p: Case) {
    const name = this.set.name(p)
    if (this.phase === 'question')
      return `<h2>${t(`Set up ${name}`, `${name} aufbauen`)}</h2>
      ${
        this.prepared
          ? `<span class="train-verdict train-right">${icon('Check')}${t('Ready to practice', 'Bereit zum Üben')}</span>`
          : `
      <p>${t('Start with a solved cube. Yellow on top, green in front.', 'Nimm einen gelösten Würfel. Gelb oben, Grün vorne.')}</p>
      <code class="train-setup">${undo(sequence(p)).join(' ')}</code>`
      }
      ${btn('pll-setup', t('Set up my cube', 'Würfel vorbereiten'), 'Box', 'link')}
      ${btn('train-start', t('Start timer', 'Timer starten'), 'CirclePlay', 'primary train-clock')}
      <small>${t('Tap or press Space to start and stop.', 'Zum Starten und Stoppen tippen oder Leertaste drücken.')}</small>`
    return `<small>${name}</small><h2>${time(this.elapsed)}</h2>
      ${algorithm(p)}<p>${t('Did you solve the cube?', 'Hast du den Würfel gelöst?')}</p>
      <div class="train-grade">${btn('train-no', t('Missed', 'Nicht gelöst'))}${btn('train-yes', t('Solved!', 'Gelöst!'), 'Check', 'primary')}</div>
      ${btn('train-discard', t('Discard time and retry', 'Zeit verwerfen und neu starten'), 'RotateCcw', 'link')}`
  }

  private play() {
    const p = this.current
    const quiz = this.mode === 'recognize'
    const { set } = this
    const name = set.name(p)
    const tint = quiz ? this.tint : 0
    const angle = quiz ? this.angle : 0
    const help = this.phase === 'help' ? set.clue?.(p, vary(set.start(p), tint), angle) : undefined
    // H and Z look the same from every side: there is nothing to line up.
    const symmetric = set.id === 'pll' && (p.id === 'H' || p.id === 'Z')
    const align = angle && !symmetric && !this.aligned
    const aligned = quiz && (this.phase === 'answer' || this.aligned)
    const explanation =
      this.phase === 'help' &&
      `<small>${t('Walkthrough · Not scored', 'Erklärung · Ohne Wertung')}</small>
      <h2>${t(`It’s ${name}`, `Das ist ${name}`)}</h2>
      ${this.aligned ? '' : (help?.text ?? '')}
      ${
        align
          ? btn('train-align', t('Line it up', 'Bild ausrichten'), 'RotateCcw', 'primary')
          : `
        ${symmetric ? '' : `<p>${t(...p.spot)}</p>`}
        ${next('train-next', this.index + 1 === this.round.length ? t('Finish round', 'Runde beenden') : undefined)}`
      }`
    const body =
      this.phase === 'running'
        ? `<button class="btn primary train-clock train-running" data-action="train-stop">
      <strong>0.00</strong>${t('Tap or press Space to stop', 'Zum Stoppen tippen oder Leertaste drücken')}</button>`
        : `
      <div class="train-play">
        <div class="train-view">
          <div class="train-picture${aligned ? ' aligned' : ''}" style="--angle:${angle === 270 ? -90 : angle}deg">${set.picture(p, tint, this.aligned ? undefined : help?.focus)}</div>
          ${aligned ? `<small>${t('Lined up like the case sheet', 'Wie in der Übersicht ausgerichtet')}</small>` : ''}
        </div>
        <div class="train-panel">${explanation || this[this.mode](p)}</div>
      </div>`
    return `<div class="train-heading">${drillName(this.mode)}<span>${this.index + 1} / ${this.round.length}</span></div>
      <div class="progress"><i style="width:${(100 * (this.index + 1)) / this.round.length}%"></i></div>${body}`
  }

  private summary() {
    const missed = this.missed
    const score = this.results.reduce(combine, empty)
    const shown = this.round.length - score.tries
    return `<span class="trophy">${icon('Trophy', 54)}</span><h2>${t('Round complete!', 'Runde geschafft!')}</h2>
      <p>${drillName(this.mode)}</p>${score.tries ? totals(score) : ''}
      ${shown ? `<small>${t(`Not scored: ${shown} with help`, `Ohne Wertung: ${shown} mit Hilfe`)}</small>` : ''}
      ${
        missed.length
          ? `<p>${t('Review', 'Zum Wiederholen')}: ${missed.map((p) => this.set.name(p)).join(', ')}</p>
        ${btn('train-weak', t('Retry misses', 'Fehler wiederholen'), 'RotateCcw', 'primary')}`
          : ''
      }
      ${btn('train-repeat', t('Repeat round', 'Runde wiederholen'), 'Shuffle', missed.length ? 'secondary' : 'primary')}
      ${btn('train-exit', t('Done', 'Fertig'), 'Check', 'link')}`
  }

  private stats() {
    const rows = this.rows
    const { title } = this.set
    return `<h2>${t(`Your ${title} stats`, `Deine ${title}-Statistik`)}</h2>
      <div class="train-tabs">${this.set.drills.map((d) => `<button aria-pressed="${this.mode === d}" data-action="train-tab-${d}">${drillName(d)}</button>`).join('')}</div>
      ${
        !rows.length
          ? `<p>${t('No attempts on this device yet. Try a round to see your results here.', 'Noch keine Versuche auf diesem Gerät. Hier siehst du nach dem Üben deine Ergebnisse.')}</p>`
          : `
        ${totals(rows.map((r) => r.score).reduce(combine, empty))}
        <small>${t('On this device · Times for correct attempts only', 'Auf diesem Gerät · Zeiten nur für richtige Versuche')}</small>
        ${rows.some((r) => accuracy(r.score) < 0.8) ? btn('train-weak', t('Practice cases below 80%', 'Fälle unter 80 % üben'), 'RotateCcw', 'primary') : ''}
        <table><thead><tr><th>${title}</th><th>${t('Correct', 'Richtig')}</th><th>Ø</th><th>${t('Best', 'Bestzeit')}</th></tr></thead>
          <tbody>${rows.map(({ p, score }) => `<tr><th scope="row">${this.set.name(p)}</th><td>${score.hits}/${score.tries}</td><td>${avg(score)}</td><td>${best(score)}</td></tr>`).join('')}</tbody>
        </table>`
      }`
  }

  render() {
    const body =
      this.phase === 'summary' ? this.summary() : this.phase === 'stats' ? this.stats() : this.play()
    return `<section class="work training train-${this.phase}">${back('train-exit')}${body}</section>`
  }
}
