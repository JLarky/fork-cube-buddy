import { SolidSides, filledHint } from './solid'
import { lines, type Cue } from './lines'
import { Scanner, pairPrompt } from './scanner'
import { Tracker, rotate, ring, type Tracked } from './tracker'
import { faces, solved, side, startOf, type Assembly, type Detection, type Engine, type RGB } from './engine'
import { matchingStep, rotatedFace } from './recovery'
import { COLORS, colorCue, difference, measuredPalette, missingColor, painted, usePalette } from './palette'
import { useChoice, type Choice } from './live-choice'
import { search } from './search'
import { mix3, mixCard, randomTurns } from './shuffle'
import { $, back, btn, colorName, dot, grid, icon, next, t, tool } from './ui'

export const order = 'FRBLUD'
const above = (f: string) => (f === 'U' ? 'B' : f === 'D' ? 'F' : 'U')
export const blank = [...faces].map((f) => `????${f}????`).join('')
const randomize = () => btn('randomize', t('Randomize', 'Zufallswürfel'), 'Shuffle', 'link randomize')

// Shuffle with real turns, not random stickers, so every example is solvable.
export const randomCube = (engine: Engine) => engine.apply(solved, randomTurns(3, 25).join(' '))

const steps = (n: number) =>
  `<div class="steps">${[...order].map((c, i) => `<i class="${i === n ? 'current' : ''}" style="--c:${COLORS[c]}">${i < n ? icon('Check', 16) : ''}</i>`).join('')}</div>`
const center = (f: string) => `${colorName(f)} ${t('in the middle', 'in der Mitte')}`
const top = (f: string) => `${colorName(above(f))} ${t('on top', 'oben')}`
const orientation = (f: string) =>
  `<div class="orientation"><div>${dot(f)}${center(f)}</div><div>${dot(above(f))}${top(f)}</div></div>`

export type SetupCallbacks = {
  changed: () => void
  speak: (cues: Cue[]) => void
  cancel: () => void
  begin: (state: string, palette: RGB[] | undefined, action: 'solve' | 'fast' | 'accept' | 'patterns' | 'shuffle') => void
  jump: (index: number, palette?: RGB[]) => void
  captured?: () => void // the scanner learned something about a side
}

type Painting = { state: string; face: string; paint: string; history: string[] }
// Everything entered so far, as plain values that survive a reload.
export type Draft = Painting & {
  source: string
  mode: 'scan' | 'paint' | 'review'
  editing: boolean
  beforeRandom?: Painting
  samples: Record<string, RGB[]>
  centers?: RGB[]
  retaking: boolean
  lowConfidence: boolean
  filled?: boolean
  tracker?: Tracked
  ofCube?: boolean // Learn v2: the cube of the lesson, as it was at the start
  camera?: boolean // was it scanned with the camera? Unknown for a cube we already had
}

export class Setup {
  private mode: Draft['mode']
  private face = 'F'
  private state = blank
  private editing = false
  private paint = 'F'
  private history: string[] = []
  private beforeRandom?: Painting
  private scanner?: Scanner
  private tracker = new Tracker()
  private draft?: Assembly
  private lastAttempt = ''
  private nextAttempt = 0
  private samples: Record<string, RGB[]> = {}
  private centers?: RGB[]
  private retaking = false
  private lowConfidence = false
  private filled?: boolean
  private solid?: SolidSides
  private live?: Choice // of a new cube
  private photos = false
  private solution?: { state: string; turns: number | null } // null if none was found
  private cancelSearch?: () => void

