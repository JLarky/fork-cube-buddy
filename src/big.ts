import { faces, side, startOf, type Assembly, type Detection, type Engine, type RGB } from './engine'
import { inverseOf, isSolved, traceBig } from './big-moves'
import { searchBig, solvable, type BigRoute } from './big-search'
import type { CubeOptions } from './cube'
import type { Cue } from './lines'
import { COLORS, colorCue, measuredPalette, missingColor, usePalette } from './palette'
import { Scanner } from './scanner'
import { Tracker, centerOf, ring, rotate } from './tracker'
import { $, back, btn, colorName, dot, grid, icon, next, t, tool } from './ui'

// Scan a 5x5 or 7x7 and check the result. The scan ends in a review of the
// cube and its six sides, where any tile can be fixed, with the state as text
// (URFDLB, row by row). From there a solution can be found and played.

const order = 'FRBLUD'

export type BigCallbacks = {
  changed: () => void
  speak: (cues: Cue[]) => void
  cancel: () => void
  show: (state: string, options?: CubeOptions) => void
}

// A solution belongs to the cube it was found for. Fixing a tile outdates it.
type Solution = {
  state: string
  route?: BigRoute
  moves: string[]
  states: string[]
  step: number // turns done so far
  failed?: boolean
}

export class BigSetup {
  private mode: 'scan' | 'review' | 'edit' | 'solve' = 'scan'
  private tracker = new Tracker()
  private scanner?: Scanner
  private samples: Record<string, RGB[]> = {}
  private draft?: Assembly
  private flagged = ''
  private state = ''
  private centers?: RGB[]
  private face = 'F'
  private paint = 'U'
  private copied = false
  private lastAttempt = ''
  private nextAttempt = 0
  private solution?: Solution
  private cancelSearch?: () => void
  private progress = 0
  private playing = false
  private rate = 1
  private timeout?: number

  constructor(
    private engine: Engine,
    private cb: BigCallbacks,
    readonly n: 5 | 7,
  ) {}

  get page() {
    const name = `${this.n}x${this.n}`
    return this.mode === 'scan' ? name : `${name}/${this.mode}`
  }
  private get count() {
    return this.n * this.n
  }
  private get solved() {
    return [...faces].map((f) => f.repeat(this.count)).join('')
  }

  // Copy the result, never the camera. A scanner gets a fresh tracker.
  snapshot() {
    return Object.assign(new BigSetup(this.engine, this.cb, this.n), {
      mode: this.mode === 'scan' ? 'scan' : this.mode,
      state: this.state,
      centers: this.centers,
      flagged: this.flagged,
      face: this.face,
      paint: this.paint,
      solution: this.solution && { ...this.solution },
      rate: this.rate,
    })
  }
  dispose() {
    this.rest()
    this.cancelSearch?.()
    this.cancelSearch = undefined
  }
  // Stop the camera and the playback, but let a search go on.
  private rest() {
    this.scanner?.dispose()
    this.scanner = undefined
    this.pause()
  }
  private pause() {
    clearTimeout(this.timeout)
    this.playing = false
  }
  render() {
    this.rest()
    usePalette(this.centers)
    if (this.mode === 'scan') {
      this.scanner = new Scanner(this.engine, this.cb.speak, (views, snapshot) => this.observe(views, snapshot), this.n)
      this.prompt()
    } else if (this.mode === 'review') this.review()
    else if (this.mode === 'edit') this.editor()
    else this.solving()
    this.cb.changed()
  }

