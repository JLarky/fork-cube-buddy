import { faces, side, startOf, type BigAssembly, type Detection, type Engine, type RGB } from './engine'
import { isSolved, traceBig } from './big-moves'
import { countBig, searchBig, solvable, type BigRoute } from './big-search'
import type { CubeOptions } from './cube'
import type { Progress } from './lessons'
import type { Cue } from './lines'
import { COLORS, colorCue, daylight, measuredPalette, missingColor, usePalette } from './palette'
import { FilmScreen, recordButton, type Origin } from './record-big'
import { Scanner, type Advice } from './scanner'
import { mixBig, mixCard, randomTurns, updateMix } from './shuffle'
import { Tracker, centerOf, halfTurn, outline, ring, rotate, type Seen } from './tracker'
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

// A color inside a sentence. German color names are nouns.
const paint = (f: string, start = false) => (start ? colorName(f) : t(colorName(f).toLowerCase(), colorName(f)))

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
  private film?: FilmScreen
  private shuffled?: Origin // recording a cube we have just shuffled
  private samples: Record<string, RGB[]> = {}
  private draft?: BigAssembly
  private flagged = ''
  private state = ''
  private centers?: RGB[]
  private face = 'F'
  private paint = 'U'
  private copied = false
  private manual = false // colors entered by hand, not scanned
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
  ) {
    // Start from a solved cube and paint it, side by side.
    if (manual) this.toReview(this.solved)
  }
  // Review a cube we already know.
  open(state: string, palette?: RGB[]) {
    this.toReview(state)
    this.centers = palette
    this.manual = !palette
    return this
  }
  // Go straight to recording a shuffled cube, and back to where we came from.
  record(turns: string) {
    this.shuffled = { from: 'shuffle', turns }
    this.mode = 'record'
    return this
  }
  private toReview(state: string) {
    this.state = state
    this.centers = undefined
    this.flagged = ''
    this.copied = false
    this.solution = undefined
    this.manual = true
    this.mode = 'review'
  }

  get page() {
    const name = `${this.n}x${this.n}`
    return `${name}/${this.mode === 'solve' ? 'search' : this.mode}`
  }
  private get count() {
    return this.n * this.n
  }
  private get solved() {
    return [...faces].map((f) => f.repeat(this.count)).join('')
  }

  // Copy the result, never the camera. A scanner gets a fresh tracker.
  snapshot() {
    return Object.assign(new BigSetup(this.engine, this.cb, this.n, this.check), {
      mode: this.mode === 'scan' ? 'scan' : this.mode,
      state: this.state,
      centers: this.centers,
      flagged: this.flagged,
      face: this.face,
      paint: this.paint,
      manual: this.manual,
      shuffled: this.shuffled,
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
      this.scanner = new Scanner(this.engine, this.cb.speak, (views, snapshot) => this.observe(views, snapshot), this.n)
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
    let title = t('Turn the whole cube', 'Dreh den ganzen Würfel')
    let hint = t(
      'Show one side at a time, flat to the camera. Turn slowly.',
      'Zeig eine Seite nach der anderen, gerade vor der Kamera. Dreh langsam.',
    )
    let target = ''
    let cues: Cue[] = ['scan']
    const both = this.draft && !this.draft.uncertain ? this.draft.seam : ''
    if (both) {
      // The colors are fine, but the sides fit together in several ways.
      const [a, b] = [...both].map((f) => paint(f))
      target = both[0]
      cues = ['tilt']
      title = t('Show two sides at once', 'Zeig zwei Seiten zugleich')
      const open = this.openSide()
      hint = open ? t(
        `Show the side with the ${paint(open)} center together with any side next to it.`,
        `Zeig die Seite mit der Mitte in ${paint(open)} zusammen mit irgendeiner Seite daneben.`,
      ) : t(
        `Hold your cube like the small one, with the ${a} and ${b} centers in view.`,
        `Halte deinen Würfel wie den kleinen, mit den Mitten in ${a} und ${b} zur Kamera.`,
      )
    } else if (this.draft) {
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
      centers: centers.filter((c): c is RGB => !!c),
      title,
      hint,
      cues,
      target,
      uncertain: this.draft?.uncertain,
      both,
      asked: both && (this.openSide() || both),
      advice: both ? (mirrored) => this.advice(mirrored) : undefined,
      several: !!this.draft && this.draft.alternatives > 1,
      loose: this.draft?.alternatives
        ? this.draft.loose
        : [...faces].filter((_, i) => this.tracker.up[i] === '?').join(''),
    })
  }

  // The only side whose turn is still unknown: any neighbor settles it.
  private openSide() {
    return this.draft?.loose.length === 1 ? this.draft.loose : ''
  }
  // Six sides are read, but some may be turned another way. Seeing one of
  // those next to any neighbor tells; seeing two settled sides doesn't.
  private advice(mirrored: boolean): Advice {
    const { loose, seam } = this.draft!
    const { seen, joined } = this.tracker
    const sides = seen.map((s) => s.face)
    const helps = (a: string, b: string) => ring[a].includes(b) && (loose.includes(a) || loose.includes(b))
    const list = (faces: Iterable<string>) => [...faces].map((f) => paint(f)).join(t(' and ', ' und '))
    if (sides.some((a) => sides.some((b) => helps(a, b))))
      return {
        text: joined
          ? t(`${paint(sides[0], true)} and ${list(sides.slice(1))}! Hold it there…`, `${list(sides)}! Halt ihn so…`)
          : t('Almost! Show both sides equally.', 'Fast! Zeig beide Seiten gleich gut.'),
      }
    const open = this.openSide()
    if (open && sides.includes(open))
      return {
        text: t(
          `I see ${paint(open)}. Now tilt it until a side next to it shows too.`,
          `Ich sehe ${paint(open)}. Kipp ihn, bis auch eine Seite daneben zu sehen ist.`,
        ),
      }
    // The side to add: the other one asked for, or any that helps.
    const need = (a: string) =>
      open ? (helps(a, open) ? open : '') : seam.includes(a) ? seam.replace(a, '') : ([...seam, ...faces].find((b) => helps(a, b)) ?? '')
    const near = seen.filter((s) => need(s.face))
    const from = open
      ? (near.find((s) => this.direction(s, open, mirrored)) ?? near[0])
      : (near.find((s) => seam.includes(s.face)) ?? near[0])
    const wanted = open ? t(`${paint(open)} with a side next to it`, `${paint(open)} mit einer Seite daneben`) : list(seam)
    if (!from)
      return {
        text: sides.length
          ? t(`That’s ${list(sides)}. Now show ${wanted}.`, `Das ist ${list(sides)}. Zeig jetzt ${wanted}.`)
          : t(`Now show ${wanted}.`, `Zeig jetzt ${wanted}.`),
      }
    const next = need(from.face)
    const pair = open ? t(`${paint(open)} too`, `auch ${paint(open)}`) : list([from.face, next])
    const { where = '', edge } = this.direction(from, next, mirrored) ?? {}
    return {
      edge,
      text:
        (sides.length > 1
          ? t(`That’s ${list(sides)}. Now show ${pair}.`, `Das ist ${list(sides)}. Zeig jetzt ${pair}.`)
          : t(`I see ${paint(from.face)}. Now tilt it until ${paint(next)} shows too.`, `Ich sehe ${paint(from.face)}. Kipp ihn, bis auch ${paint(next)} zu sehen ist.`)) +
        (where && ` ${t(`${paint(next, true)} is ${where}.`, `${paint(next)} ist ${where}.`)}`),
    }
  }
  // Where in the picture is the neighbor of a side whose turn is known?
  private direction({ face, d, turns }: Seen, next: string, mirrored: boolean) {
    // A side that looks the same upside down may be read either way.
    if (turns === undefined || this.draft!.loose.includes(face) || halfTurn(this.samples[face])) return
    const i = (ring[face].indexOf(next) + 8 - turns - this.draft!.rotations[faces.indexOf(face)]) % 4
    const corners = outline(d.points, d.outer)
    const edge = [corners[i], corners[(i + 1) % 4]]
    const [x, y] = [0, 1].map((k) => (edge[0][k] + edge[1][k]) / 2 - corners.reduce((sum, p) => sum + p[k] / 4, 0))
    const [small, large] = [Math.abs(x), Math.abs(y)].sort((a, b) => a - b)
    const where =
      small > 0.6 * large
        ? t('at the marked edge', 'an der markierten Kante')
        : Math.abs(y) > Math.abs(x)
          ? y > 0 ? t('at the bottom', 'unten') : t('at the top', 'oben')
          : x > 0 !== mirrored ? t('on the right', 'rechts') : t('on the left', 'links')
    return { where, edge }
  }

  private observe(views: Detection[], snapshot: boolean) {
    views = views.map((d) => ({ ...d, colors: daylight(d.colors) }))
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
    let result: BigAssembly = assemble(ordered.flat(), up)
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
    this.copied = false
    this.manual = false
    this.mode = 'review'
    this.render()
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
      : this.flagged
        ? t('A legal cube. Double-check the marked sides.', 'Ein gültiger Würfel. Prüf die markierten Seiten noch mal.')
        : t('A legal cube. Every piece is where it can be.', 'Ein gültiger Würfel. Jeder Stein passt.')
    const size = `${this.n}×${this.n}`
    const found = problems.length ? -1 : this.place
    const solve: [string, string][] = solvable(this.n) ? [['big-solve', t('Solve it', 'Lösen')]] : []
    const onward = () => {
      if (found >= 0)
        return `<p>${t('I know this one! We can go on from here.', 'Den kenne ich! Hier können wir weitermachen.')}</p>${next('big-go-on', this.check!.shuffling ? t('Keep shuffling', 'Weiter mischen') : t('Keep solving', 'Weitermachen'))}`
      if (this.check?.shuffling) return next('shuffle', t('Shuffle from here', 'Von hier aus mischen'), !!problems.length)
      return solve.map(([action, label]) => next(action, label, !!problems.length)).join('')
    }
    const later = solve.length ? '' : t('Solving a 7×7 is still to come.', 'Lösen kann ich den 7×7 noch nicht.')
    $('main').innerHTML = `<section class="work review big-review">${back('cancel')}${this.randomize()}
      <h2>${t(`Your ${size}`, `Dein ${size}`)}</h2>
      <p class="${problems.length ? 'warning' : 'fine'}" role="status">${problems.length ? icon('Lightbulb', 18) : icon('Check', 18)} ${status}</p>
      ${problems.length || this.check ? '' : mixCard(this.mix(), solve, later)}
      ${problems.length || this.check ? '' : btn('big-learn', this.n === 5 ? t('Learn v2 · Centers', 'Learn v2 · Mitten') : t('Learn v2 · White center', 'Learn v2 · Weiße Mitte'), 'BookOpen', 'link')}
      <div class="split"><div class="big-model">
        <div class="stage"><div id="model"></div><div class="spin">${t('Drag to spin!', 'Dreh mich!')}</div></div>
        ${problems.length || this.check ? onward() : ''}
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
    if (a === 'big-learn') return this.cb.learn(this.state, this.centers)
    if (a === 'big-record') {
      this.mode = 'record'
      return this.render()
    }
    if (a === 'flip') void this.scanner?.camera.flip()
    if (a === 'take') this.scanner?.camera.take()
    if (a === 'review-scan' && this.draft && this.draft.alternatives < 2) return this.finish()
    if (a.startsWith('forget-')) {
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
      this.tracker = newTracker()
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
      if (this.solution?.state !== this.state || this.solution.failed) this.solution = { state: this.state }
      if (this.solution.route) return this.begin()
      // The count has found a way already. There may be a shorter one.
      const { route } = this.counted?.state === this.state ? this.counted : {}
      if (route) this.solution.route = follow(this.state, route)
      this.mode = 'solve'
      return this.render()
    }
    if (a === 'shuffle' && !this.engine.bigProblems(this.state).length) return this.cb.shuffle(this.state, this.centers)
    if (a === 'big-begin' && this.solution?.route) return this.begin()
    if (a === 'big-go-on' && this.place >= 0) return this.cb.jump(this.place)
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
