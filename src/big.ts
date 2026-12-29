import { SolidSides, filledHint } from './solid'
import { faces, side, startOf, type Assembly, type Detection, type Engine, type RGB } from './engine'
import { isSolved, traceBig } from './big-moves'
import { countBig, searchBig, type BigRoute } from './big-search'
import type { CubeOptions } from './cube'
import type { Progress } from './lessons'
import type { Cue } from './lines'
import { COLORS, colorCue, daylight, difference, measuredPalette, rememberPalette, missingColor, usePalette } from './palette'
import { useChoice, type Choice } from './live-choice'
import { FilmScreen, recordButton, type Origin } from './record-big'
import { planAhead } from './learn/centers'
import type { PairFit } from './pose/pair-fit'
import { clearestPair, looseSides, rivals, type Rival } from './rivals'
import { Scanner, pairPrompt } from './scanner'
import { mixBig, mixCard, randomTurns, updateMix } from './shuffle'
import { Tracker, centerOf, ring, rotate } from './tracker'
import { $, back, btn, colorName, dot, grid, icon, next, rows, t } from './ui'

// Scan a 5x5 or 7x7 and check the result. The scan ends in a review of the
// cube and its six sides, where any tile can be fixed, with the state as text
// (URFDLB, row by row). From there a solution can be found, which is then
// walked through on the same screen as a 3x3's. A check in the middle of one
// scans the cube again to find the place.

const order = 'FRBLUD'

// Shuffle with real turns, not random tiles, so every example is solvable. No
// turn reaches the middle layer, so the centers stay where they are.
const randomCube = (solved: string, n: 5 | 7) => traceBig(solved, randomTurns(n, n === 5 ? 60 : 100)).at(-1)!

// One lucky picture of two sides isn't enough: a wrong edge makes a wrong cube.
const newTracker = () => new Tracker(undefined, 4)

export type BigCallbacks = {
  changed: () => void
  speak: (cues: Cue[]) => void
  cancel: () => void
  show: (state: string, options?: CubeOptions) => void
  begin: (progress: Progress) => void
  learn: (state: string, palette?: RGB[]) => void
  shuffle: (start: string, palette?: RGB[]) => void
  jump: (index: number) => void
  rescan?: (state: string, palette?: RGB[]) => void
}
export type BigCheck = { timeline: string[]; current: number; shuffling: boolean }

// A route belongs to the cube it was found for. Fixing a tile outdates it.
type Solution = { state: string; route?: NonNullable<Progress['route']>; failed?: boolean }

// How many turns the centers and edges take. Without `turns` we don't know yet.
type Count = { state: string; turns?: number | null; route?: BigRoute }

export class BigSetup {
  private mode: 'scan' | 'review' | 'edit' | 'solve' | 'record' = 'scan'
  private tracker = newTracker()
  private scanner?: Scanner
  private solid = new SolidSides()
  private filled = false
  private previousViews: Detection[] = []
  private film?: FilmScreen
  private shuffled?: Origin // recording a cube we have just shuffled
  private samples: Record<string, RGB[]> = {}
  private draft?: Assembly
  private rivals: Rival[] = [] // the cubes that fit, if more than one
  private fitting?: { key: string; all: Rival[]; left?: number; seam?: string }
  private against = new Map<string, { count: number; at: number }>() // pictures that rule a cube out
  private flagged = ''
  private state = ''
  private centers?: RGB[]
  private face = 'F'
  private paint = 'U'
  private copied = false
  private manual = false // colors entered by hand, not scanned
  private live?: Choice // of a new cube
  private photos = false
  private lastAttempt = ''
  private nextAttempt = 0
  private solution?: Solution
  private cancelSearch?: () => void
  private counted?: Count
  private cancelCount?: () => void
  private progress = 0

