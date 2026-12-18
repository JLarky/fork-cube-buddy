import { faces, side, startOf, type Assembly, type Detection, type Engine, type RGB } from './engine'
import type { Cue } from './lines'
import { COLORS, colorCue, measuredPalette, missingColor, usePalette } from './palette'
import { Scanner } from './scanner'
import { Tracker, centerOf, ring, rotate } from './tracker'
import { $, back, btn, colorName, dot, grid, icon, next, t } from './ui'

// Scan a 5x5 or 7x7 and check the result. There is no solver or 3D model
// for big cubes yet: the scan ends in a review of all six sides, where any
// tile can be fixed, and the state as text (URFDLB, row by row).

const order = 'FRBLUD'

export type BigCallbacks = {
  changed: () => void
  speak: (cues: Cue[]) => void
  cancel: () => void
}

export class BigSetup {
  private mode: 'scan' | 'review' | 'edit' = 'scan'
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
    })
  }
  dispose() {
    this.scanner?.dispose()
    this.scanner = undefined
  }
  render() {
    this.dispose()
    usePalette(this.centers)
    if (this.mode === 'scan') {
      this.scanner = new Scanner(this.engine, this.cb.speak, (views, snapshot) => this.observe(views, snapshot), this.n)
      this.prompt()
    } else if (this.mode === 'review') this.review()
    else this.editor()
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
    $('main').innerHTML = `<section class="work review big-review">${back('cancel')}
      <h2>${t(`Your ${this.n}×${this.n}`, `Dein ${this.n}×${this.n}`)}</h2>
      <p>${t('Compare each side with your cube. Tap a side to fix a tile.', 'Vergleich jede Seite mit deinem Würfel. Tipp auf eine Seite, um ein Feld zu ändern.')}</p>
      <p class="${problems.length ? 'warning' : 'fine'}" role="status">${problems.length ? icon('Lightbulb', 18) : icon('Check', 18)} ${status}</p>
      <div class="row counts">${counts.map(([c, k]) => `<b>${dot(c)} ${k}/${this.count}</b>`).join('')}</div>
      <div class="faces">${[...order]
        .map(
          (f) =>
            `<button class="${this.flagged.includes(f) ? 'unsure' : ''}" data-action="big-edit-${f}" aria-label="${colorName(f)}">${grid(side(this.state, f))}<span>${colorName(f)} ${icon(this.flagged.includes(f) ? 'RotateCcw' : 'Pencil', 15)}</span></button>`,
        )
        .join('')}</div>
      <div class="row">${btn('big-copy', this.copied ? t('Copied!', 'Kopiert!') : t('Copy as text', 'Als Text kopieren'), this.copied ? 'Check' : 'Copy')}</div>
      <div class="big-state" aria-label="${t('Cube state', 'Würfelzustand')}">${this.state}</div>
      <div class="row extras">${btn('big-rescan', t('Scan again', 'Neu scannen'), 'ScanLine', 'link')}</div></section>`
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
        if (this.mode === 'review') this.review()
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
    if (a === 'big-review') {
      this.mode = 'review'
      return this.render()
    }
  }
}
