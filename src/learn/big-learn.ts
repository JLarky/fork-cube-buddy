import { parse } from '../big-moves'
import type { CubeOptions } from '../cube'
import { faces, side, type Engine, type RGB } from '../engine'
import { instruction } from '../lessons'
import type { Move, Wide } from '../lines'
import { usePalette } from '../palette'
import type { Big } from '../size'
import { $, back, btn, colorName, dot, grid, icon, next, t } from '../ui'
import { BigLive } from './big-live'
import { whiteCenter, type WhiteCenter } from './white-center'
import type { WhiteLine } from './white-line'

type Review = (state: string, palette?: RGB[]) => void

// The usual spoken instructions cover faces and wide turns. For a
// single slice, count in from the named side and leave it still.
function direction(move: string, n: Big) {
  if (!/^\d[URFDLB](?!w)/.test(move)) return instruction(move as Move | Wide)
  const { face, depths, quarters } = parse(move, n)!
  const where: Record<string, string> = {
    U: t('top', 'oben'), D: t('bottom', 'unten'), R: t('right', 'rechts'),
    L: t('left', 'links'), F: t('front', 'vorne'), B: t('back', 'hinten'),
  }
  const layer = depths[0] === 1 ? t('second', 'zweite') : t('third', 'dritte')
  const way = quarters === 2 ? t('halfway around', 'um 180°') :
    quarters === 1 ? t('clockwise', 'im Uhrzeigersinn') : t('counterclockwise', 'gegen den Uhrzeigersinn')
  return t(`Turn only the ${layer} layer from the ${where[face]} ${way}.`,
    `Dreh nur die ${layer} Ebene von ${where[face]} ${way}.`)
}

function purpose({ marks, moves, n, states, focus }: WhiteLine, index: number) {
  const top = (i: number) => marks[i].filter(s => s < n * n).length
  const added = top(index + 1) - top(index)
  if (added) {
    const source = faces[Math.floor(focus[index][0] / (n * n))]
    const color = colorName(side(states[index], source)[(n * n - 1) / 2])
    if (added === 2) return t(
      `Lift both white pieces from the ${color.toLowerCase()} side together.`,
      `Bring beide weißen Steine von der Seite mit ${color} in der Mitte zusammen nach oben.`,
    )
    if (index === moves.length - 1) return t('Fill the last gap in the white line.', 'Schließ die letzte Lücke in der weißen Linie.')
    return t(
      `Bring the marked white piece up from the ${color.toLowerCase()} side.`,
      `Hol den markierten weißen Stein von der Seite mit ${color} in der Mitte nach oben.`,
    )
  }
  if (focus[index].some(s => s < n * n))
    return t('Line up the white pieces on top.', 'Richte die weißen Steine oben aus.')
  return focus[index].length === 1
    ? t('Line up the marked piece so you can lift it up.', 'Richte den markierten Stein aus, damit du ihn nach oben drehen kannst.')
    : t('Line up the marked pieces so you can lift them up.', 'Richte die markierten Steine aus, damit du sie nach oben drehen kannst.')
}

function aim({ first, steps, n, states }: WhiteCenter, index: number) {
  const { goal, focus, side } = steps[index]
  const color = colorName(states[index][side * n * n + (n * n >> 1)])
  switch (goal) {
    case 'first': return purpose(first, index)
    case 'align': return focus.length === 1
      ? t(`Line up the marked piece from the ${color.toLowerCase()} side.`, `Richte den markierten Stein von der Seite mit ${color} in der Mitte aus.`)
      : t('Line up the marked pieces for the next turn.', 'Richte die markierten Steine für den nächsten Zug aus.')
    case 'pair': return t('Join these two white pieces.', 'Verbinde diese beiden weißen Steine.')
    case 'extend': return t('Make the white line longer.', 'Verlängere die weiße Linie.')
    case 'gap': return t('Line up the marked pieces. We’ll fill the gap soon.', 'Richte die markierten Steine aus. Die Lücke füllen wir gleich.')
    case 'finish': return t(
      `Finish the white line on the ${color.toLowerCase()} side.`,
      `Mach die weiße Linie auf der Seite mit ${color} in der Mitte fertig.`,
    )
    case 'upright': return t('Turn the white line upright.', 'Stell die weiße Linie senkrecht.')
    case 'position': return t('Move the whole line into position.', 'Bring die ganze Linie in Position.')
    case 'insert': return t('Lift the whole line into the marked column on top.', 'Dreh die ganze Linie oben in die markierte Spalte.')
  }
}