  constructor(
    private engine: Engine,
    private cb: BigCallbacks,
    readonly n: 5 | 7,
    private check?: BigCheck,
    manual = false,
    private learning = false, // the cube is for the lesson, not the solver
  ) {
    // Start from a solved cube and paint it, side by side.
    if (manual) this.toReview(this.solved)
  }
  // Review a cube we already know.
  open(state: string, palette?: RGB[]) {
    this.toReview(state)
    this.centers = palette
    this.manual = !palette
    this.live = undefined
    return this
  }
  // Go straight to recording a shuffled cube, and back to where we came from.
  record(turns: string, hold: string) {
    this.shuffled = { from: 'shuffle', turns, hold }
    this.mode = 'record'
    return this
  }
  private toReview(state: string) {
    this.filled = false
    this.state = state
    this.centers = undefined
    this.flagged = ''
    this.copied = false
    this.solution = undefined
    this.manual = true
    this.live = { on: false }
    this.mode = 'review'
  }

  get page() {
    const name = `${this.n}x${this.n}`
    return `${this.learning ? 'learn/' : ''}${name}/${this.mode === 'solve' ? 'search' : this.mode}`
  }
  get rescanning() {
    return !!this.cb.rescan
  }
  private get count() {
    return this.n * this.n
  }
  private get solved() {
    return [...faces].map((f) => f.repeat(this.count)).join('')
  }

  // Copy the result, never the camera. A scanner gets a fresh tracker.
  snapshot() {
    // Forward after leaving a recording must not open the mic again.
    if (this.shuffled) return
    return Object.assign(new BigSetup(this.engine, this.cb, this.n, this.check, false, this.learning), {
      mode: this.mode === 'record' ? 'review' : this.mode,
      state: this.state,
      centers: this.centers,
      flagged: this.flagged,
      filled: this.filled,
      face: this.face,
      paint: this.paint,
      manual: this.manual,
      live: this.live,
      solution: this.solution && { ...this.solution },
      counted: this.counted, // shared: the number may come later
    })
  }
  dispose() {
    this.rest()
    this.film?.dispose() // saves a running recording
    this.film = undefined
    this.cancelSearch?.()
    this.cancelSearch = undefined
    this.stopCount()
  }
  private stopCount() {
    this.cancelCount?.()
    this.cancelCount = undefined
  }
  // Stop the camera, but let a search go on.
  private rest() {
    this.scanner?.dispose()
    this.scanner = undefined
  }
  render() {
    this.rest()
    if (this.mode !== 'review') this.stopCount()
    usePalette(this.centers)
    if (this.mode === 'scan') {
      this.scanner = new Scanner(this.engine, this.cb.speak, (views, snapshot, fit) => this.observe(views, snapshot, fit), this.n)
      this.prompt()
    } else if (this.mode === 'review') this.review()
    else if (this.mode === 'edit') this.editor()
    else if (this.mode === 'record') this.filming()
    else this.solving()
    this.cb.changed()
  }

  // Drawing it again, in another language, must not disturb a recording.
  private filming() {
    this.film ??= new FilmScreen(this.n, this.state, this.shuffled ?? { from: this.manual ? 'entered' : 'scan' }, () => {
      this.film?.dispose()
      this.film = undefined
      if (this.shuffled) return this.cb.cancel()
      this.mode = 'review'
      this.render()
    })
    this.film.draw()
    this.cb.show(this.state)
    this.cb.speak([])
  }

