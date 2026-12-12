import { Scanner } from './scanner'
import { Tracker, rotate, ring } from './tracker'
import { faces, side, startOf, type Assembly, type Detection, type Engine, type RGB } from './engine'
import { candidates, guess, nextFace, rotatedFace, type Candidate } from './recovery'
import { COLORS } from './cube'
import { $, back, btn, colorName, dot, grid, icon, next, t, tool } from './ui'

const order = 'FRBLUD'
const above = (f: string) => (f === 'U' ? 'B' : f === 'D' ? 'F' : 'U')
const blank = [...faces].map((f) => `????${f}????`).join('')
const steps = (n: number) =>
  `<div class="steps">${[...order].map((c, i) => `<i class="${i === n ? 'current' : ''}" style="--c:${COLORS[c]}">${i < n ? icon('Check', 16) : ''}</i>`).join('')}</div>`
const center = (f: string) => `${colorName(f)} ${t('in the middle', 'in der Mitte')}`
const top = (f: string) => `${colorName(above(f))} ${t('on top', 'oben')}`
const orientation = (f: string) =>
  `<div class="orientation"><div>${dot(f)}${center(f)}</div><div>${dot(above(f))}${top(f)}</div></div>`

type SetupCallbacks = {
  speak: (text: string) => void
  cancel: () => void
  begin: (state: string, centers?: RGB[]) => void
  jump: (index: number) => void
}

export class Setup {
  private mode: 'scan' | 'paint' | 'review' | 'match'
  private face = 'F'
  private state = blank
  private editing = false
  private paint = 'F'
  private history: string[] = []
  private scanner?: Scanner
  private tracker = new Tracker()
  private draft?: Assembly
  private lastAttempt = ''
  private nextAttempt = 0
  private samples: Record<string, RGB[]> = {}
  private centers?: RGB[]
  private possible?: Candidate[]
  private seen = ''
  private sameStep = -1
  private manualNotice = false
  private retaking = false
  private lowConfidence = false