// -1 is the whole-cube hold. From there, index counts layer turns made.
// The deterministic plan and all its pictures are shared across snapshots.
export class BigLearn {
  private replay = false
  private live?: BigLive

  constructor(
    private plan: WhiteCenter,
    private redraw: () => void,
    private review: Review,
    private palette?: RGB[],
    private index = -1,
  ) {}

  static open(engine: Engine, n: Big, path: string[], redraw: () => void, review: Review) {
    const [hold, start, step] = path
    if (path.length !== 3 || start.length !== 6 * n * n || /[^URFDLB]/.test(start) || engine.bigProblems(start).length) return
    const plan = whiteCenter(start, n)
    const index = step === 'hold' ? -1 : step === 'done' ? plan.moves.length : Number(step)
    const lesson = new BigLearn(plan, redraw, review, undefined, index)
    if (hold === plan.hold && Number.isInteger(index) && index >= -1 && index <= plan.moves.length &&
      lesson.step === step) return lesson
  }

  private get step() {
    return this.index < 0 ? 'hold' : this.index === this.plan.moves.length ? 'done' : String(this.index)
  }
  get page() {
    const { n, hold, start } = this.plan
    return `learn/${n}x${n}/${hold}/${start}/${this.step}`
  }
  snapshot() {
    return new BigLearn(this.plan, this.redraw, this.review, this.palette, this.index)
  }

  // History can also arrive between two quick Left presses. Stay in
  // the running camera session while navigating within this same lesson.
  restoreLive(saved: BigLearn) {
    if (!this.live || saved.plan !== this.plan) return false
    this.index = saved.index
    this.replay = false
    this.redraw()
    return true
  }

  dispose() {
    this.live?.dispose()
    this.live = undefined
  }

  action(action: string) {
    if (action === 'learn-log') return this.live?.save()
    if (action === 'learn-record') return this.live?.record()
    if (action === 'learn-flip') return this.live?.flip()
    if (action === 'learn-live') {
      if (this.live) this.dispose()
      else this.live = new BigLive(this.plan.n, this.palette, count => {
        this.index += count
        this.replay = false
        this.redraw()
      })
      return this.redraw()
    }
    if (action === 'line-back') {
      if (this.index < 0) return this.review(this.plan.start, this.palette)
      this.index--
    } else if (action === 'line-next') {
      if (this.step === 'done') return this.review(this.plan.result, this.palette)
      this.index++
    } else if (action === 'line-restart') this.index = -1
    else if (action !== 'line-again') return
    this.replay = action === 'line-again'
    this.redraw()
  }