  private prompt() {
    const missing = [...order].filter((f) => !this.samples[f])
    const lastColor = missing.length === 1 ? missingColor(this.samples) : undefined
    const middle = centerOf(this.count)
    const centers = [...faces].map((f) => this.samples[f]?.[middle] ?? lastColor)
    usePalette(centers)
    const known = centers.filter((c): c is RGB => !!c)
    if (this.draft?.seam && !this.draft.uncertain)
      return this.scanner?.update(pairPrompt(this.draft, this.tracker, known, false, this.rivals.map(r => r.state)))
    let title = t('Turn the whole cube', 'Dreh den ganzen Würfel')
    let hint = t(
      'Show one side at a time, flat to the camera. Turn slowly.',
      'Zeig eine Seite nach der anderen, gerade vor der Kamera. Dreh langsam.',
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
      const r = this.draft?.alternatives ? this.draft.rotations[i] : ring[f].indexOf(this.tracker.up[i])
      if (display[f] && r > 0) display[f] = rotate(display[f], r)
      // Once the colors add up, draw what each tile is, not how it looked.
      if (this.draft?.alternatives && !this.draft.uncertain.includes(f))
        display[f] = [...this.draft.state.slice(i * this.count, (i + 1) * this.count)].map((c) => this.samples[c][middle])
    }
    this.scanner?.update({
      samples: display,
      centers: known,
      title,
      hint,
      cues,
      target,
      uncertain: this.draft?.uncertain,
      several: !!this.draft && this.draft.alternatives > 1,
      loose: this.draft?.alternatives
        ? this.draft.loose
        : [...faces].filter((_, i) => this.tracker.up[i] === '?').join(''),
    })
  }

  private observe(views: Detection[], snapshot: boolean, fit?: PairFit) {
    if (fit && this.compare(fit)) return this.assemble(true)
    if (!this.check) this.solid.observe(views)
    // Capture can hand us the same camera frame again. A fallback grid
    // needs a second picture agreeing on every tile, even for photos.
    const last = this.previousViews
    this.previousViews = views
    if (views.length === 1 && (views[0].junction || last[0]?.junction)) {
      const face = views[0]
      const repeated = last.some(old => old !== face && [0, 1, 2, 3].some(turns =>
        rotate(old.colors, turns).every((c, k) => difference(c, face.colors[k]) < 12)))
      if (!repeated && face.junction) return
      if (repeated) snapshot = true
    }
    views = views.map((d) => ({ ...d, colors: daylight(d.colors) }))
    this.photos ||= !!this.scanner?.photos
    this.tracker.update(views, snapshot, this.draft?.alternatives === 0)
    const previous = this.samples
    this.samples = this.tracker.samples
    if (Object.keys(this.samples).length < 6) {
      this.draft = undefined
      const complete = !this.check && !this.rescanning && this.solid.complete(this.samples, this.n)
      if (complete) {
        this.samples = complete
        this.filled = true
        this.state = this.solved
        this.flagged = ''
        return this.reviewScan()
      }
      if (snapshot || Object.keys(this.samples).some((f) => !previous[f]) || Object.keys(previous).some((f) => !this.samples[f]))
        this.prompt()
      return
    }
    this.assemble(snapshot)
  }

  // Two pictures in a row have to rule a cube out.
  private compare({ fits, out }: PairFit) {
    const now = performance.now()
    let news = false
    for (const state of fits) this.against.delete(state)
    for (const state of out) {
      const before = this.against.get(state)
      if (before && before.count > 1) continue // already out
      const count = before && now - before.at < 2000 ? before.count + 1 : 1
      this.against.set(state, { count, at: now })
      if (count > 1) news = true
    }
    return news && !!this.rivals.length
  }

  // Leave out the cubes that the pictures ruled out, and ask for the two sides
  // that tell the others apart best.
  private narrow(draft: Assembly): Assembly {
    this.rivals = []
    if (draft.alternatives < 2 || !draft.loose || draft.uncertain) return draft
    const key = draft.state + draft.loose + draft.rotations
    if (this.fitting?.key !== key) this.fitting = { key, all: rivals(this.engine, draft) }
    let left = this.fitting.all.filter(r => !((this.against.get(r.state)?.count ?? 0) > 1))
    if (!left.length) {
      this.against.clear()
      left = this.fitting.all
    }
    if (left.length === 1) return { ...draft, ...left[0], alternatives: 1, loose: '', seam: '' }
    if (!left.length) return draft
    this.rivals = left
    if (this.fitting.left !== left.length) Object.assign(this.fitting, { left: left.length, seam: left.length > 12 ? '' : clearestPair(left.map(r => r.state)) })
    return { ...draft, ...left[0], alternatives: left.length, loose: looseSides(left), seam: this.fitting.seam || draft.seam }
  }