  private prompt() {
    const missing = [...order].filter((f) => !this.samples[f])
    const lastColor = missing.length === 1 ? missingColor(this.samples) : undefined
    const middle = centerOf(this.count)
    const centers = [...faces].map((f) => this.samples[f]?.[middle] ?? lastColor)
    usePalette(centers)
    let title = t('Turn the whole cube', 'Dreh den ganzen Würfel')
    let hint = t(
      'Show one side at a time, close enough to fill most of the picture. Turn slowly.',
      'Zeig eine Seite nach der anderen, so nah, dass sie fast das ganze Bild füllt. Dreh langsam.',
    )
    let target = ''
    let cues: Cue[] = ['scan']
    if (this.draft) {
      target = this.draft.uncertain[0] ?? ''
      cues = ['retry']
      title = t('One more look', 'Noch ein Blick')
      hint = t(
        'Some colors don’t add up. Show the marked sides again, without glare or fingers.',
        'Manche Farben passen nicht zusammen. Zeig die markierten Seiten noch mal, ohne Spiegelung und Finger.',
      )
    } else if (missing.length <= 2) {
      target = missing[0]
      title = missing.length === 1 ? t('One side left!', 'Noch eine Seite!') : t('Two sides left!', 'Noch zwei Seiten!')
      cues = [missing.length === 1 ? 'oneLeft' : 'twoLeft', lastColor ? colorCue('center', target) : 'newColor']
      const colors = missing.map(colorName).join(t(' or ', ' oder '))
      hint = lastColor
        ? t(`Show me a center: ${colors}.`, `Zeig mir die Mitte in ${colors}.`)
        : t('Show me a new color in the middle.', 'Zeig mir eine neue Farbe in der Mitte.')
    } else if (missing.length < 6) {
      cues = ['keepTurning']
      hint = t('Keep turning slowly, one side at a time.', 'Dreh langsam weiter, eine Seite nach der anderen.')
    }
    const display = { ...this.samples }
    for (const [i, f] of [...faces].entries()) {
      const r = ring[f].indexOf(this.tracker.up[i])
      if (display[f] && r > 0) display[f] = rotate(display[f], r)
    }
    this.scanner?.update({
      samples: display,
      centers: centers.filter((c): c is RGB => !!c),
      title,
      hint,
      cues,
      target,
      uncertain: this.draft?.uncertain,
    })
  }

  private observe(views: Detection[], snapshot: boolean) {
    this.tracker.update(views, snapshot, this.draft?.alternatives === 0)
    const previous = this.samples
    this.samples = this.tracker.samples
    if (Object.keys(this.samples).length < 6) {
      this.draft = undefined
      if (snapshot || Object.keys(this.samples).some((f) => !previous[f]) || Object.keys(previous).some((f) => !this.samples[f]))
        this.prompt()
      return
    }
    const up = this.tracker.up
    const ordered = [...faces].map((f) => this.samples[f])
    const key = up + ordered.flat(2).map((x) => x >> 3).join(',')
    if (!snapshot && (key === this.lastAttempt || performance.now() < this.nextAttempt)) return
    this.nextAttempt = performance.now() + 400
    this.lastAttempt = key
    const assemble = (samples: RGB[], up: string) => this.engine.assembleBig(samples, this.n, up)
    let result = assemble(ordered.flat(), up)
    if (!result.alternatives && up !== '??????') {
      // A poor edge fit must not override unambiguous sticker evidence.
      const unconstrained = assemble(ordered.flat(), '??????')
      if (unconstrained.alternatives) result = unconstrained
    }
    if (!result.alternatives) {
      const alternate = this.tracker.alternateLayout(this.engine, assemble)
      if (alternate) {
        this.samples = alternate.samples
        result = alternate.result
      }
    }
    this.draft = result
    if (result.alternatives === 1 && !result.uncertain) this.finish()
    else this.prompt()
  }

  private finish() {
    const result = this.draft!
    for (const [i, f] of [...faces].entries()) this.samples[f] = rotate(this.samples[f], result.rotations[i])
    this.state = result.state
    this.centers = measuredPalette(this.state, this.samples)
    this.flagged = result.alternatives ? result.uncertain : [...faces].join('')
    this.draft = undefined
    this.solution = undefined
    this.mode = 'review'
    this.render()
  }