  constructor(
    private engine: Engine,
    private cb: SetupCallbacks,
    private source: string,
    private check?: {
      timeline: string[]
      current: number
      preparing: boolean
      trying: boolean
      shuffling: boolean
      palette?: RGB[]
    },
    private preferFast = false,
    private pll?: string,
    private use?: string, // what to do with the cube, instead of solving it
    private noShuffle = false, // the cube in their hands has been turned since
  ) {
    this.mode = source === 'manual' ? 'paint' : 'scan'
    if (use && !noShuffle && !check && source === 'scan') this.solid = new SolidSides()
    if (source === 'manual') this.live = { on: false }
    if (check?.palette) this.tracker = new Tracker(check.palette)
  }
  get page() {
    if (this.mode !== 'paint') return this.mode
    if (this.editing) return 'edit'
    const index = order.indexOf(this.face)
    return index ? `colors/${index + 1}` : 'colors'
  }
  // Copy the draft, never the active camera, worker or DOM. Captured
  // samples are values, not pictures. A scanner gets a fresh tracker.
  snapshot() {
    return Object.assign(new Setup(this.engine, this.cb, this.source, this.check, this.preferFast, this.pll, this.use, this.noShuffle), {
      mode: this.mode,
      face: this.face,
      state: this.state,
      paint: this.paint,
      editing: this.editing,
      history: [...this.history],
      beforeRandom: this.beforeRandom,
      samples: { ...this.samples },
      centers: this.centers,
      lowConfidence: this.lowConfidence,
      filled: this.filled,
      retaking: this.retaking,
      solution: this.solution,
      live: this.live,
      photos: this.photos,
    })
  }
  save(): Draft {
    const { source, mode, face, state, paint, editing, history, beforeRandom } = this
    const { samples, centers, lowConfidence, retaking } = this
    const scanning = mode === 'scan' && !retaking
    return {
      ...{ source, mode, face, state, paint, editing, history, beforeRandom },
      ...{ samples, centers, lowConfidence, retaking },
      filled: this.filled,
      tracker: scanning ? this.tracker.save() : undefined,
      camera: this.live?.on ?? (this.photos ? false : undefined),
    }
  }
  restore({ tracker, history, samples, camera, ...draft }: Draft) {
    this.live = camera === undefined || draft.mode === 'scan' && !draft.retaking ? undefined : { on: camera }
    this.photos = camera === false
    Object.assign(this, draft, { history: [...history], samples: { ...samples } })
    this.tracker = new Tracker(draft.retaking ? draft.centers : undefined)
    if (!tracker) return
    // Saved medians cannot prove that every raw tile was clear.
    if (tracker.frame) this.solid = undefined
    this.tracker.restore(tracker)
    this.samples = this.tracker.samples
  }
  // Review a cube we already know.
  open(state: string, centers?: RGB[]) {
    Object.assign(this, { mode: 'review', state, centers, live: undefined })
    return this
  }
  dispose() {
    this.scanner?.dispose()
    this.scanner = undefined
    this.stopSearch()
  }
  private stopSearch() {
    this.cancelSearch?.()
    this.cancelSearch = undefined
  }
  render() {
    this.dispose()
    usePalette(this.centers ?? this.check?.palette)
    if (this.mode === 'scan') {
      this.scanner = new Scanner(this.engine, this.cb.speak, (views, snapshot) =>
        this.observe(views, snapshot),
      )
      // A restored scan may have all six sides, and still be unsure.
      if (!this.draft && Object.keys(this.tracker.samples).length === 6) this.assemble(true)
      else this.prompt()
      if (this.mode !== 'scan') return
      this.cb.changed()
    }
    if (this.mode === 'paint') this.editor()
    if (this.mode === 'review') this.review()
  }
  private prompt() {
    const missing = [...order].filter((f) => !this.samples[f])
    const retaking = this.retaking
    const lastColor = !retaking && missing.length === 1 ? missingColor(this.samples) : undefined
    const centers = [...faces].map((f, i) => this.samples[f]?.[4] ?? this.check?.palette?.[i] ?? lastColor)
    if (!retaking) usePalette(centers)
    const known = centers.filter((c): c is RGB => !!c)
    if (this.draft?.seam) return this.scanner?.update(pairPrompt(this.draft, this.tracker, known, retaking))
    let title = t('Turn the whole cube', 'Dreh den ganzen Würfel')
    let hint = t(
      'Start on any side. Turn slowly and I’ll take the pictures.',
      'Fang an, wo du magst. Dreh langsam, ich mache die Fotos.',
    )
    let target = ''
    let cues: Cue[] = ['scan']
    if (retaking) {
      target = this.face
      cues = [colorCue('center', target), 'retake']
      title = center(target)
      hint = t('Show me this side. Either way up works!', 'Zeig mir diese Seite. Egal, was oben ist!')
    } else if (this.draft) {
      target = this.draft.uncertain[0]
      cues = ['retry']
      title = t('One more look', 'Noch ein Blick')
      hint = t(
        'Show the marked sides again. Keep the colors clear.',
        'Zeig die markierten Seiten noch mal. Lass die Farben frei.',
      )
    } else if (missing.length <= 2) {
      target = missing[0]
      title =
        missing.length === 1
          ? t('One side left!', 'Noch eine Seite!')
          : t('Two sides left!', 'Noch zwei Seiten!')
      cues = [
        missing.length === 1 ? 'oneLeft' : 'twoLeft',
        this.check?.palette || lastColor ? colorCue('center', target) : 'newColor',
      ]
      const colors = missing.map(colorName).join(t(' or ', ' oder '))
      hint =
        this.check?.palette || lastColor
          ? t(`Show me a center: ${colors}.`, `Zeig mir die Mitte in ${colors}.`)
          : t('Show me a new color in the middle.', 'Zeig mir eine neue Farbe in der Mitte.')
    } else if (missing.length < 6) {
      cues = ['keepTurning']
      hint = t(
        'Keep turning slowly. You can show two sides at once!',
        'Dreh langsam weiter. Du kannst zwei Seiten auf einmal zeigen!',
      )
    }
    const display = { ...this.samples }
    if (retaking) delete display[this.face]
    for (const [i, f] of [...faces].entries()) {
      const r = ring[f].indexOf(this.tracker.up[i])
      if (display[f] && r > 0 && !retaking) display[f] = rotate(display[f], r)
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
      retaking,
    })
  }
  private observe(views: Detection[], snapshot: boolean) {
    this.photos ||= !!this.scanner?.photos
    if (!this.retaking) this.solid?.observe(views)
    this.tracker.update(views, snapshot, !!this.draft?.uncertain)
    const tracked = this.tracker.samples
    if (this.retaking) {
      if (!tracked[this.face]) return
    } else {
      const previous = this.samples
      this.samples = tracked
      const complete = this.solid?.complete(tracked, 3)
      if (complete) {
        this.filled = true
        this.state = solved
        this.samples = complete
        return this.reviewScan()
      }
      if (Object.keys(tracked).length < 6) {
        this.draft = undefined
        if (
          snapshot ||
          Object.keys(tracked).some((f) => !previous[f]) ||
          Object.keys(previous).some((f) => !tracked[f])
        )
          this.prompt()
        this.cb.captured?.()
        return
      }
    }
    this.assemble(snapshot)
    if (this.mode === 'scan') this.cb.captured?.()
  }
  private assemble(snapshot: boolean) {
    // Match all six pictures at once. The initial solution can be ambiguous
    // (especially a nearly solved cube). Keep collecting shared edges then.
    // A retaken side has to fit the cube on screen, which may have been
    // corrected by hand. Until it does, keep the old picture.
    const { retaking, face } = this
    let samples = retaking
      ? { ...painted(this.state, this.centers!), [face]: this.tracker.samples[face] }
      : this.samples
    const anyWay = [...faces].map((f) => (retaking && f !== face ? ring[f][0] : '?')).join('')
    const up = retaking ? anyWay.replace('?', this.tracker.up[faces.indexOf(face)]) : this.tracker.up
    const ordered = [...faces].map((f) => samples[f])
    const key =
      up +
      ordered
        .flat(2)
        .map((x) => x >> 3)
        .join(',')
    // A single frame may be the only one showing the requested edge.
    const newEdge = this.draft?.seam && !this.lastAttempt.startsWith(up)
    if (!snapshot && !newEdge && (key === this.lastAttempt || performance.now() < this.nextAttempt)) return
    this.nextAttempt = performance.now() + 360
    this.lastAttempt = key
    let result = this.engine.assemble(ordered.flat(), up)
    if (!result.alternatives && up !== anyWay) {
      // A poor edge fit must not override unambiguous sticker evidence.
      const unconstrained = this.engine.assemble(ordered.flat(), anyWay)
      if (unconstrained.alternatives) result = unconstrained
    }
    if (!result.alternatives && !retaking) {
      const alternate = this.tracker.alternateLayout(this.engine.assemble)
      if (alternate) {
        samples = this.samples = alternate.samples
        result = alternate.result
      }
    }
    this.draft = result
    // One side can't clear up doubts about the others: check those by eye.
    if (result.alternatives !== 1 && !(retaking && !result.seam)) return this.prompt()
    this.samples = samples
    this.finishScan()
  }
  private finishScan() {
    const result = this.draft!
    for (const [i, face] of [...faces].entries()) {
      this.samples[face] = rotate(this.samples[face], result.rotations[i])
    }
    if (this.retaking) {
      const i = startOf(this.face)
      this.state = this.state.slice(0, i) + side(result.state, this.face) + this.state.slice(i + 9)
    } else this.state = result.state
    this.filled = undefined
    this.lowConfidence = result.alternatives !== 1
    this.reviewScan()
  }
  private reviewScan() {
    this.centers = measuredPalette(this.state, this.samples)
    if (!this.retaking) this.live = { on: !this.photos }
    this.draft = undefined
    this.retaking = false
    this.mode = 'review'
    this.render()
  }
  private matchedStep() {
    if (this.check) return matchingStep(this.check.timeline, this.check.current, this.state)
  }
  private checkMessage(): { title: string; hint: string; action: string; cue: Cue } | undefined {
    if (!this.check) return
    const { current, timeline } = this.check
    const step = this.matchedStep()
    if (this.check.preparing && step === undefined)
      return {
        cue: 'mixScan',
        title: t('Let’s set it up', 'Wir bereiten den Würfel vor'),
        hint: t(...lines.mixScan),
        action: t('Show me', 'Zeig’s mir'),
      }
    if (this.check.preparing && step === timeline.length - 1)
      return {
        cue: 'mixReady',
        title: t('Ready!', 'Bereit!'),
        hint: t(...lines.mixReady),
        action: t('Try it', 'Los geht’s'),
      }
    if (step === undefined)
      return {
        cue: 'replan',
        title: t('Let’s try a new plan', 'Wir machen einen neuen Plan'),
        hint: t(
          'Your cube looks different. If the colors are right, I’ll show you what to do next.',
          'Dein Würfel sieht anders aus. Wenn die Farben stimmen, zeige ich dir, wie es weitergeht.',
        ),
        action: t('Make a new plan', 'Neuer Plan'),
      }
    if (step === timeline.length - 1)
      return {
        cue: this.check.shuffling ? 'mixReady' : this.state === solved ? 'done' : 'patternDone',
        title: this.check.shuffling ? t('Well mixed!', 'Gut gemischt!') : t('You solved it!', 'Geschafft!'),
        hint:
          this.check.shuffling
            ? t('That was the last turn.', 'Das war der letzte Zug.')
            : this.state === solved
            ? t('All six sides are one color each.', 'Jede Seite hat nur noch eine Farbe.')
            : t('Your pattern matches!', 'Dein Muster stimmt!'),
        action: t('Finish', 'Fertig'),
      }
    if (this.check.trying)
      return {
        cue: 'keepTrying',
        title: t('Keep going!', 'Weiter so!'),
        hint: t(...lines.keepTrying),
        action: t('Try it', 'Los geht’s'),
      }
    const title =
      step === current
        ? t('That matches!', 'Das passt!')
        : step === current + 1
          ? t('You did that turn!', 'Die Drehung stimmt!')
          : t('I found your step!', 'Ich habe deinen Schritt gefunden!')
    return {
      cue: step === current ? 'matched' : step === current + 1 ? 'advanced' : 'jumped',
      title,
      hint:
        step === current
          ? t('Your cube is ready for the turn on screen.', 'Jetzt kannst du die gezeigte Drehung machen.')
          : t(
              'All six sides match. Let’s keep going from here!',
              'Alle sechs Seiten stimmen. Von hier aus geht’s weiter!',
            ),
      action: t('Continue', 'Weiter'),
    }
  }
  private editor() {
    const f = this.face
    const title = t('Copy this side', 'Male diese Seite nach')
    $('main').innerHTML = `<section class="work editor">${back('paint-back')}
      ${!this.editing && this.source === 'manual' ? randomize() : ''}
      ${this.editing ? '' : steps(order.indexOf(f))}<h2>${title}</h2>${orientation(f)}
      <div class="board"></div><div class="row palette"></div>
      <div class="row paint-tools">${tool('undo', t('Undo', 'Rückgängig'), 'Undo2')}
      ${tool('fill', t('Fill empty squares', 'Leere Felder füllen'), 'PaintBucket')}${tool('roll', t('Rotate picture', 'Bild drehen'), 'RotateCcw')}
      ${next('paint-next', this.editing ? t('Done', 'Fertig') : t('Next', 'Weiter'))}</div>
      ${this.samples[f] && this.editing ? btn('retake', t('Scan this side again', 'Diese Seite neu scannen'), 'Camera', 'link') : ''}
      <p class="muted">${t('Pick a color, then tap a square. The center stays put.', 'Wähle eine Farbe und tippe auf ein Feld. Die Mitte bleibt fest.')}</p></section>`
    this.drawBoard()
    this.cb.speak([colorCue('center', f), colorCue('top', above(f)), 'paint'])
  }
  private drawBoard() {
    this.cb.changed()
    const s = side(this.state, this.face)
    $('.board').innerHTML = [...s]
      .map(
        (c, i) =>
          `<button data-action="square-${i}" aria-label="${i + 1}: ${colorName(c) || t('Empty', 'Leer')}" ${i === 4 ? 'disabled' : ''} style="--c:${COLORS[c]}">${i === 4 ? icon('LockKeyhole', 20) : ''}</button>`,
      )
      .join('')
    $('.palette').innerHTML = [...order]
      .map(
        (c) =>
          `<button data-action="paint-${c}" aria-label="${colorName(c)}" aria-pressed="${this.paint === c}" style="--c:${COLORS[c]}">${c === this.paint ? icon('Check') : ''}</button>`,
      )
      .join('')
    $<HTMLButtonElement>('[data-action=paint-next]').disabled = s.includes('?')
    $<HTMLButtonElement>('[data-action=undo]').disabled = !this.history.length
  }
  // The length of the solution tells how mixed the cube is. The card is there
  // at once, and the grade follows.
  private mixCard(solve: [string, string][]) {
    const { state } = this
    const card = () => {
      const { turns } = this.solution!
      return mixCard(turns === null ? null : mix3(turns), solve, '', !!this.use)
    }
    if (state === solved) this.solution = { state, turns: 0 }
    if (this.solution?.state === state) return card()
    this.cancelSearch = search(state, solved, (route) => {
      this.cancelSearch = undefined
      this.solution = { state, turns: route && route.moves.split(' ').length }
      const place = document.querySelector('.mix-card')
      if (place) place.outerHTML = card()
    })
    return mixCard(undefined, solve, '', !!this.use)
  }
  private review() {
    this.stopSearch()
    this.cb.changed()
    const valid = this.engine.valid(this.state)
    const counts = [...faces]
      .map((c) => [c, [...this.state].filter((v) => v === c).length] as const)
      .filter(([, n]) => n !== 9)
    const fix = !valid && !counts.length && rotatedFace(this.engine, this.state)
    const result = valid ? this.checkMessage() : undefined
    let title = t('Let’s check the colors', 'Prüfen wir die Farben')
    let hint: string
    let cues: Cue[]
    if (valid) {
      title = t('Is this your cube?', 'Ist das dein Würfel?')
      if (this.beforeRandom) {
        title = t('A random cube', 'Ein Zufallswürfel')
        hint = this.pll || this.use
          ? t('Start from here or shuffle again.', 'Starte hier oder mische noch mal.')
          : t('Try solving this one or shuffle again.', 'Löse diesen Würfel oder mische noch mal.')
        cues = []
      } else if (this.filled) {
        cues = ['review']
        hint = filledHint()
      } else if (this.lowConfidence) {
        cues = ['unsure']
        hint = t(
          'I’m not sure about these pictures. Check the colors and which way up each side goes.',
          'Ich bin bei den Bildern nicht sicher. Prüfe die Farben und was auf jeder Seite oben ist.',
        )
      } else {
        cues = [result?.cue ?? 'review']
        title = result?.title ?? title
        hint =
          result?.hint ?? t('Tap a side to fix its colors.', 'Tippe auf eine Seite, um Farben zu ändern.')
      }
    } else if (fix) {
      cues = [colorCue('center', fix.face), 'rotated']
      hint = t(
        `The side with the ${colorName(fix.face).toLowerCase()} center looks turned. Try rotating its picture.`,
        `Die Seite mit der Mitte in ${colorName(fix.face)} sieht verdreht aus. Dreh das Bild einmal.`,
      )
    } else if (counts.length) {
      cues = ['counts']
      hint = t(
        'We need 9 of each color. Tap a side to fix it.',
        'Wir brauchen jede Farbe 9 Mal. Tippe auf eine Seite zum Ändern.',
      )
    } else {
      cues = ['invalid']
      hint = t(
        'These pieces don’t fit together yet. Check the colors and which edge was on top.',
        'Diese Steine passen noch nicht zusammen. Prüfe die Farben und welche Kante oben war.',
      )
    }
    const picking = this.source === 'patterns-scan'
    const alternatives = valid && !this.check && !picking && !this.pll && !this.noShuffle
    const fast = (this.preferFast || this.pll) && !this.check
    const quick = this.pll
      ? t(`Set up ${this.pll}`, `${this.pll} aufbauen`)
      : t('Fast solve', 'Schnell lösen')
    const teach = t('Teach me', 'Zeig’s mir')
    const primary = picking
      ? next('patterns', t('Pick a pattern', 'Muster wählen'), !valid)
      : fast
        ? next('fast', quick, !valid)
        : next(this.check || this.use ? 'accept' : 'solve', this.use ?? result?.action ?? teach, !valid)
    const solves: [string, string][] = this.use ? [['accept', this.use]] : [['solve', teach], ['fast', quick]]
    const card = alternatives ? this.mixCard(fast ? solves : solves.reverse()) : ''
    $('main').innerHTML =
      `<section class="work review">${back('review-back')}${this.beforeRandom ? randomize() : ''}<h2>${title}</h2>
      <p>${hint}</p>${fix ? btn('rotate', t('Rotate picture', 'Bild drehen'), 'RotateCcw') : ''}${card}<div class="row counts">${counts.map(([c, n]) => `<b>${dot(c)} ${n}/9</b>`).join('')}</div>
      <div class="faces">${[...order].map((f) => `<button data-action="edit-${f}" aria-label="${colorName(f)}">${grid(side(this.state, f))}<span>${colorName(f)} ${icon('Pencil', 15)}</span></button>`).join('')}</div>
      ${card ? '' : `<div class="row">${primary}</div>`}
      <div class="row extras">${alternatives && !this.use ? btn('patterns', t('Patterns', 'Muster'), 'Puzzle', 'link') : ''}${btn(picking ? 'patterns-scan' : this.check ? 'check' : 'scan', t('Scan again', 'Neu scannen'), 'ScanLine', 'link')}</div></section>`
    this.cb.speak(cues)
  }
  action(a: string) {
    if (a === 'rotate') {
      const fix = rotatedFace(this.engine, this.state)
      if (fix) {
        this.state = fix.fixed
        this.review()
      }
      return
    }
    if (a === 'review-scan' && this.draft && this.draft.alternatives < 2) {
      this.finishScan()
      return
    }
    if (a.startsWith('forget-')) {
      this.tracker.forget(a.at(-1)!)
      this.samples = this.tracker.samples
      this.draft = undefined
      this.lastAttempt = ''
      this.prompt()
      this.cb.captured?.()
      return
    }
    if (a === 'retake') {
      this.tracker = new Tracker(this.centers)
      this.lastAttempt = ''
      this.nextAttempt = 0
      this.retaking = true
      this.mode = 'scan'
      this.render()
      return
    }
    if (a === 'cancel' && this.retaking) {
      this.draft = undefined
      this.retaking = false
      this.mode = 'paint'
      this.render()
      return
    }
    if (a === 'cancel') return this.cb.cancel()
    if (a === 'flip') void this.scanner?.camera.flip()
    if (a === 'take') this.scanner?.camera.take()
    if (a === 'switch-manual') {
      // Only prefill colors for which we actually saw a matching center.
      const closest = (rgb: RGB) => {
        let best = 15,
          label = '?'
        for (const [f, samples] of Object.entries(this.samples)) {
          const d = difference(rgb, samples[4])
          if (d < best) {
            best = d
            label = f
          }
        }
        return label
      }
      for (const [f, samples] of Object.entries(this.samples)) {
        const i = startOf(f)
        this.state =
          this.state.slice(0, i) +
          rotate(samples, ring[f].indexOf(this.tracker.up[faces.indexOf(f)]))
            .map((c, k) => (k === 4 ? f : closest(c)))
            .join('') +
          this.state.slice(i + 9)
      }
      this.centers = undefined
      this.samples = {}
      this.live = { on: false }
      this.face = 'F'
      this.mode = 'paint'
      this.render()
    }
    if (a === 'randomize') {
      const { state, face, paint, history } = this
      this.beforeRandom ??= { state, face, paint, history }
      this.state = randomCube(this.engine)
      this.live = { on: false }
      this.mode = 'review'
      return this.render()
    }
    if (a === 'review-back' && this.beforeRandom) {
      Object.assign(this, this.beforeRandom)
      this.beforeRandom = undefined
      this.editing = false
      this.mode = 'paint'
      return this.render()
    }
    if (a === 'review-back' && this.centers) return this.cb.cancel()
    if (a.startsWith('edit-') || a === 'review-back') {
      this.editing = a.startsWith('edit-')
      this.face = this.editing ? a.at(-1)! : 'D'
      this.history = []
      this.paint = this.face
      this.mode = 'paint'
      this.render()
    }
    if (a === 'paint-next' || a === 'paint-back') {
      const index = order.indexOf(this.face) + (a === 'paint-next' ? 1 : -1)
      if (this.editing || index === 6) this.mode = 'review'
      else if (index < 0) return this.cb.cancel()
      else {
        this.face = order[index]
        this.paint = this.face
      }
      if (a === 'paint-back' && this.editing && this.history.length) this.state = this.history[0]
      this.history = []
      this.render()
    } else if (a.startsWith('paint-')) {
      this.paint = a.at(-1)!
      this.drawBoard()
    } else if (a.startsWith('square-') || a === 'fill') {
      this.filled = undefined
      this.history.push(this.state)
      const i = startOf(this.face)
      const value = [...side(this.state, this.face)]
        .map((c, k) => ((a === 'fill' ? c === '?' : k === Number(a.at(-1))) ? this.paint : c))
        .join('')
      this.state = this.state.slice(0, i) + value + this.state.slice(i + 9)
      this.drawBoard()
    } else if (a === 'roll') {
      this.history.push(this.state)
      const i = startOf(this.face)
      this.state =
        this.state.slice(0, i) +
        rotate([...side(this.state, this.face)], 3).join('') +
        this.state.slice(i + 9)
      this.drawBoard()
    } else if (a === 'undo') {
      this.state = this.history.pop() ?? this.state
      this.drawBoard()
    }
    if (a === 'solve' || a === 'accept' || a === 'fast' || a === 'patterns' || a === 'shuffle') {
      if (a === 'shuffle' && (this.noShuffle || !this.engine.valid(this.state))) return
      this.stopSearch()
      const step = this.matchedStep()
      if (step !== undefined) {
        if (this.live?.on) useChoice(this.live)
        return this.cb.jump(step, this.centers)
      }
      if (this.live) useChoice(this.live)
      this.cb.begin(this.state, this.check?.palette ?? this.centers, a)
    }
  }
}
