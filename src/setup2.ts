import type { Cue } from './lines'
import { Scanner2 } from './scanner2'
import { Collector } from './two'
import { faces, side, solved2, startOf, type Corner, type Engine, type RGB } from './engine'
import { rotate } from './tracker'
import { COLORS, usePalette } from './palette'
import { $, back, btn, colorName, dot, grid, icon, next, t, tool } from './ui'
import type { SetupCallbacks } from './setup'

// The 2x2 has no centers. Faces are named by where they are while the
// person holds the cube, never by a color: any side may face them first.
const order = 'FRBLUD'
const blank = '?'.repeat(24)
const per = 4

function where(f: string) {
  switch (f) {
    case 'F':
      return t(
        'Hold the cube with any side toward you. Copy that side.',
        'Halte eine beliebige Seite zu dir. Male sie nach.',
      )
    case 'U':
      return t(
        'Go back to the first side. Then tip the top toward you and copy it.',
        'Dreh zurück zur ersten Seite. Kipp dann die obere Seite zu dir und male sie nach.',
      )
    case 'D':
      return t(
        'Tip the cube toward you twice more, until the bottom faces you.',
        'Kipp den Würfel noch zweimal zu dir, bis die untere Seite zu dir zeigt.',
      )
  }
  return t(
    'Turn the whole cube to the left, keeping the top on top. Copy the new side in front.',
    'Dreh den ganzen Würfel nach links. Oben bleibt oben. Male die neue Seite vorne nach.',
  )
}
const cueOf = (f: string): Cue => (f === 'F' ? 'paint2' : f === 'U' ? 'paint2Up' : f === 'D' ? 'paint2Down' : 'paint2Turn')

function pickRotation(engine: Engine, moves: string) {
  const all = engine.rotations(engine.apply(solved2, moves))
  return all[Math.floor(Math.random() * all.length)]
}

export class Setup2 {
  private mode: 'scan' | 'paint' | 'review'
  private scanner?: Scanner2
  private collector = new Collector()
  private centers?: RGB[]
  private seen = ''
  private face = 'F'
  private state = blank
  private editing = false
  private paint = 'U'
  private history: string[] = []
  private beforeRandom?: { state: string; face: string; history: string[] }