  private assemble(snapshot: boolean) {
    const up = this.tracker.up
    const ordered = [...faces].map((f) => this.samples[f])
    const key = up + ordered.flat(2).map((x) => x >> 3).join(',')
    if (!snapshot && (key === this.lastAttempt || performance.now() < this.nextAttempt)) return
    this.nextAttempt = performance.now() + 400
    this.lastAttempt = key
    const assemble = (samples: RGB[], up: string) => this.engine.assembleBig(samples, this.n, up)
    let result: Assembly = assemble(ordered.flat(), up)
    if (!result.alternatives && up !== '??????') {
      // A poor edge fit must not override unambiguous sticker evidence.
      const unconstrained = assemble(ordered.flat(), '??????')
      if (unconstrained.alternatives) result = unconstrained
    }
    if (!result.alternatives) {
      const alternate = this.tracker.alternateLayout(assemble)
      if (alternate) {
        this.samples = alternate.samples
        result = alternate.result
      }
    }
    this.draft = result = this.narrow(result)
    if (result.alternatives === 1 && !result.uncertain) this.finish()
    else this.prompt()
  }

  private finish() {
    const result = this.draft!
    for (const [i, f] of [...faces].entries()) this.samples[f] = rotate(this.samples[f], result.rotations[i])
    this.state = result.state
    this.flagged = !result.alternatives ? faces : result.uncertain + (result.alternatives > 1 ? result.loose : '')
    this.reviewScan()
  }

  private reviewScan() {
    this.centers = measuredPalette(this.state, this.samples)
    if (this.draft?.alternatives === 1 && !this.draft.uncertain) rememberPalette(this.n, this.centers)
    this.draft = undefined
    this.solution = undefined
    this.copied = false
    this.manual = false
    this.live = { on: !this.photos }
    if (this.cb.rescan && !this.flagged && !this.engine.bigProblems(this.state).length)
      return this.acceptRescan()
    this.mode = 'review'
    this.render()
  }

  private acceptRescan() {
    this.rest()
    this.mode = 'review'
    this.cb.rescan!(this.state, this.centers)
  }