  private review() {
    const counts = [...faces].map((f) => [f, [...this.state].filter((c) => c === f).length] as const)
    const problems = this.engine.bigProblems(this.state)
    const explain: Record<string, string> = {
      outline: t('the corners and middle edges', 'die Ecken und mittleren Kanten'),
      wings: t('the edge pieces beside the middle ones', 'die Kantensteine neben den mittleren'),
      centers: t('the inner center tiles', 'die inneren Mittelsteine'),
    }
    const status = problems.length
      ? t(
          `This can’t be a real cube yet. Check ${problems.map((p) => explain[p] ?? p).join(t(' and ', ' und '))}.`,
          `Das kann so noch kein echter Würfel sein. Prüfe ${problems.map((p) => explain[p] ?? p).join(' und ')}.`,
        )
      : this.flagged
        ? t('A legal cube. Double-check the marked sides.', 'Ein gültiger Würfel. Prüf die markierten Seiten noch mal.')
        : t('A legal cube. Every piece is where it can be.', 'Ein gültiger Würfel. Jeder Stein passt.')
    const size = `${this.n}×${this.n}`
    $('main').innerHTML = `<section class="work review big-review">${back('cancel')}
      <h2>${t(`Your ${size}`, `Dein ${size}`)}</h2>
      <p class="${problems.length ? 'warning' : 'fine'}" role="status">${problems.length ? icon('Lightbulb', 18) : icon('Check', 18)} ${status}</p>
      <div class="split"><div class="big-model">
        <div class="stage"><div id="model"></div><div class="spin">${t('Drag to spin!', 'Dreh mich!')}</div></div>
        ${
          solvable(this.n)
            ? btn('big-solve', t('Solve it', 'Lösen') + icon('ArrowRight'), undefined, 'primary', !!problems.length)
            : `<p class="muted">${t('I can only solve a 5×5 for now. The 7×7 is still to come.', 'Lösen kann ich bisher nur den 5×5. Der 7×7 kommt noch.')}</p>`
        }</div>
      <div class="big-sides">
        <p>${t('Compare each side with your cube. Tap a side to fix a tile.', 'Vergleich jede Seite mit deinem Würfel. Tipp auf eine Seite, um ein Feld zu ändern.')}</p>
        <div class="faces">${[...order]
          .map(
            (f) =>
              `<button class="${this.flagged.includes(f) ? 'unsure' : ''}" data-action="big-edit-${f}" aria-label="${t(`Fix the ${colorName(f).toLowerCase()} side`, `Seite ${colorName(f)} korrigieren`)}">${grid(side(this.state, f))}<span>${colorName(f)} ${icon(this.flagged.includes(f) ? 'RotateCcw' : 'Pencil', 15)}</span></button>`,
          )
          .join('')}</div></div></div>
      <div class="row counts">${counts.map(([c, k]) => `<b>${dot(c)} ${k}/${this.count}</b>`).join('')}</div>
      <div class="row">${this.copyButton()}</div>
      <div class="big-state" aria-label="${t('Cube state', 'Würfelzustand')}">${this.state}</div>
      <div class="row extras">${btn('big-rescan', t('Scan again', 'Neu scannen'), 'ScanLine', 'link')}</div></section>`
    this.cb.show(this.state)
  }
  private copyButton() {
    return btn('big-copy', this.copied ? t('Copied!', 'Kopiert!') : t('Copy as text', 'Als Text kopieren'), this.copied ? 'Check' : 'Copy')
  }

  // Paint the tiles of one side. The center stays put: it names the side.
  private editor() {
    const f = this.face
    const cells = [...side(this.state, f)]
    const middle = centerOf(this.count)
    const above = ring[f][0]
    $('main').innerHTML = `<section class="work editor big-edit">${back('big-review')}
      <h2>${t(`Fix the ${colorName(f).toLowerCase()} side`, `Seite ${colorName(f)} korrigieren`)}</h2>
      <p class="muted">${t(`Hold it with the ${colorName(above).toLowerCase()} center on top. Pick a color, then tap tiles.`, `Halte ihn mit der Mitte ${colorName(above)} oben. Wähl eine Farbe und tipp auf Felder.`)}</p>
      <div class="board big" style="--n:${this.n}">${cells
        .map(
          (c, k) =>
            `<button ${k === middle ? 'class="mid" disabled' : `data-action="big-cell-${k}"`} style="--c:${COLORS[c]}" aria-label="${colorName(c)}"></button>`,
        )
        .join('')}</div>
      <div class="row palette">${[...faces]
        .map(
          (c) =>
            `<button data-action="big-paint-${c}" style="--c:${COLORS[c]}" aria-pressed="${c === this.paint}" aria-label="${colorName(c)}"></button>`,
        )
        .join('')}</div>
      ${next('big-review', t('Done', 'Fertig'))}</section>`
  }