  mount(show: (state: string, options?: CubeOptions) => void) {
    usePalette(this.palette)
    const { n, hold, moves, states, steps } = this.plan
    const holding = this.step === 'hold', done = this.step === 'done'
    const index = Math.max(0, this.index)
    const move = moves[this.index]
    const step = steps[this.index]
    const remaining = steps.slice(index).filter(s => s.goal === 'insert').length
    const number = !step || step.goal === 'first' ? 1 : (n - 2) - remaining + 1
    const middle = (n * n - 1) / 2
    const front = colorName(hold[1])
    const size = `${n}×${n}`
    const title = holding ? t('Turn your whole cube so white is on top', 'Dreh den ganzen Würfel, bis Weiß oben ist')
      : done ? t('The white center is done!', 'Die weiße Mitte ist fertig!')
      : direction(move, n)
    const text = holding ? t(
      `The middle of each side is fixed. Find the white middle and bring it to the top with ${front.toLowerCase()} facing you. Don’t turn any layers.`,
      `Die Mitte jeder Seite ist fest. Dreh die weiße Mitte nach oben, mit ${front} nach vorn. Dreh dabei keine einzelne Ebene.`,
    ) : done ? moves.length
      ? t(`All ${(n - 2) ** 2} white center pieces are on top.`, `Alle ${(n - 2) ** 2} weißen Mittelsteine sind oben.`)
      : t('Your white center is already complete.', 'Deine weiße Mitte ist schon fertig.')
      : aim(this.plan, index)
    const turns = moves.map((m, i) => steps[i].column === step?.column
      ? `<span ${i === index ? 'aria-current="step"' : i < index ? 'class="past"' : ''}>${m.replace("'", '′')}</span>` : '').filter(Boolean).join(' ')
    const label = holding ? t('White is on top', 'Weiß ist oben') : done ? t('Review cube', 'Würfel prüfen') : t('I did it', 'Geschafft')
    const replay = btn('line-again', t('Show me again', 'Nochmal zeigen'), 'RotateCcw')
    $('main').innerHTML = `<section class="work learn white-line">
      ${back('line-back')}
      <div class="learn-live">
        ${this.live ? btn('learn-rescan', t('Re-scan', 'Neu scannen'), 'ScanLine', 'link') : ''}
        <button class="btn link" data-action="learn-live" aria-pressed="${!!this.live}">${icon('Camera')} Live</button>
      </div>
      <div class="line-steps"><b>${size}</b>
        <span ${step ? '' : 'aria-current="step"'}>${done ? icon('Check', 17) : dot('U')}${t('White center', 'Weiße Mitte')}</span>
        ${step ? `<span aria-current="step">${t('Line', 'Linie')} ${number}/${n - 2}</span>` : ''}
      </div>
      ${move ? `<p class="plan">${turns}</p>` : ''}
      <h2>${title}</h2><p>${text}</p>
      ${holding ? '' : `<small>${dot('U')}${t('White on top', 'Weiß oben')} · ${dot(hold[1])}${t(front + ' in front', front + ' vorne')}</small>`}
      ${this.live && !done ? `<small class="match">${t('Show the requested side, then return to this grip.', 'Zeig die gewünschte Seite und halte den Würfel dann wieder wie hier.')}</small>` : ''}
      <div class="cubes">
        <div class="stage"><div id="model"></div></div>
        <div class="small-views">
          <figure class="behind"><canvas></canvas><figcaption>${t('From behind', 'Von hinten')}</figcaption></figure>
          <figure class="line-top">${grid(side(states[index], 'U'))}<figcaption>${t('Your top', 'Deine Oberseite')}</figcaption></figure>
        </div>
      </div>
      <div class="row">${done ? btn('line-restart', t('Restart', 'Neustart'), 'RotateCcw') : replay}${next('line-next', label)}</div>
      ${move ? btn('line-restart', t('Restart', 'Neustart'), 'RotateCcw', 'link') : ''}
    </section>`
    this.live?.show($('.white-line .cubes'), {
      phase: holding ? 'grasp' : done ? 'done' : 'turn',
      state: states[index], hold, move, nextMoves: move ? moves.slice(index + 1, index + 2) : undefined,
    }, this.page)
    const top = $('.line-top .grid')
    const inner = Array.from({ length: n - 2 }, (_, i) => i + 1)
    const targets = holding ? [middle] : done ? inner.flatMap(r => inner.map(c => r * n + c)) : step.column
    for (const s of targets) top.children[s].classList.add('target')
    const reduced = !this.replay && matchMedia('(prefers-reduced-motion: reduce)').matches
    show(states[index], {
      steady: true, move, carry: holding && !reduced ? 'BU' : undefined,
      markedTiles: holding ? [middle, 2 * n * n + middle] : done ? targets : step.focus,
      behind: $<HTMLCanvasElement>('.behind canvas'),
      once: true, still: reduced,
    })
  }
}