  // The colors are judged at once. How many turns the cube takes comes later.
  private mix() {
    const { state, n } = this
    if (this.counted?.state !== state) {
      this.stopCount()
      this.counted = { state }
    }
    const counted = this.counted!
    if (counted.turns === undefined && !this.cancelCount && !isSolved(state))
      this.cancelCount = countBig(state, n, (turns, route) => {
        this.cancelCount = undefined
        Object.assign(counted, { turns, route })
        updateMix(mixBig(state, n, turns))
      })
    return mixBig(state, n, counted.turns)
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
      : this.filled ? filledHint()
      : this.flagged
        ? t('A legal cube. Double-check the marked sides.', 'Ein gültiger Würfel. Prüf die markierten Seiten noch mal.')
        : t('A legal cube. Every piece is where it can be.', 'Ein gültiger Würfel. Jeder Stein passt.')
    if (this.learning && !problems.length) planAhead(this.state, this.n) // while they look at it
    const size = `${this.n}×${this.n}`
    const found = problems.length ? -1 : this.place
    const solve = t('Solve it', 'Lösen'), use = t('Use this cube', 'Diesen Würfel nehmen')
    const onward = () => {
      if (found >= 0)
        return `<p>${t('I know this one! We can go on from here.', 'Den kenne ich! Hier können wir weitermachen.')}</p>${next('big-go-on', this.check!.shuffling ? t('Keep shuffling', 'Weiter mischen') : t('Keep solving', 'Weitermachen'))}`
      if (this.check?.shuffling) return next('shuffle', t('Shuffle from here', 'Von hier aus mischen'), !!problems.length)
      return next('big-solve', solve, !!problems.length)
    }
    $('main').innerHTML = `<section class="work review big-review">${back('cancel')}${this.randomize()}
      <h2>${t(`Your ${size}`, `Dein ${size}`)}</h2>
      <p class="${problems.length ? 'warning' : 'fine'}" role="status">${problems.length ? icon('Lightbulb', 18) : icon('Check', 18)} ${status}</p>
      ${this.rescanning ? next('big-accept-scan', use, !!problems.length)
        : problems.length || this.check ? (this.learning ? next('big-learn', use, !!problems.length) : '') : mixCard(this.mix(), [this.learning ? ['big-learn', use] : ['big-solve', solve]], '', this.learning)}
      ${problems.length || this.check || this.learning || this.rescanning ? '' : btn('big-learn', t('Learn v2 · Centers', 'Learn v2 · Mitten'), 'BookOpen', 'link')}
      <div class="split"><div class="big-model">
        <div class="stage"><div id="model"></div><div class="spin">${t('Drag to spin!', 'Dreh mich!')}</div></div>
        ${!this.rescanning && !this.learning && (problems.length || this.check) ? onward() : ''}
        ${problems.length || isSolved(this.state) ? '' : recordButton('big-record')}</div>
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
  // Where this cube is in the solve we came from, as near as possible to
  // where the person thought they were. -1 if it is nowhere.
  private get place() {
    const { timeline, current } = this.check ?? { timeline: [], current: 0 }
    return timeline.reduce(
      (best, state, i) =>
        state === this.state && (best < 0 || Math.abs(i - current) < Math.abs(best - current)) ? i : best,
      -1,
    )
  }
  // As on the 3x3, never offered in place of a cube that was just scanned.
  private randomize() {
    return this.manual && !this.check ? btn('randomize', t('Randomize', 'Zufallswürfel'), 'Shuffle', 'link randomize') : ''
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
    $('main').innerHTML = `<section class="work editor big-edit">${back('big-review')}${this.randomize()}
      <h2>${t(`Fix the ${colorName(f).toLowerCase()} side`, `Seite ${colorName(f)} korrigieren`)}</h2>
      <p class="muted">${t(`Hold it with the ${colorName(above).toLowerCase()} center on top. Pick a color, then tap tiles.`, `Halte ihn mit der Mitte ${colorName(above)} oben. Wähl eine Farbe und tipp auf Felder.`)}</p>
      <div class="board big" style="${rows(this.n)}">${cells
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
        solution.route = (route && follow(solution.state, route)) || solution.route
        if (!final) return this.offer()
        if (solution.route) return this.begin()
        solution.failed = true
        this.render()
      },
    })
    if (!over) this.cancelSearch = cancel
  }
  private begin() {
    if (this.live) useChoice(this.live)
    this.cb.begin({
      start: this.state,
      index: 0,
      practice: false,
      palette: this.centers,
      route: this.solution!.route,
    })
  }
  // A first route is ready while the search for a shorter one goes on.
  private offer() {
    const { route } = this.solution!
    const place = document.querySelector('.big-offer')
    if (!route || !place) return
    const n = route.moves.split(' ').length
    place.innerHTML = `<p role="status">${t(`Found one with ${n} turns. Looking for a shorter one…`, `Eine mit ${n} Zügen habe ich. Ich suche noch eine kürzere…`)}</p>
      ${next('big-begin', t('Start now', 'Jetzt starten'))}`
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
    const { failed, state } = solution
    const done = isSolved(state)
    if (!done && !failed && !this.cancelSearch) {
      this.search()
      // Already answered: that has drawn the screen.
      if (!this.cancelSearch) return
    }
    const screen = (title: string, under: string) => {
      $('main').innerHTML = `<section class="work big-solve">${back('big-review')}
        <h2 role="status">${title}</h2>
        <div class="big-alone"><div class="pll-view"><div class="stage"><div id="model"></div></div>${under}</div></div></section>`
      this.cb.show(state)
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
    screen(
      t('Looking for a solution…', 'Ich suche eine Lösung…'),
      `<div class="progress" role="progressbar" aria-label="${t('Search progress', 'Fortschritt der Suche')}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${this.percent}"><i style="width:${this.percent}%"></i></div>
      <div class="big-offer"><p class="muted">${t('A big cube takes a moment.', 'Ein großer Würfel braucht einen Moment.')}</p></div>`,
    )
    this.creep()
    this.offer()
  }

  action(a: string) {
    if (this.film) return this.film.action(a)
    if (a === 'cancel') return this.cb.cancel()
    if (a === 'big-accept-scan' && this.rescanning && !this.engine.bigProblems(this.state).length)
      return this.acceptRescan()
    if (a === 'big-learn') {
      if (this.live) useChoice(this.live)
      return this.cb.learn(this.state, this.centers)
    }
    if (a === 'big-record') {
      this.mode = 'record'
      return this.render()
    }
    if (a === 'flip') void this.scanner?.camera.flip()
    if (a === 'take') this.scanner?.camera.take()
    if (a.startsWith('which-')) {
      // Their pick, but a wrong one is quickly made: the turned sides stay marked.
      const cube = this.rivals.find((r) => r.state === a.slice(6))
      if (cube && this.draft) {
        Object.assign(this.draft, cube)
        this.finish()
      }
      return
    }
    if (a === 'review-scan' && this.draft && this.draft.alternatives < 2) return this.finish()
    if (a.startsWith('forget-')) {
      this.against.clear()
      this.previousViews = []
      this.tracker.forget(a.at(-1)!)
      this.samples = this.tracker.samples
      this.draft = undefined
      this.lastAttempt = ''
      return this.prompt()
    }
    if (a === 'switch-manual') {
      this.toReview(this.solved)
      return this.render()
    }
    if (a === 'randomize') {
      this.toReview(randomCube(this.solved, this.n))
      return this.render()
    }
    if (a === 'big-rescan') {
      this.against.clear()
      this.tracker = newTracker()
      this.solid = new SolidSides()
      this.filled = false
      this.previousViews = []
      this.samples = {}
      this.draft = undefined
      this.lastAttempt = ''
      this.nextAttempt = 0
      this.photos = false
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
      this.filled = false
      const i = startOf(this.face, this.count) + Number(a.slice(9))
      this.state = this.state.slice(0, i) + this.paint + this.state.slice(i + 1)
      this.flagged = this.flagged.replace(this.face, '')
      this.copied = false
      return this.editor()
    }
    if (a === 'big-solve') {
      if (this.solution?.state !== this.state || this.solution.failed) this.solution = { state: this.state }
      if (this.solution.route) return this.begin()
      // The count has found a way already. There may be a shorter one.
      const { route } = this.counted?.state === this.state ? this.counted : {}
      if (route) this.solution.route = follow(this.state, route)
      this.mode = 'solve'
      return this.render()
    }
    if (a === 'shuffle' && !this.engine.bigProblems(this.state).length) {
      if (this.live) useChoice(this.live)
      return this.cb.shuffle(this.state, this.centers)
    }
    if (a === 'big-begin' && this.solution?.route) return this.begin()
    if (a === 'big-go-on' && this.place >= 0) {
      if (this.live?.on) useChoice(this.live)
      return this.cb.jump(this.place)
    }
    if (a === 'big-review') {
      this.cancelSearch?.()
      this.cancelSearch = undefined
      this.mode = 'review'
      return this.render()
    }
  }
}

// Follow a route to the end. One that doesn't solve the cube is no route.
function follow(state: string, { stages }: BigRoute): Solution['route'] {
  const moves = stages.flatMap((stage) => stage.moves)
  const split = stages.filter((stage) => stage.kind === 'reduce').flatMap((stage) => stage.moves).length
  try {
    const target = traceBig(state, moves).at(-1)!
    if (isSolved(target)) return { moves: moves.join(' '), target, split }
  } catch {
    // A turn this cube doesn't have.
  }
}