  constructor(
    private engine: Engine,
    private cb: SetupCallbacks,
    private source: string,
    private check?: { timeline: string[]; current: number },
  ) {
    this.mode = source === 'manual' ? 'paint' : 'scan'
  }
  get page() {
    if (this.mode !== 'paint') return this.mode
    if (this.editing) return 'edit'
    const index = order.indexOf(this.face)
    return index ? `colors/${index + 1}` : 'colors'
  }
  snapshot() {
    return Object.assign(new Setup2(this.engine, this.cb, this.source, this.check), {
      mode: this.mode,
      face: this.face,
      state: this.state,
      paint: this.paint,
      editing: this.editing,
      history: [...this.history],
      beforeRandom: this.beforeRandom,
      centers: this.centers,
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
      this.collector.clear()
      this.seen = ''
      this.scanner = new Scanner2(this.engine, this.cb.speak, (corners, snapshot) => this.observe(corners, snapshot))
      this.prompt()
      this.cb.changed()
    } else if (this.mode === 'paint') this.editor()
    else this.review()
  }

  private prompt(state = blank, known = 0, lost = false) {
    let title = t('Show me a corner', 'Zeig mir eine Ecke')
    let hint = t(
      'Hold the cube so I see three sides at once. Start anywhere, then turn it slowly.',
      'Halte den Würfel so, dass ich drei Seiten sehe. Fang irgendwo an und dreh ihn langsam.',
    )
    let cues: Cue[] = ['scan2']
    if (lost) {
      title = t('Where was that?', 'Wo war das?')
      hint = t(
        'Go back to a corner I already saw, then turn slowly from there.',
        'Geh zurück zu einer Ecke, die ich schon kenne, und dreh von dort langsam weiter.',
      )
      cues = ['lost2']
    } else if (known) {
      title = known === 24 ? t('One more look', 'Noch ein Blick') : t('Keep turning', 'Dreh weiter')
      hint = t('Keep turning slowly, one corner at a time.', 'Dreh langsam weiter, eine Ecke nach der anderen.')
      cues = ['keepTurning2']
    }
    this.scanner?.update({ state, known, title, hint, cues })
  }
  // Finish once the same complete cube was read twice, or from a photo.
  private observe(corners: Corner[], snapshot: boolean) {
    if (!this.collector.add(corners, performance.now(), snapshot)) return
    const result = this.collector.result(this.engine)
    if (result.valid && (snapshot || this.seen === result.state)) {
      this.dispose()
      this.state = result.state
      this.centers = result.centers
      this.mode = 'review'
      return this.render()
    }
    this.seen = result.valid ? result.state : ''
    this.prompt(result.state, result.known, result.lost)
  }

  private steps() {
    const n = order.indexOf(this.face)
    return `<div class="steps numbered">${[...order].map((_, i) => `<i class="${i === n ? 'current' : ''}">${i < n ? icon('Check', 16) : i + 1}</i>`).join('')}</div>`
  }

  private editor() {
    const f = this.face
    const title = this.editing
      ? t('Fix this side', 'Korrigiere diese Seite')
      : t('Copy this side', 'Male diese Seite nach')
    $('main').innerHTML = `<section class="work editor">${back('paint-back')}
      ${!this.editing && this.source === 'manual' ? btn('randomize', t('Randomize', 'Zufallswürfel'), 'Shuffle', 'link randomize') : ''}
      ${this.editing ? '' : this.steps()}<h2>${title}</h2>
      <p class="muted where">${this.editing ? '' : where(f)}</p>
      <div class="board two"></div><div class="row palette"></div>
      <div class="row paint-tools">${tool('undo', t('Undo', 'Rückgängig'), 'Undo2')}
      ${tool('fill', t('Fill empty squares', 'Leere Felder füllen'), 'PaintBucket')}${tool('roll', t('Rotate picture', 'Bild drehen'), 'RotateCcw')}
      ${next('paint-next', this.editing ? t('Done', 'Fertig') : t('Next', 'Weiter'))}</div>
      <p class="muted">${t('Pick a color, then tap a square.', 'Wähle eine Farbe und tippe auf ein Feld.')}</p></section>`
    this.drawBoard()
    this.cb.speak(this.editing ? [] : [cueOf(f)])
  }
  private drawBoard() {
    this.cb.changed()
    const s = side(this.state, this.face)
    $('.board').innerHTML = [...s]
      .map(
        (c, i) =>
          `<button data-action="square-${i}" aria-label="${i + 1}: ${colorName(c) || t('Empty', 'Leer')}" style="--c:${COLORS[c]}"></button>`,
      )
      .join('')
    $('.palette').innerHTML = [...'URFDLB']
      .map(
        (c) =>
          `<button data-action="paint-${c}" aria-label="${colorName(c)}" aria-pressed="${this.paint === c}" style="--c:${COLORS[c]}">${c === this.paint ? icon('Check') : ''}</button>`,
      )
      .join('')
    $<HTMLButtonElement>('[data-action=paint-next]').disabled = s.includes('?')
    $<HTMLButtonElement>('[data-action=undo]').disabled = !this.history.length
  }

  // A check matches the plan exactly, or (held another way) starts a new one.
  private matchedStep() {
    if (!this.check) return
    const { timeline, current } = this.check
    for (let d = 0; current + d < timeline.length || current - d >= 0; d++) {
      if (timeline[current + d] === this.state) return current + d
      if (timeline[current - d] === this.state) return current - d
    }
  }
  private finished() {
    return !!this.check && this.engine.rotations(this.check.timeline.at(-1)!).includes(this.state)
  }

  private review() {
    this.cb.changed()
    const valid = this.engine.valid(this.state)
    const counts = [...faces]
      .map((c) => [c, [...this.state].filter((v) => v === c).length] as const)
      .filter(([, n]) => n !== per)
    let title = t('Let’s check the colors', 'Prüfen wir die Farben')
    let hint: string
    let cues: Cue[]
    if (valid) {
      title = this.beforeRandom ? t('A random cube', 'Ein Zufallswürfel') : t('Is this your cube?', 'Ist das dein Würfel?')
      hint = this.beforeRandom
        ? t('Try solving this one or shuffle again.', 'Löse diesen Würfel oder mische noch mal.')
        : t('Tap a side to fix its colors.', 'Tippe auf eine Seite, um Farben zu ändern.')
      cues = this.beforeRandom ? [] : ['review']
      if (this.check && this.finished()) {
        title = t('You solved it!', 'Geschafft!')
        hint = t('Your cube matches the goal.', 'Dein Würfel passt zum Ziel.')
        cues = ['patternDone']
      }
    } else if (counts.length) {
      cues = ['counts2']
      hint = t(
        'We need 4 of each color. Tap a side to fix it.',
        'Wir brauchen jede Farbe 4 Mal. Tippe auf eine Seite zum Ändern.',
      )
    } else {
      cues = ['invalid2']
      hint = t(
        'These corners don’t fit together yet. Check the colors and which way up each side was.',
        'Diese Ecken passen noch nicht zusammen. Prüfe die Farben und was auf jeder Seite oben war.',
      )
    }
    const picking = this.source === 'patterns-scan'
    const scanned = this.source !== 'manual'
    const primary = picking
      ? next('patterns', t('Pick a pattern', 'Muster wählen'), !valid)
      : next(this.check ? 'accept' : 'fast', this.check ? t('Continue', 'Weiter') : t('Solve it', 'Würfel lösen'), !valid)
    const names: Record<string, string> = {
      F: t('Front', 'Vorne'),
      R: t('Right', 'Rechts'),
      B: t('Back', 'Hinten'),
      L: t('Left', 'Links'),
      U: t('Top', 'Oben'),
      D: t('Bottom', 'Unten'),
    }
    $('main').innerHTML =
      `<section class="work review">${back('review-back')}${this.beforeRandom ? btn('randomize', t('Randomize', 'Zufallswürfel'), 'Shuffle', 'link randomize') : ''}<h2>${title}</h2>
      <p>${hint}</p><div class="row counts">${counts.map(([c, n]) => `<b>${dot(c)} ${n}/${per}</b>`).join('')}</div>
      <div class="faces">${[...order].map((f) => `<button data-action="edit-${f}" aria-label="${names[f]}">${grid(side(this.state, f))}<span>${names[f]} ${icon('Pencil', 15)}</span></button>`).join('')}</div>
      <div class="row">${valid && !this.check && !picking ? btn('patterns', t('Patterns', 'Muster'), 'Puzzle') : ''}${primary}</div>
      ${scanned ? `<div class="row extras">${btn('rescan', t('Scan again', 'Neu scannen'), 'ScanLine', 'link')}</div>` : ''}</section>`
    this.cb.speak(cues)
  }

  action(a: string) {
    if (a === 'cancel') return this.cb.cancel()
    if (a === 'flip') return void this.scanner?.camera.flip()
    if (a === 'take') return this.scanner?.camera.take()
    if (a === 'rescan') {
      this.mode = 'scan'
      return this.render()
    }
    if (a === 'switch-manual') {
      // Prefill what the camera saw, held as the latest view showed it.
      const result = this.collector.list.length ? this.collector.result(this.engine) : undefined
      this.dispose()
      if (result?.known) this.centers = result.centers
      this.state = result?.state ?? blank
      this.source = 'manual'
      this.face = 'F'
      this.mode = 'paint'
      return this.render()
    }
    if (a === 'randomize') {
      const { state, face, history } = this
      this.beforeRandom ??= { state, face, history }
      this.state = pickRotation(this.engine, randomMoves())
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
    if (a.startsWith('edit-') || a === 'review-back') {
      this.editing = a.startsWith('edit-')
      this.face = this.editing ? a.at(-1)! : 'D'
      this.history = []
      this.mode = 'paint'
      return this.render()
    }
    if (a === 'paint-next' || a === 'paint-back') {
      const index = order.indexOf(this.face) + (a === 'paint-next' ? 1 : -1)
      if (this.editing || index === 6) this.mode = 'review'
      else if (index < 0) return this.cb.cancel()
      else this.face = order[index]
      if (a === 'paint-back' && this.editing && this.history.length) this.state = this.history[0]
      this.history = []
      return this.render()
    }
    if (a.startsWith('paint-')) {
      this.paint = a.at(-1)!
      return this.drawBoard()
    }
    const i = startOf(this.face, per)
    const write = (value: string) => {
      this.history.push(this.state)
      this.state = this.state.slice(0, i) + value + this.state.slice(i + per)
      this.drawBoard()
    }
    const current = [...side(this.state, this.face)]
    if (a.startsWith('square-') || a === 'fill')
      return write(
        current.map((c, k) => ((a === 'fill' ? c === '?' : k === Number(a.at(-1))) ? this.paint : c)).join(''),
      )
    if (a === 'roll') return write(rotate(current, 3).join(''))
    if (a === 'undo') {
      this.state = this.history.pop() ?? this.state
      return this.drawBoard()
    }
    if (a === 'fast' || a === 'accept' || a === 'patterns') {
      const step = this.matchedStep()
      if (step !== undefined) return this.cb.jump(step)
      this.cb.begin(this.state, this.centers, a)
    }
  }
}

function randomMoves() {
  const pick = (choices: string[]) => choices[Math.floor(Math.random() * choices.length)]
  let previous = ''
  return Array.from({ length: 20 }, () => {
    previous = pick(['U', 'R', 'F'].filter((face) => face !== previous))
    return previous + pick(['', "'", '2'])
  }).join(' ')
}