  constructor(
    private engine: Engine,
    private cb: SetupCallbacks,
    manual: boolean,
    check?: { timeline: string[]; current: number; centers?: RGB[] },
  ) {
    this.mode = manual ? 'paint' : 'scan'
    if (check) {
      this.sameStep = check.current
      this.centers = check.centers
      this.tracker = new Tracker(this.centers)
      this.possible = candidates(engine, check.timeline, check.current)
      this.face = nextFace(this.possible, '')
    }
  }
  dispose() {
    this.scanner?.dispose()
    this.scanner = undefined
  }
  render() {
    this.dispose()
    if (this.mode === 'scan') {
      this.scanner = new Scanner(this.engine, this.cb.speak, (views, snapshot) =>
        this.observe(views, snapshot),
      )
      this.prompt()
    }
    if (this.mode === 'paint') this.editor()
    if (this.mode === 'review') this.review()
    if (this.mode === 'match') this.match()
  }
  private prompt() {
    const missing = [...order].filter((f) => !this.samples[f])
    const checking = !!this.possible,
      retaking = this.retaking
    let title = t('Turn the whole cube', 'Dreh den ganzen Würfel')
    let hint = t(
      'Start on any side. Turn slowly and I’ll take the pictures.',
      'Fang an, wo du magst. Dreh langsam, ich mache die Fotos.',
    )
    let target = ''
    if (checking || retaking) {
      target = this.face
      title = center(target)
      hint = t('Show me this side. Either way up works!', 'Zeig mir diese Seite. Egal, was oben ist!')
    } else if (this.draft) {
      target = this.draft.uncertain[0]
      title = t('One more look', 'Noch ein Blick')
      hint =
        this.draft.alternatives > 1
          ? t(
              `Tilt the ${colorName(target).toLowerCase()} side so I can see the side next to it, too.`,
              `Kipp den Würfel so, dass ich die Mitte in ${colorName(target)} und eine Seite daneben sehe.`,
            )
          : t(
              'Turn slowly past the marked sides again. You can also tap one to retake it.',
              'Zeig die markierten Seiten nochmal langsam. Zum Wiederholen kannst du sie auch antippen.',
            )
    } else if (missing.length <= 2) {
      target = missing[0]
      title =
        missing.length === 1
          ? t('One side left!', 'Noch eine Seite!')
          : t('Two sides left!', 'Noch zwei Seiten!')
      const colors = missing.map(colorName).join(t(' or ', ' oder '))
      hint = t(`Show me a center: ${colors}.`, `Zeig mir die Mitte in ${colors}.`)
    } else if (missing.length < 6) {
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
      title,
      hint,
      target,
      uncertain: this.draft?.uncertain,
      checking,
      retaking,
    })
  }
  private observe(views: Detection[], snapshot: boolean) {
    this.tracker.update(views, snapshot)
    const tracked = this.tracker.samples
    if (this.possible) {
      // A child checking a move can offer any side, at any roll. Use all
      // the visible faces before deciding that a nearby step is a match.
      const fresh = [...this.tracker.visible].filter((f) => !this.seen.includes(f))
      if (!fresh.length) return
      let options = this.possible
      for (const f of fresh) {
        const colors = tracked[f].map((rgb) => guess(rgb, this.centers))
        const roll = ring[f].indexOf(this.tracker.up[faces.indexOf(f)])
        const rolls = (roll < 0 ? [0, 1, 2, 3] : [roll]).map((n) => rotate(colors, n).join(''))
        options = options.filter((o) => rolls.includes(side(o.state, f)))
      }
      if (!options.length || (options.length > 1 && this.seen.length + fresh.length === 6)) {
        this.manualNotice = true
        this.mode = 'match'
        this.render()
        return
      }
      for (const f of fresh) this.samples[f] = tracked[f]
      this.seen += fresh.join('')
      this.possible = options
      if (options.length === 1) {
        this.mode = 'match'
        this.render()
        return
      }
      this.face = nextFace(options, this.seen)
      this.prompt()
      return
    }
    if (this.retaking) {
      if (!tracked[this.face]) return
      this.samples[this.face] = tracked[this.face]
    } else {
      const previous = this.samples
      this.samples = tracked
      if (Object.keys(tracked).length < 6) {
        this.draft = undefined
        if (
          snapshot ||
          Object.keys(tracked).some((f) => !previous[f]) ||
          Object.keys(previous).some((f) => !tracked[f])
        )
          this.prompt()
        return
      }
    }
    // Match all six pictures at once. The initial solution can be ambiguous
    // (especially a nearly solved cube). Keep collecting shared edges then.
    const up = this.retaking
      ? [...faces].map((f) => (f === this.face ? '?' : ring[f][0])).join('')
      : this.tracker.up
    const ordered = [...faces].map((f) => this.samples[f])
    const key =
      up +
      ordered
        .flat(2)
        .map((x) => x >> 3)
        .join(',')
    if (!snapshot && (key === this.lastAttempt || performance.now() < this.nextAttempt)) return
    this.nextAttempt = performance.now() + 360
    this.lastAttempt = key
    let result = this.engine.assemble(ordered.flat(), up)
    if (!result.alternatives && up !== '??????' && !this.retaking) {
      // A poor edge fit must not override unambiguous sticker evidence.
      const unconstrained = this.engine.assemble(ordered.flat(), '??????')
      if (unconstrained.alternatives) result = unconstrained
    }
    this.draft = result
    if (result.alternatives === 1 || this.retaking) this.finishScan()
    else this.prompt()
  }
  private finishScan() {
    const result = this.draft!
    this.centers = [...faces].map((face, i) => {
      const colors = rotate(this.samples[face], result.rotations[i])
      this.samples[face] = colors
      return colors[4]
    })
    if (this.retaking) {
      const i = startOf(this.face)
      this.state = this.state.slice(0, i) + side(result.state, this.face) + this.state.slice(i + 9)
    } else this.state = result.state
    this.lowConfidence = result.alternatives !== 1
    this.draft = undefined
    this.retaking = false
    this.mode = 'review'
    this.render()
  }
  private match() {
    const options = this.possible!
    const atStep = options.find((o) => o.index === this.sameStep)
    const title = this.manualNotice
      ? t('Let’s check again', 'Schauen wir noch mal')
      : atStep
        ? t('That matches!', 'Das passt!')
        : t('I found a match!', 'Das sieht gut aus!')
    const text = this.manualNotice
      ? t(
          'I’m not sure yet. Show that side again or turn the whole cube for a new scan.',
          'Ich bin noch nicht sicher. Zeig die Seite nochmal oder dreh den ganzen Würfel für einen neuen Scan.',
        )
      : atStep
        ? t(
            'The sides we checked match this step. Let’s keep going!',
            'Die geprüften Seiten stimmen mit diesem Schritt überein. Weiter geht’s!',
          )
        : options[0].index != null
          ? t(
              'It looks like you’re on another step. Let’s pick up there.',
              'Du bist wohl bei einem anderen Schritt. Machen wir dort weiter.',
            )
          : t(
              'It looks like one turn went differently. I can make a new plan from here.',
              'Eine Drehung war wohl anders. Ich kann dir von hier aus weiterhelfen.',
            )
    $('main').innerHTML = `<section class="work narrow">${back('cancel')}<h2>${title}</h2><p>${text}</p>
      ${this.manualNotice ? btn('retry', t('Try again', 'Nochmal'), 'RotateCcw', 'primary') : next('accept', t('Continue', 'Weiter'))}
      ${!this.manualNotice && this.seen.length < 6 ? btn('another', t('Check another side', 'Weitere Seite prüfen'), 'Camera') : ''}
      ${btn('scan', t('Scan all six sides', 'Alle Seiten scannen'), 'ScanLine', 'link')}</section>`
    this.cb.speak(`${title} ${text}`)
  }
  private editor() {
    const f = this.face
    const title = t('Copy this side', 'Male diese Seite nach')
    $('main').innerHTML = `<section class="work editor">${back('paint-back')}
      ${this.editing ? '' : steps(order.indexOf(f))}<h2>${title}</h2>${orientation(f)}
      <div class="board"></div><div class="row palette"></div>
      <div class="row paint-tools">${tool('undo', t('Undo', 'Rückgängig'), 'Undo2')}
      ${tool('fill', t('Fill empty squares', 'Leere Felder füllen'), 'PaintBucket')}${tool('roll', t('Rotate picture', 'Bild drehen'), 'RotateCcw')}
      ${next('paint-next', this.editing ? t('Done', 'Fertig') : t('Next', 'Weiter'))}</div>
      ${this.samples[f] && this.editing ? btn('retake', t('Scan this side again', 'Diese Seite neu scannen'), 'Camera', 'link') : ''}
      <p class="muted">${t('Pick a color, then tap a square. The center stays put.', 'Wähle eine Farbe und tippe auf ein Feld. Die Mitte bleibt fest.')}</p></section>`
    this.drawBoard()
    this.cb.speak(`${center(f)}. ${top(f)}. ${$('.muted').textContent}`)
  }
  private drawBoard() {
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
  private review() {
    const valid = this.engine.valid(this.state)
    const counts = [...faces]
      .map((c) => [c, [...this.state].filter((v) => v === c).length] as const)
      .filter(([, n]) => n !== 9)
    const fix = !valid && !counts.length && rotatedFace(this.engine, this.state)
    const hint = fix
      ? t(
          `The side with the ${colorName(fix.face).toLowerCase()} center looks turned. Try rotating its picture.`,
          `Die Seite mit der Mitte in ${colorName(fix.face)} sieht verdreht aus. Dreh das Bild einmal.`,
        )
      : valid && this.lowConfidence
        ? t(
            'Some colors were hard to read. Please check every side before continuing.',
            'Einige Farben waren schwer zu erkennen. Bitte prüfe jede Seite, bevor du weitermachst.',
          )
        : valid
          ? t('Tap a side to fix its colors.', 'Tippe auf eine Seite, um Farben zu ändern.')
          : counts.length
            ? t(
                'We need 9 of each color. Tap a side to fix it.',
                'Wir brauchen jede Farbe 9 Mal. Tippe auf eine Seite zum Ändern.',
              )
            : t(
                'These pieces don’t fit together yet. Check the colors and which edge was on top.',
                'Diese Steine passen noch nicht zusammen. Prüfe die Farben und welche Kante oben war.',
              )
    $('main').innerHTML =
      `<section class="work review">${back('review-back')}<h2>${valid ? t('Is this your cube?', 'Ist das dein Würfel?') : t('Let’s check the colors', 'Prüfen wir die Farben')}</h2>
      <p>${hint}</p>${fix ? btn('rotate', t('Rotate picture', 'Bild drehen'), 'RotateCcw') : ''}<div class="row counts">${counts.map(([c, n]) => `<b>${dot(c)} ${n}/9</b>`).join('')}</div>
      <div class="faces">${[...order].map((f) => `<button data-action="edit-${f}" aria-label="${colorName(f)}">${grid(side(this.state, f))}<span>${colorName(f)} ${icon('Pencil', 15)}</span></button>`).join('')}</div>
      <div class="row">${btn('scan', t('Scan again', 'Neu scannen'), 'ScanLine')}${next('solve', t('Let’s go!', 'Los geht’s!'), !valid)}</div></section>`
    this.cb.speak(hint)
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
    if (a === 'review-scan' && this.draft) {
      this.finishScan()
      return
    }
    if (a.startsWith('forget-')) {
      this.tracker.forget(a.at(-1)!)
      this.samples = this.tracker.samples
      this.draft = undefined
      this.lastAttempt = ''
      this.prompt()
      return
    }
    if (a === 'retake') {
      this.tracker = new Tracker(this.lowConfidence ? undefined : this.centers)
      this.lastAttempt = ''
      this.nextAttempt = 0
      this.retaking = true
      this.mode = 'scan'
      this.render()
      return
    }
    if (a === 'cancel' && this.retaking) {
      this.retaking = false
      this.mode = 'paint'
      this.render()
      return
    }
    if (a === 'cancel') return this.cb.cancel()
    if (a === 'flip') void this.scanner?.camera.flip()
    if (a === 'take') this.scanner?.camera.take()
    if (a === 'retry' || a === 'another') {
      this.tracker = new Tracker(this.centers)
      this.manualNotice = false
      if (a === 'another') this.face = nextFace(this.possible!, this.seen)
      this.mode = 'scan'
      this.render()
    }
    if (a === 'accept') {
      const picked = this.possible!.find((o) => o.index === this.sameStep) ?? this.possible![0]
      if (picked.index != null) return this.cb.jump(picked.index)
      return this.cb.begin(picked.state, this.centers)
    }
    if (a === 'switch-manual') {
      for (const [f, samples] of Object.entries(this.samples)) {
        const i = startOf(f)
        this.state =
          this.state.slice(0, i) +
          rotate(samples, ring[f].indexOf(this.tracker.up[faces.indexOf(f)]))
            .map((c, k) => (k === 4 ? f : guess(c)))
            .join('') +
          this.state.slice(i + 9)
      }
      this.possible = undefined
      this.centers = undefined
      this.samples = {}
      this.face = 'F'
      this.mode = 'paint'
      this.render()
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
    if (a === 'solve') this.cb.begin(this.state, this.lowConfidence ? undefined : this.centers)
  }
}