  private search() {
    const solution = this.solution!
    let over = false
    this.progress = 0
    const cancel = searchBig(this.state, this.n, {
      progress: (fraction) => {
        this.progress = Math.max(this.progress, Math.min(1, fraction))
        this.creep()
      },
      found: (route, final) => {
        if (final) {
          over = true
          this.cancelSearch = undefined
        }
        const played = route && play(solution.state, route)
        if (played) {
          // Whoever has started turning keeps the route they are on.
          if (solution.route && (solution.step || this.playing)) return
          Object.assign(solution, played)
        } else if (final && !solution.route) solution.failed = true
        else return
        this.render()
      },
    })
    if (!over) this.cancelSearch = cancel
  }
  private get percent() {
    return Math.round(100 * this.progress)
  }
  // Some steps of the search take seconds without a word. Let the bar glide
  // on slowly from each report, so it never looks stuck and never goes back.
  private creep() {
    const bar = document.querySelector<HTMLElement>('.big-solve .progress')
    if (!bar) return
    bar.setAttribute('aria-valuenow', String(this.percent))
    const fill = bar.querySelector('i')!
    const shown = (100 * fill.offsetWidth) / (bar.offsetWidth || 1)
    const from = Math.max(shown, this.percent)
    fill.getAnimations().forEach((a) => a.cancel())
    fill.style.width = `${from}%`
    const ahead = Math.min(97, Math.max(from, this.percent + 35))
    fill.animate(
      [
        { width: `${shown}%`, easing: 'ease-out' },
        { width: `${from}%`, offset: 0.02, easing: 'cubic-bezier(.2,.6,.4,1)' },
        { width: `${Math.max(from, ahead)}%` },
      ],
      { duration: 20_000, fill: 'forwards' },
    )
  }

  private solving() {
    const solution = this.solution!
    const { route, moves, failed, state } = solution
    const done = isSolved(state)
    if (!done && !route && !failed && !this.cancelSearch) {
      this.search()
      // Already answered: that has drawn the screen.
      if (solution.route || solution.failed) return
    }
    const hold = `<p>${t(`Hold it with the ${colorName('U').toLowerCase()} center on top and the ${colorName('F').toLowerCase()} center in front.`, `Halte ihn mit der Mitte ${colorName('U')} oben und der Mitte ${colorName('F')} vorne.`)}</p>`
    const screen = (title: string, under: string, notes = '') => {
      $('main').innerHTML = `<section class="work big-solve">${back('big-review')}
        <h2 ${route ? '' : 'role="status"'}>${title}</h2>${route ? hold : ''}
        <div class="${notes ? 'split' : 'big-alone'}"><div class="pll-view"><div class="stage"><div id="model"></div></div>${under}</div>${notes}</div></section>`
      this.cb.show(solution.states[solution.step] ?? state)
    }
    if (done)
      return screen(
        t('Already solved!', 'Schon gelöst!'),
        `<p>${t('Every side has one color. Nothing to do here.', 'Jede Seite hat eine Farbe. Hier gibt es nichts zu tun.')}</p>${next('cancel', t('Done', 'Fertig'))}`,
      )
    if (failed)
      return screen(
        t('I couldn’t find a solution.', 'Ich habe keine Lösung gefunden.'),
        `<p>${t('Check the sides once more, or let me try again.', 'Prüf die Seiten noch mal oder lass es mich noch mal versuchen.')}</p>
        <div class="row">${btn('big-review', t('Check the sides', 'Seiten prüfen'), 'Pencil', 'primary')}${btn('big-solve', t('Try again', 'Noch mal'), 'RotateCcw')}</div>`,
      )
    if (!route) {
      screen(
        t('Looking for a solution…', 'Ich suche eine Lösung…'),
        `<div class="progress" role="progressbar" aria-label="${t('Search progress', 'Fortschritt der Suche')}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${this.percent}"><i style="width:${this.percent}%"></i></div>
        <p class="muted">${t('A big cube takes a moment.', 'Ein großer Würfel braucht einen Moment.')}</p>`,
      )
      return this.creep()
    }

    const count = (n: number) => (n === 1 ? t('1 move', '1 Zug') : t(`${n} moves`, `${n} Züge`))
    const about = {
      reduce: [
        t('Make it a 3×3', 'Mach einen 3×3 daraus'),
        t('Gather the centers and pair up the edges.', 'Bring die Mitten zusammen und paare die Kanten.'),
      ],
      finish: [
        t('Finish like a 3×3', 'Fertig wie beim 3×3'),
        t('Only the outer layers turn now.', 'Jetzt drehen sich nur noch die äußeren Ebenen.'),
      ],
    }
    let i = 0
    const groups = route.stages
      .filter((stage) => stage.moves.length)
      .map((stage, k, stages) => {
        const first = stages[k - 1]?.kind !== stage.kind
        const total = stages.filter((s) => s.kind === stage.kind).flatMap((s) => s.moves).length
        const [title, text] = about[stage.kind]
        const heading = first ? `<h3>${title} <small>${count(total)}</small></h3><p>${text}</p>` : ''
        const buttons = stage.moves.map(
          (m) => `<button data-action="step-${++i}" aria-label="${t('Move', 'Zug')} ${i}: ${m}">${m}</button>`,
        )
        return `${heading}<div class="pll-notation"><span>${buttons.join('')}</span></div>`
      })
    screen(
      `${t('Your solution:', 'Deine Lösung:')} ${count(moves.length)}`,
      `<div class="row pll-controls">
        ${tool('step-0', t('Reset', 'Zurücksetzen'), 'RotateCcw')}
        ${tool('big-prev', t('Previous move', 'Zug zurück'), 'ArrowLeft')}
        ${btn('big-play', '', undefined, 'primary')}
        ${tool('big-next', t('Next move', 'Nächster Zug'), 'ArrowRight')}
        <button class="tool" data-action="big-rate"></button>
      </div>
      <small class="pll-position"><span></span><b role="status"></b></small>`,
      `<div class="pll-notes">
        ${moves.some((m) => /^[A-Z]w/.test(m)) ? `<p class="big-wide">${t('A small w turns two outer layers together: <b>Rw</b> is the right side and the layer next to it.', 'Ein kleines w dreht zwei äußere Ebenen zusammen: <b>Rw</b> ist die rechte Seite und die Ebene daneben.')}</p>` : ''}
        <div class="big-moves" tabindex="0" role="group" aria-label="${t('All moves', 'Alle Züge')}">${groups.join('')}</div>
      </div>`,
    )
    this.sync()
  }

  // Update the player in place. The cube, the focus and the scrolled list stay.
  private sync() {
    const { step, moves } = this.solution!
    const { playing } = this
    const last = step === moves.length
    const find = (a: string) => $<HTMLButtonElement>(`.big-solve [data-action="${a}"]`)
    find('big-play').innerHTML = icon(playing ? 'Pause' : 'CirclePlay') + (playing ? t('Pause', 'Pause') : t('Play', 'Start'))
    find('big-prev').disabled = playing || !step
    find('big-next').disabled = playing || last
    find('big-rate').textContent = `${this.rate}×`
    find('big-rate').setAttribute('aria-label', `${t('Playback speed', 'Tempo')}: ${this.rate}×`)
    $('.pll-position span').textContent = `${step} / ${moves.length}`
    $('.pll-position b').textContent = last && !playing ? t('Solved!', 'Gelöst!') : ''
    const list = $('.big-moves')
    list
      .querySelectorAll('button')
      .forEach((el, i) => el.setAttribute('aria-current', step === i + 1 ? 'step' : 'false'))
    // Scroll the list, never the page: the cube has to stay in view.
    const current = list.querySelector<HTMLElement>('[aria-current=step]')
    if (!current) list.scrollTop = 0
    else {
      const [box, at] = [list.getBoundingClientRect(), current.getBoundingClientRect()]
      if (at.top < box.top || at.bottom > box.bottom) list.scrollTop += at.top - box.top - (box.height - at.height) / 2
    }
  }

  // Show one turn on the way to a step: the one that leads there, or the next
  // one undone.
  private turnTo(step: number, backward = false) {
    const solution = this.solution!
    const { moves, states } = solution
    const duration = this.pace * 0.85
    solution.step = step
    if (backward) this.cb.show(states[step + 1], { move: inverseOf(moves[step]), duration, steady: true })
    else if (step) this.cb.show(states[step - 1], { move: moves[step - 1], duration, steady: true })
    else this.cb.show(states[0])
    this.sync()
    this.cb.changed()
  }
  private get pace() {
    return 650 / this.rate
  }
  private play = () => {
    const { step, moves } = this.solution!
    this.playing = step < moves.length
    if (!this.playing) return this.sync()
    this.turnTo(step + 1)
    this.timeout = window.setTimeout(this.play, this.pace)
  }

  private player(a: string) {
    const { step, moves } = this.solution!
    if (a === 'big-rate') {
      this.rate = this.rate === 2 ? 0.5 : this.rate * 2
      this.sync()
      return this.cb.changed()
    }
    const playing = this.playing
    this.pause()
    if (a === 'big-play') {
      if (playing) return this.sync()
      if (step === moves.length) this.solution!.step = 0
      return this.play()
    }
    if (a === 'big-next' && step < moves.length) this.turnTo(step + 1)
    if (a === 'big-prev' && step) this.turnTo(step - 1, true)
    if (a.startsWith('step-')) this.turnTo(Number(a.slice(5)))
  }

  action(a: string) {
    if (a === 'cancel') return this.cb.cancel()
    if (a === 'flip') void this.scanner?.camera.flip()
    if (a === 'take') this.scanner?.camera.take()
    if (a === 'review-scan' && this.draft) return this.finish()
    if (a.startsWith('forget-')) {
      this.tracker.forget(a.at(-1)!)
      this.samples = this.tracker.samples
      this.draft = undefined
      this.lastAttempt = ''
      return this.prompt()
    }
    if (a === 'switch-manual') {
      // Start from a solved cube and paint it, side by side.
      this.state = this.solved
      this.centers = undefined
      this.flagged = ''
      this.mode = 'review'
      return this.render()
    }
    if (a === 'big-rescan') {
      this.tracker = new Tracker()
      this.samples = {}
      this.draft = undefined
      this.lastAttempt = ''
      this.nextAttempt = 0
      this.mode = 'scan'
      return this.render()
    }
    if (a === 'big-copy') {
      void navigator.clipboard?.writeText(this.state).then(() => {
        this.copied = true
        // Only the button changes: drawing it all again would turn the cube back.
        if (this.mode === 'review') $('[data-action=big-copy]').outerHTML = this.copyButton()
      })
      return
    }
    if (a.startsWith('big-edit-')) {
      this.face = a.at(-1)!
      this.mode = 'edit'
      return this.render()
    }
    if (a.startsWith('big-paint-')) {
      this.paint = a.at(-1)!
      return this.editor()
    }
    if (a.startsWith('big-cell-')) {
      const i = startOf(this.face, this.count) + Number(a.slice(9))
      this.state = this.state.slice(0, i) + this.paint + this.state.slice(i + 1)
      this.flagged = this.flagged.replace(this.face, '')
      this.copied = false
      return this.editor()
    }
    if (a === 'big-solve') {
      if (this.solution?.state !== this.state || this.solution.failed)
        this.solution = { state: this.state, moves: [], states: [], step: 0 }
      this.mode = 'solve'
      return this.render()
    }
    if (this.mode === 'solve' && this.solution?.route && (a.startsWith('step-') || /^big-(play|prev|next|rate)$/.test(a)))
      return this.player(a)
    if (a === 'big-review') {
      this.cancelSearch?.()
      this.cancelSearch = undefined
      this.mode = 'review'
      return this.render()
    }
  }
}

// Follow a route to the end. One that doesn't solve the cube is no route.
function play(state: string, route: BigRoute) {
  const moves = route.stages.flatMap((stage) => stage.moves)
  try {
    const states = traceBig(state, moves)
    if (isSolved(states.at(-1)!)) return { route, moves, states }
  } catch {
    // A turn this cube doesn't have.
  }
}
