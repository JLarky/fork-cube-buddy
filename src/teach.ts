import './teach.css'
import { type Engine, type Trick, faces, side } from './engine'
import { type Mark, pieceAt, pieceLocation } from './cube'
import { plainName } from './coach'
import { instruction, localMove, milestone, stageName, trickLesson } from './lessons'
import { trickBeat, trickInfo, trickTitle } from './trick-copy'
import { achievement, holdLabel } from './tricks'
import { btn, colorName, dot, german, grid, icon, next, t, tool, turnWords } from './ui'
import type { Move } from './lines'

// A lesson is a teacher at the cube: point at one thing, say one sentence,
// point again. Every frame is one such sentence, a question, or one turn.
// The scripts speak in the learner's grip (local faces) and check each
// mechanical claim against the engine before it reaches the screen.
export type Look = 'right' | 'left' | 'back' | 'under' | 'underLeft'
export const looks: Record<Look, [number, number]> = {
  right: [0, 0],
  left: [0, 1.16],
  back: [0, -1.5],
  under: [-0.92, 0],
  underLeft: [-0.92, 1.16],
}
const visible: Record<Look, string> = {
  right: 'UFR',
  left: 'UFL',
  back: 'URB',
  under: 'DFR',
  underLeft: 'DFL',
}

export type Frame = {
  phase: number // 0 find, 1 target, 2 recognize, 3 why, 4 turn, 5 check
  kind: 'say' | 'ask' | 'demo' | 'turn'
  group: number // sentences of one group share a headline
  chip?: string
  grip?: boolean
  title: string
  lead?: string
  text: string
  steps?: string[]
  recap?: boolean // the steps were the previous frame; narrow screens show only the sentence
  ticks?: string[]
  state: string
  hold?: string // only while the cube is still in the grip of the search
  look: Look
  marks: Mark[]
  spot?: { at: string; ride?: boolean }
  under?: boolean
  move?: string // canonical, like the session's turns
  turn?: number // which turn of the trick's lesson this frame asks for
  choices?: string[]
  outcomes?: string[] // what each answer means for the next move: the point of asking
  correct?: number
  right?: [lead: string, text: string]
  retry?: string
  nick?: string
  result?: [lead: string, text: string]
}
export type Lesson = {
  key: string // tricks that share one idea fade together
  name: string
  hold: string
  frames: Frame[]
  broken: string[]
  bespoke: boolean
  short: boolean
}
export type Found = 'tap' | 'shown'

export const phaseNames = () => [
  t('Find', 'Suchen'),
  t('Target', 'Ziel'),
  t('Recognize', 'Erkennen'),
  t('Why', 'Warum'),
  t('Turn', 'Drehen'),
  t('Check', 'Prüfen'),
]

// ---- words ----------------------------------------------------------------
const name = (f: string) => (german ? colorName(f) : colorName(f).toLowerCase())
function adj(f: string, ending = 'e') {
  const stem = colorName(f).toLowerCase()
  if (!german) return stem
  // “Orange” and its kind don't take endings on their own.
  return (/^(orange|lila|türkis|pink)$/.test(stem) ? stem + 'farben' : stem) + ending
}
const swatch = (f: string) => `<span class="swatch">${dot(f)}${name(f)}</span>`
const list = (items: string[]) =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} ${t('and', 'und')} ${items.at(-1)}`
const place = (word: string) => `<span class="m-place">${word}</span>`
const armWord = (word: string) => `<span class="m-arm">${word}</span>`
const toward = (f: string) =>
  turnWords(
    {
      U: t('up', 'nach oben'),
      D: t('down', 'nach unten'),
      F: t('to the front', 'nach vorne'),
      B: t('to the back', 'nach hinten'),
      L: t('to the left', 'nach links'),
      R: t('to the right', 'nach rechts'),
    }[f]!,
  )
const capital = (text: string) => text.replace(/^(<[^>]+>)?(.)/, (_, tag = '', c) => tag + c.toUpperCase())
const watch = () =>
  t('Just watch. Don’t turn your own cube yet!', 'Nur zuschauen. Dreh noch nicht an deinem Würfel!')

function coloredSides(colors: string) {
  // “Green touches green, red touches red.”
  return capital(
    [...colors]
      .map((c, i) => t(`${name(c)} touches ${name(c)}`, `${name(c)} ${i ? '' : 'liegt '}an ${name(c)}`))
      .join(', '),
  )
}

// ---- the hunt -------------------------------------------------------------
// Before any trick there is a search: what to look for, and where. The
// answer to a wrong tap names what the learner touched instead.
export type Hunt = {
  stage: number
  hold: string
  title: string
  goal: string
  what?: string
  where?: string
  stuck?: string // nothing to find in the working row: a piece has to come out first
}
const kinds = () => ({
  center: t(
    'That’s a center. It has one color and never leaves its place.',
    'Das ist eine Mitte. Sie hat nur eine Farbe und bleibt immer an ihrem Platz.',
  ),
  cornerNotEdge: t(
    'That’s a corner. It has three colors. We’re looking for an edge with two.',
    'Das ist eine Ecke. Sie hat drei Farben. Wir suchen eine Kante mit zwei Farben.',
  ),
  edgeNotCorner: t(
    'That’s an edge. It has only two colors. We’re looking for a corner with three.',
    'Das ist eine Kante. Sie hat nur zwei Farben. Wir suchen eine Ecke mit drei Farben.',
  ),
})

export function hunt(options: Trick[]): Hunt | undefined {
  const first = options[0]
  if (!first || first.stage > 2) return
  const { stage, hold } = first
  const w = name('U'),
    y = name('D')
  const free = first.goal.startsWith('free_') && stage > 0
  if (stage === 0)
    return {
      stage,
      hold,
      title: t(`Find an edge with ${w}.`, `Such eine Kante mit ${w}.`),
      goal: t(
        `Hold ${w} on top. We’re building a ${w} cross up there: four edges around the ${w} center. Each of these arms also has to match its side.`,
        `Halte ${w} nach oben. Dort bauen wir ein ${adj('U', 'es')} Kreuz: vier Kanten rund um die ${adj('U')} Mitte. Jeder dieser Arme muss auch zu seiner Seite passen.`,
      ),
      what: t(
        `An edge, which is a piece with two colors. One of them has to be ${w}.`,
        `Eine Kante, also einen Stein mit zwei Farben. Eine davon muss ${w} sein.`,
      ),
      where: t(
        'Anywhere on the cube. Edges that already sit correctly in the cross don’t count.',
        'Überall am Würfel. Nur Kanten, die schon richtig im Kreuz sitzen, zählen nicht.',
      ),
    }
  if (stage === 1)
    return {
      stage,
      hold,
      title: free
        ? t(`No corner with ${w} is left on top.`, `Oben ist keine Ecke mit ${w} mehr.`)
        : t(`Find a corner with ${w} on top.`, `Such oben eine Ecke mit ${w}.`),
      goal: t(
        `Flip the cube over: ${y} goes on top now, and the cross is underneath. We’ll put in the four ${w} corners. Then the ${w} side is complete.`,
        `Dreh den Würfel um: ${y} kommt jetzt nach oben, das Kreuz liegt unten. Wir setzen die vier ${adj('U', 'en')} Ecken ein. Dann ist die ${adj('U')} Seite voll.`,
      ),
      what: t(
        `A corner, which is a piece with three colors. One of them has to be ${w}.`,
        `Eine Ecke, also einen Stein mit drei Farben. Eine davon muss ${w} sein.`,
      ),
      where: t(
        'In the top row. Only there can we move it around freely.',
        'In der oberen Reihe. Nur dort können wir sie frei verschieben.',
      ),
      stuck: free
        ? t(
            `A corner with ${w} is stuck in the bottom row: in the wrong place, or twisted. Tap it. We’ll get it out first.`,
            `Eine Ecke mit ${w} steckt in der unteren Reihe fest: am falschen Platz oder verdreht. Tipp sie an. Wir holen sie zuerst heraus.`,
          )
        : undefined,
    }
  return {
    stage,
    hold,
    title: free
      ? t(`Every edge on top has ${y}.`, `Oben haben alle Kanten ${y}.`)
      : t(`Find an edge without ${y} on top.`, `Such oben eine Kante ohne ${y}.`),
    goal: t(
      `${capital(y)} stays on top. We’ll put in the four edges of the middle row. Then two rows are done.`,
      `${y} bleibt oben. Wir setzen die vier Kanten der mittleren Reihe ein. Dann sind zwei Reihen fertig.`,
    ),
    what: t(
      `An edge, which is a piece with two colors. Neither of them may be ${y}.`,
      `Eine Kante, also einen Stein mit zwei Farben. Keine davon darf ${y} sein.`,
    ),
    where: t(
      `In the top row, around the ${y} center.`,
      `In der oberen Reihe, rund um die ${adj('D')} Mitte.`,
    ),
    stuck: free
      ? t(
          'An edge is stuck in the middle row: in the wrong place, or flipped. Tap it. We’ll get it out first.',
          'Eine Kante steckt in der mittleren Reihe fest: am falschen Platz oder verkehrt herum. Tipp sie an. Wir holen sie zuerst heraus.',
        )
      : undefined,
  }
}

// What did the learner tap? Either the trick for that piece, or a sentence
// that teaches the difference.
export function judge(state: string, options: Trick[], tapped: string): { trick: Trick } | { note: string } {
  const { stage } = options[0]
  const w = name('U'),
    y = name('D')
  const say = kinds()
  const key = (id: string) => [...id].sort().join('')
  const match = options.find((o) => o.pieces.some((p) => key(p) === key(tapped)))
  const freeing = options[0].goal.startsWith('free_')
  const white = tapped.includes('U'),
    yellow = tapped.includes('D')
  if (tapped.length === 1) return { note: say.center }
  if (stage === 0) {
    if (tapped.length === 3) return { note: say.cornerNotEdge }
    if (!white)
      return {
        note: t(
          `That’s an edge, but it has no ${w}. Look for one with a ${w} square.`,
          `Das ist eine Kante, aber ohne ${w}. Such eine mit einem ${adj('U', 'en')} Feld.`,
        ),
      }
    if (match) return { trick: match }
    return {
      note: t(
        `That one already sits correctly in the cross. Look for another edge with ${w}.`,
        `Die sitzt schon richtig im Kreuz. Such eine andere Kante mit ${w}.`,
      ),
    }
  }
  if (stage === 1) {
    if (tapped.length === 2) return { note: say.edgeNotCorner }
    if (!white)
      return {
        note: t(
          `That’s a corner, but it has no ${w}. Look for one with a ${w} square.`,
          `Das ist eine Ecke, aber ohne ${w}. Such eine mit einem ${adj('U', 'en')} Feld.`,
        ),
      }
    if (match && (freeing || !match.goal.startsWith('free_'))) return { trick: match }
    if (match)
      return {
        note: t(
          `That one has ${w}, but it’s stuck in the bottom row. We’ll get it out later. Look in the top row.`,
          `Die hat ${w}, steckt aber unten fest. Die holen wir später heraus. Such in der oberen Reihe.`,
        ),
      }
    return {
      note: t(
        `That one is already in its place. Look for another corner with ${w}.`,
        `Die sitzt schon richtig an ihrem Platz. Such eine andere Ecke mit ${w}.`,
      ),
    }
  }
  if (tapped.length === 3) return { note: say.cornerNotEdge }
  if (yellow)
    return {
      note: t(
        `This edge has ${y}. It belongs to the last row and gets its turn later. Look for one without ${y}.`,
        `Diese Kante hat ${y}. Sie gehört in die letzte Reihe und kommt später dran. Such eine ohne ${y}.`,
      ),
    }
  if (white)
    return {
      note: t(
        `This edge belongs to the ${w} cross underneath. It’s already in its place.`,
        `Diese Kante gehört zum Kreuz in ${w} auf der Unterseite. Sie sitzt schon richtig.`,
      ),
    }
  if (match && (freeing || !match.goal.startsWith('free_'))) return { trick: match }
  if (match)
    return {
      note: t(
        'That one is stuck in the middle row. We’ll get it out later. Look in the top row.',
        'Die steckt in der mittleren Reihe fest. Die holen wir später heraus. Such in der oberen Reihe.',
      ),
    }
  return {
    note: freeing
      ? t(
          'That one is already in its place. Look in the middle row for one that doesn’t match.',
          'Die sitzt schon richtig. Such in der mittleren Reihe eine, die nicht passt.',
        )
      : t(
          `That one is already in its place. Look in the top row for an edge without ${y}.`,
          `Die sitzt schon richtig. Such in der oberen Reihe eine Kante ohne ${y}.`,
        ),
  }
}

// The cube's face behind each of the learner's own URFDLB, like Trick.frame.
function frameOf(hold: string) {
  const up = faces.indexOf(hold[0])
  const ring = ['FRBL', 'UFDB', 'ULDR', 'FLBR', 'UBDF', 'URDL'][up]
  const front = ring.indexOf(hold[1])
  return (
    hold[0] +
    ring[(front + 1) % 4] +
    ring[front] +
    faces[(up + 3) % 6] +
    ring[(front + 3) % 4] +
    ring[(front + 2) % 4]
  )
}

// ---- the script builder ---------------------------------------------------
type Extra = {
  marks?: Mark[]
  spot?: [at: string, ride?: boolean] // a local position
  look?: Look
  lead?: string
  steps?: string[]
  ticks?: string[]
  chip?: string
  grip?: boolean
  bare?: boolean // don't outline our piece
}
type Options = { short?: boolean; found?: Found; from?: string }

class Script {
  readonly frames: Frame[] = []
  readonly broken: string[] = []
  readonly piece: string
  readonly seq: string[] // canonical turns: setup, then the trick
  readonly local: string[]
  readonly states: string[]
  readonly setup: number
  readonly short: boolean
  key: string
  name = ''
  hand: 'L' | 'R' = 'R'
  private phase = 0
  private group = -1
  private title = ''
  cursor = 0

  constructor(
    private engine: Engine,
    readonly start: string,
    readonly trick: Trick,
    readonly options: Options,
  ) {
    this.piece = trick.pieces[0] ?? ''
    this.seq = trickLesson(trick).moves.split(' ')
    this.local = this.seq.map((m) => localMove(m, trick))
    this.states = [start]
    for (const move of this.seq) this.states.push(engine.apply(this.states.at(-1)!, move))
    this.setup = trick.setup ? trick.setup.split(' ').length : 0
    this.short = !!options.short
    this.key = trick.id
  }

  // Local faces and positions, as the learner holds the cube.
  canon = (local: string) => [...local].map((f) => this.trick.frame[faces.indexOf(f)]).join('')
  toLocal = (canon: string) => [...canon].map((f) => faces[this.trick.frame.indexOf(f)]).join('')
  state = (n = this.cursor) => this.states[n]
  // The local face each color of a piece points to.
  at = (piece = this.piece, n = this.cursor) => this.toLocal(pieceLocation(this.states[n], piece))
  sits = (position: string, piece = this.piece, n = this.cursor) =>
    [...this.at(piece, n)].sort().join('') === [...position].sort().join('')
  // The colors of whatever occupies a local position, in the order asked.
  occupant = (position: string, n = this.cursor) => pieceAt(this.states[n], this.canon(position))
  home = (piece = this.piece, n = this.cursor) => pieceLocation(this.states[n], piece) === piece
  crossWhole = (n = this.cursor) => ['UF', 'UR', 'UB', 'UL'].every((p) => this.home(p, n))
  whiteWhole = (n = this.cursor) =>
    this.crossWhole(n) && ['URF', 'UFL', 'ULB', 'UBR'].every((p) => this.home(p, n))
  claim(ok: boolean, what: string) {
    if (!ok) this.broken.push(`${this.trick.id}: ${what}`)
  }

  // Prefer the trick's working side, but never hide what the sentence is about.
  view(must: string, prefer: Look = this.hand === 'L' ? 'left' : 'right'): Look {
    const order: Look[] = [prefer, 'right', 'left', 'back', 'under', 'underLeft']
    const score = (look: Look) =>
      [...must].reduce((sum, f, i) => sum + (visible[look].includes(f) ? (i ? 1 : 10) : 0), 0)
    return order.reduce((best, look) => (score(look) > score(best) ? look : best))
  }
  get side() {
    return this.hand === 'L' ? 'left' : 'right'
  }

  head(phase: number, title: string) {
    this.phase = phase
    this.title = title
    this.group++
  }
  private frame(kind: Frame['kind'], text: string, extra: Extra = {}): Frame {
    const stage = this.trick.stage
    const frame: Frame = {
      phase: this.phase,
      kind,
      group: this.group,
      title: this.title,
      text,
      lead: extra.lead,
      steps: extra.steps,
      ticks: extra.ticks,
      chip: extra.chip,
      grip: extra.grip,
      state: this.state(),
      look: extra.look ?? (this.piece ? this.view(this.at()) : 'right'),
      marks: [...(this.piece && !extra.bare ? [{ piece: this.piece }] : []), ...(extra.marks ?? [])],
      spot: extra.spot && { at: this.canon(extra.spot[0]), ride: extra.spot[1] },
      under: this.trick.hold[0] === 'D' && (stage === 1 || stage === 2) && this.phase >= 3,
    }
    this.frames.push(frame)
    return frame
  }
  say(text: string, extra?: Extra) {
    // A list and its remark are two things to take in: show the list first.
    if (extra?.steps && text) this.frame('say', '', extra).text = ''
    const frame = this.frame('say', text, extra)
    frame.recap = !!extra?.steps && !!text
    return frame
  }
  // One physical turn. Its headline is the move; the sentence is its purpose.
  turn(lead: string, text: string, extra: Extra = {}) {
    const n = this.cursor
    if (n >= this.seq.length) {
      this.claim(false, 'more turn frames than turns')
      return
    }
    const done = n - this.setup
    const total = this.seq.length - this.setup
    if (done >= 0) this.phase = 4
    this.group++
    const frame = this.frame('turn', text, {
      lead,
      look: this.side,
      chip: n < this.setup ? t('Setup', 'Vorbereitung') : `${this.name} · ${done + 1}/${total}`,
      ...extra,
    })
    frame.title = turnWords(instruction(this.local[n] as Move))
    frame.move = this.seq[n]
    frame.turn = n
    this.cursor++
  }
  // Reading the cube is only worth asking about when the answer decides
  // what to do. A choice can say so: [what you see, what follows from it].
  ask(
    intro: string,
    choices: (string | [string, string])[],
    correct: number,
    right: [string, string],
    retry: string,
    rule = '',
    extra?: Extra,
  ) {
    const frame = this.frame('ask', intro, extra)
    Object.assign(frame, {
      choices: choices.map((c) => (typeof c === 'string' ? c : c[0])),
      correct,
      right,
      retry,
    })
    if (choices.some((c) => typeof c !== 'string'))
      frame.outcomes = choices.map((c) => (typeof c === 'string' ? '' : c[1]))
    const nick = trickTitle(this.trick.id) !== this.name ? trickTitle(this.trick.id) : undefined
    // A rule to take away gets a screen of its own, the first time.
    if (!rule || this.short) frame.nick = nick
    else this.frame('say', rule, { ...extra, lead: t('Remember:', 'Merke:') }).nick = nick
  }
  // The tempting move that doesn't work, played on screen only.
  demo(text: string, move: string, result: [string, string], extra?: Extra) {
    const frame = this.frame('demo', text, extra)
    frame.move = this.canon(move[0]) + move.slice(1)
    frame.result = result
    return this.engine.apply(this.state(), frame.move)
  }

  colors() {
    return list([...this.piece].map(swatch))
  }
  // Found it; now hold the cube the way this piece needs.
  open(kind: string, extra = '') {
    const [up, front] = this.trick.hold
    const { found, from = this.trick.hold } = this.options
    this.head(0, hunt([this.trick])?.title ?? '')
    if (found && this.piece) {
      // Don't regrip the cube under the finger that just tapped it.
      const there = [...pieceLocation(this.start, this.piece)].map((f) => faces[frameOf(from).indexOf(f)])
      this.say(
        (found === 'tap'
          ? t(`Found it! This ${kind} has ${this.colors()}.`, `Gefunden! Diese ${kind} hat ${this.colors()}.`)
          : t(`Here’s one: ${this.colors()}.`, `Hier ist eine: ${this.colors()}.`)) +
          ' ' +
          (extra || t('We’ll start with it.', 'Mit ihr fangen wir an.')),
        { look: this.view(there.join(''), 'right') },
      ).hold = from
    }
    this.head(0, t('Hold the cube like this.', 'Halte den Würfel so.'))
    const same = from === this.trick.hold
    this.say(
      same
        ? this.trick.stage > 2
          ? t(
              'Keep it this way until the last turn of this trick.',
              'Lass ihn so, bis zum letzten Zug dieses Tricks.',
            )
          : t(
              'Keep it this way until we’re done with this piece.',
              'Lass ihn so, bis wir mit diesem Stein fertig sind.',
            )
        : t(
            `Turn the whole cube until ${name(front)} faces you. ${colorName(up)} stays on top.`,
            `Dreh den ganzen Würfel, bis ${colorName(front)} vorne ist. ${colorName(up)} bleibt oben.`,
          ),
      { grip: true, look: this.side },
    )
  }
  finish() {
    while (this.cursor < this.seq.length) {
      this.claim(false, 'a turn has no frame')
      this.turn('', '')
    }
    const { stage } = this.trick
    const before = this.engine.tricks(this.start).done
    const after = this.engine.tricks(this.states.at(-1)!).done
    const reached = after.flatMap((done, i) => (done && !before[i] ? [i] : []))
    if (!reached.length) return
    this.head(5, t('A whole step is done!', 'Ein ganzer Schritt ist geschafft!'))
    this.say(
      reached.includes(stage) && stage < 6
        ? milestone(stage)
        : t('Compare all six sides with the picture.', 'Vergleiche alle sechs Seiten mit dem Bild.'),
      { bare: true, ticks: reached.map(achievement), look: 'right' },
    )
  }
}

// ---- stage 0: the cross (first color on top) --------------------------------
function crossTarget(s: Script) {
  const [, c] = s.piece
  const w = name('U')
  const home = s.toLocal(s.piece)
  s.claim(home[0] === 'U', 'the cross is on top')
  const ring: Mark[] = [{ piece: c, tone: 'place' }]
  if (s.short) {
    s.head(1, t('Its second color tells you where it goes.', 'Die zweite Farbe verrät den Platz.'))
    s.say(
      t(
        `${capital(name(c))}: its ${place('spot')} is on top, right above the ${adj(c)} center.`,
        `${colorName(c)}: Ihr ${place('Platz')} ist oben, direkt über der ${adj(c, 'en')} Mitte.`,
      ),
      { marks: ring, spot: [home], look: s.view(home) },
    )
    return
  }
  s.head(1, t('Its second color tells you where it goes.', 'Die zweite Farbe verrät den Platz.'))
  s.say(t(`Besides ${w} it has ${name(c)}.`, `Außer ${w} hat sie ${name(c)}.`))
  s.say(
    t(
      `Find the ${adj(c)} center. It’s outlined in blue.`,
      `Such die ${adj(c)} Mitte. Sie ist blau umrandet.`,
    ),
    { marks: ring, look: s.view(home[1] + home[0]) },
  )
  s.say(
    t(
      `Its ${place('spot')} is on top, right above that center and next to the ${w} center.`,
      `Ihr ${place('Platz')} ist oben, direkt über dieser Mitte und neben der ${adj('U', 'en')} Mitte.`,
    ),
    { marks: ring, spot: [home], look: s.view(home) },
  )
  s.say(
    t(
      `In the end ${w} faces up, and ${name(c)} touches ${name(c)}.`,
      `Am Ende zeigt ${w} nach oben, und ${name(c)} liegt an ${name(c)}.`,
    ),
    { marks: ring, spot: [home], look: s.view(home) },
  )
}
function crossCheck(s: Script) {
  const [, c] = s.piece
  s.claim(s.home(), 'the edge is home')
  s.head(5, t('Check: is the edge in?', 'Schau nach: Sitzt die Kante?'))
  s.say('', {
    ticks: [
      t(`${capital(name('U'))} faces up.`, `${colorName('U')} zeigt nach oben.`),
      coloredSides(c) + '.',
    ],
  })
}
const edge = () => t('edge', 'Kante')

function lineUp(s: Script) {
  const [, c] = s.piece
  const w = name('U')
  s.name = t('Line up the cross', 'Kreuz ausrichten')
  s.claim(s.at()[0] === 'U', 'white already faces up')
  s.claim(!['UF', 'UR', 'UB', 'UL'].some((p) => s.home(p)), 'no arm matches yet')
  s.open(edge())
  crossTarget(s)
  s.head(2, t(`Which way does the edge’s ${w} square face?`, `Wohin zeigt das ${adj('U')} Feld der Kante?`))
  s.ask(
    '',
    [
      [capital(toward('U')), t('just line it up', 'nur noch ausrichten')],
      [t('To the side', 'Zur Seite'), t('bring it down first', 'erst nach unten holen')],
    ],
    0,
    [
      t('Exactly, up.', 'Genau, nach oben.'),
      t(
        `It’s already part of the cross, just above the wrong center.`,
        'Sie liegt schon im Kreuz, nur über der falschen Mitte.',
      ),
    ],
    t('Take another close look at the outlined edge.', 'Schau noch mal genau auf die umrandete Kante.'),
  )
  if (!s.short) {
    s.head(3, t('Why is turning the top allowed?', 'Warum dürfen wir oben drehen?'))
    s.say(
      t(
        'No arm of the cross matches its center yet. So a turn of the top row can’t break anything.',
        'Noch passt kein Arm vom Kreuz zu seiner Mitte. Eine Drehung der oberen Reihe kann also nichts kaputt machen.',
      ),
    )
  }
  s.turn(
    t('Line it up.', 'Ausrichten.'),
    t(
      `The edge travels to the ${adj(c)} center. ${capital(w)} keeps facing up.`,
      `Die Kante wandert zur ${adj(c, 'en')} Mitte. ${colorName('U')} zeigt weiter nach oben.`,
    ),
    { spot: [s.toLocal(s.piece)], marks: [{ piece: c, tone: 'place' }] },
  )
  crossCheck(s)
}

function freeEdge(s: Script) {
  const w = name('U')
  const [, c] = s.piece
  s.name = t('Bring an edge down', 'Kante nach unten holen')
  const flipped = s.at()[0] !== 'U'
  s.claim(s.sits('UF'), 'the edge is at the top front')
  s.open(
    edge(),
    t('It’s on top, but not the way it should be.', 'Sie liegt oben, aber nicht so, wie sie soll.'),
  )
  s.head(1, t('This edge isn’t right yet.', 'Diese Kante sitzt oben falsch.'))
  s.say(
    flipped
      ? t(`It’s on top, but ${w} faces sideways.`, `Sie liegt oben, aber ${w} zeigt zur Seite.`)
      : t(
          `${capital(w)} faces up, but ${name(c)} isn’t next to the ${adj(c)} center.`,
          `${colorName('U')} zeigt nach oben, aber ${name(c)} liegt nicht an der ${adj(c, 'en')} Mitte.`,
        ),
    { marks: [{ piece: c, tone: 'place' }] },
  )
  if (!s.short)
    s.say(
      t(
        'We can’t fix it up here without disturbing the other arms of the cross.',
        'Hier oben können wir sie nicht richten, ohne die anderen Arme vom Kreuz zu stören.',
      ),
    )
  s.say(
    t(
      'So we bring it down first. From there we can put it in properly.',
      'Also holen wir sie erst nach unten. Von dort setzen wir sie dann richtig ein.',
    ),
    { spot: ['DF'], look: 'right' },
  )
  s.head(
    2,
    t(
      'Do both colors of this edge match their centers?',
      'Passen beide Farben dieser Kante zu ihren Mitten?',
    ),
  )
  s.ask(
    s.short
      ? ''
      : t(
          `Compare: ${w} belongs next to ${w}, ${name(c)} next to ${name(c)}.`,
          `Vergleiche: ${colorName('U')} gehört zu ${colorName('U')}, ${colorName(c)} zu ${colorName(c)}.`,
        ),
    [t('Yes', 'Ja'), t('No', 'Nein')],
    1,
    [t('Exactly.', 'Genau.'), t('That’s why it has to come out first.', 'Deshalb muss sie erst heraus.')],
    t('Compare each color with the center next to it.', 'Vergleiche jede Farbe mit der Mitte daneben.'),
    t(
      `An arm of the cross is only right when ${w} faces up and its second color matches the center.`,
      `Ein Arm vom Kreuz sitzt nur richtig, wenn ${w} nach oben zeigt und die zweite Farbe zur Mitte passt.`,
    ),
  )
  if (!s.short) {
    s.head(3, t('Why down?', 'Warum nach unten?'))
    s.say(
      t(
        'In the bottom row we can slide an edge around without touching the cross on top.',
        'In der unteren Reihe können wir eine Kante verschieben, ohne das Kreuz oben zu berühren.',
      ),
    )
    if (!s.setup)
      s.say(
        t(
          `An ${armWord('edge without ' + w)} already sits right below ours. The two are about to swap places.`,
          `Unter unserer Kante liegt schon eine ${armWord('Kante ohne ' + colorName('U'))}. Die beiden tauschen gleich die Plätze.`,
        ),
        { marks: [{ piece: s.occupant('DF'), tone: 'arm' }], look: 'right' },
      )
  }
  s.head(4, '')
  if (s.setup)
    s.turn(
      t('Why?', 'Warum?'),
      t(
        `An ${armWord('edge without ' + w)} should sit right below ours. The two are about to swap places.`,
        `Unter unserer Kante soll eine ${armWord('Kante ohne ' + colorName('U'))} liegen. Die beiden tauschen gleich die Plätze.`,
      ),
      { marks: [{ piece: s.occupant('DF', s.cursor + 1), tone: 'arm' }], look: 'right' },
    )
  s.claim(!s.occupant('DF').includes('U'), 'no white edge comes up')
  s.turn(
    t('Out it goes.', 'Heraus damit.'),
    t(
      'Half a turn takes the edge down. The other arms of the cross stay where they are.',
      'Eine halbe Drehung bringt die Kante nach unten. Die anderen Arme vom Kreuz bleiben stehen.',
    ),
    { look: 'right' },
  )
  s.claim(s.sits('DF'), 'the edge is at the bottom front')
  s.head(5, t('Check: is the edge down?', 'Schau nach: Ist die Kante unten?'))
  s.say(t('Next we’ll put it in properly.', 'Als Nächstes setzen wir sie richtig ein.'), {
    ticks: [t('The edge is now in the bottom row.', 'Die Kante liegt jetzt in der unteren Reihe.')],
  })
}

function lift(s: Script) {
  const [, c] = s.piece
  const w = name('U')
  s.name = plainName('cross')
  const fromBelow = s.local.at(-1) === 'F2'
  s.key = fromBelow ? 'lift_below' : 'lift_side'
  s.open(edge())
  crossTarget(s)
  if (fromBelow) {
    const purpose = t(
      'The edge should sit right below its spot. Down there a turn doesn’t disturb the cross.',
      'Die Kante soll genau unter ihrem Platz stehen. Unten stört eine Drehung das Kreuz nicht.',
    )
    if (s.setup) s.turn(t('Why?', 'Warum?'), purpose, { spot: ['UF'], marks: [{ piece: c, tone: 'place' }] })
    else if (!s.short)
      s.say(t('It already sits right below its spot.', 'Sie steht schon genau unter ihrem Platz.'), {
        spot: ['UF'],
      })
    s.claim(s.at() === 'DF', 'white faces down below the spot')
    s.head(2, t(`Which way does the edge’s ${w} square face?`, `Wohin zeigt das ${adj('U')} Feld der Kante?`))
    s.ask(
      '',
      [
        [capital(toward('D')), t('half a turn', 'halbe Drehung')],
        [capital(toward('F')), t('a little detour', 'kleiner Umweg')],
      ],
      0,
      [
        t('Exactly, down.', 'Genau, nach unten.'),
        t(
          `Half a turn of the front takes ${w} from the bottom to the top.`,
          `Eine halbe Drehung der Vorderseite bringt ${colorName('U')} von unten nach oben.`,
        ),
      ],
      t(
        `I’m showing the cube from below: where is the ${w} square of the outlined edge?`,
        `Ich zeige dir den Würfel von unten: Wo ist das ${adj('U')} Feld der umrandeten Kante?`,
      ),
      '',
      { look: 'under', spot: ['UF'] },
    )
    if (!s.short) {
      s.head(3, t('Why half a turn?', 'Warum eine halbe Drehung?'))
      s.say(
        t(
          `Half a turn brings what is at the bottom to the top. ${capital(w)} goes from facing down to facing up.`,
          `Eine halbe Drehung bringt nach oben, was unten ist. ${colorName('U')} zeigt erst nach unten und danach nach oben.`,
        ),
        { spot: ['UF'] },
      )
      s.say(
        t(
          `${capital(name(c))} stays on the front the whole time, next to its center.`,
          `${colorName(c)} bleibt dabei die ganze Zeit vorne, bei seiner Mitte.`,
        ),
        { spot: ['UF'], marks: [{ piece: c, tone: 'place' }] },
      )
    }
    s.turn(
      t('Up it goes.', 'Hochdrehen.'),
      t(
        `The edge travels from the bottom to the top. Afterwards ${w} faces up.`,
        `Die Kante fährt von unten nach oben. ${colorName('U')} zeigt danach nach oben.`,
      ),
      { spot: ['UF'] },
    )
  } else {
    const from = s.at()[0] // the side white faces: L or R
    s.hand = from === 'L' ? 'L' : 'R'
    s.claim(s.at()[1] === 'F' && 'LR'.includes(from), 'the second color is on the front')
    s.claim(s.toLocal(s.piece) === 'UF', 'the spot is above the front')
    s.head(2, t(`Where is the edge’s ${name(c)} square?`, `Wo liegt das ${adj(c)} Feld der Kante?`))
    s.ask(
      s.short
        ? ''
        : t(
            'The edge sits in the middle row. Look at its second color.',
            'Die Kante steht in der mittleren Reihe. Schau auf ihre zweite Farbe.',
          ),
      [
        t(`On the side with the ${adj(c)} center`, `Auf der Seite mit der ${adj(c, 'en')} Mitte`),
        t('On a different side', 'Auf einer anderen Seite'),
      ],
      0,
      [
        t('Exactly.', 'Genau.'),
        t(
          `${capital(name(c))} is already next to its center. One quarter turn of this side lifts the edge.`,
          `${colorName(c)} liegt schon bei seiner Mitte. Eine Vierteldrehung dieser Seite hebt die Kante hoch.`,
        ),
      ],
      t(`Find the ${adj(c)} center and compare.`, `Such die ${adj(c)} Mitte und vergleiche.`),
      t(
        'If the second color is already on its own side, a quarter turn of that side lifts the edge into the cross.',
        'Liegt die zweite Farbe schon auf ihrer eigenen Seite, hebt eine Vierteldrehung dieser Seite die Kante ins Kreuz.',
      ),
      { marks: [{ piece: c, tone: 'place' }], spot: ['UF'] },
    )
    if (!s.short) {
      s.head(3, t('Why a quarter turn?', 'Warum eine Vierteldrehung?'))
      s.say(
        t(
          `The front takes the edge up with it. ${capital(name(c))} stays on the front, and ${w} tips up.`,
          `Die Vorderseite nimmt die Kante mit nach oben. ${colorName(c)} bleibt vorne, und ${colorName('U')} kippt nach oben.`,
        ),
        { spot: ['UF'] },
      )
    }
    s.turn(
      t('Up it goes.', 'Hochdrehen.'),
      t(
        `The edge travels from the side to the top. Afterwards ${w} faces up.`,
        `Die Kante wandert von der Seite nach oben. ${colorName('U')} zeigt danach nach oben.`,
      ),
      { spot: ['UF'] },
    )
  }
  crossCheck(s)
}

function crane(s: Script) {
  const [, c] = s.piece
  const w = name('U')
  s.name = plainName('cross')
  s.claim(s.at()[1] === 'D', 'the edge is in the bottom row with white facing out')
  s.open(edge())
  crossTarget(s)
  s.head(2, t(`Which way does the edge’s ${w} square face?`, `Wohin zeigt das ${adj('U')} Feld der Kante?`))
  s.ask(
    '',
    [
      [capital(toward('D')), t('half a turn', 'halbe Drehung')],
      [t('Outward', 'Nach außen'), t('a detour via the right', 'Umweg über rechts')],
    ],
    1,
    [
      t('Exactly, outward.', 'Genau, nach außen.'),
      t(
        `Half a turn would bring it up, but ${w} would still face sideways. So it takes a detour.`,
        `Eine halbe Drehung brächte sie nach oben, aber ${colorName('U')} würde weiter zur Seite zeigen. Deshalb der Umweg.`,
      ),
    ],
    t(
      `Look at the outlined edge: is its ${w} square underneath or on a side?`,
      `Schau auf die umrandete Kante: Ist ihr ${adj('U', 'es')} Feld unten oder an einer Seite?`,
    ),
    '',
    { look: s.view(s.at()[0] + 'D') },
  )
  if (!s.short) {
    s.head(3, t('The detour: three steps.', 'Der Umweg: drei Schritte.'))
    s.say(
      t(
        'The right side is only borrowed. The last turn puts it back.',
        'Die rechte Seite leihen wir uns nur aus. Der letzte Zug dreht sie zurück.',
      ),
      {
        steps: [
          t('Hook the edge with the right side.', 'Die Kante mit der rechten Seite einhaken.'),
          t('Lift it with the front.', 'Sie mit der Vorderseite anheben.'),
          t('Turn the right side back.', 'Die rechte Seite zurückdrehen.'),
        ],
        spot: ['UF'],
      },
    )
  }
  s.head(4, '')
  if (s.setup)
    s.turn(
      t('Park it.', 'Parken.'),
      t(
        `The edge goes to the bottom right. Its ${w} square then faces right.`,
        `Die Kante kommt nach unten rechts. Ihr ${adj('U', 'es')} Feld zeigt dann nach rechts.`,
      ),
      { spot: ['UF'] },
    )
  s.claim(s.at() === 'RD', 'parked at the bottom right, white facing right')
  const upRight = s.occupant('UR')
  s.turn(
    t('Hook it.', 'Einhaken.'),
    t(
      `The right side lifts the edge into the middle row. Now ${name(c)} is on the front.`,
      `Die rechte Seite hebt die Kante in die mittlere Reihe. Jetzt liegt ${colorName(c)} vorne.`,
    ),
    { spot: ['UF'] },
  )
  s.claim(s.at() === 'RF', 'hooked into the middle row')
  s.turn(
    t('Lift it.', 'Anheben.'),
    t(
      `The front turns the edge up into the cross. ${capital(w)} faces up.`,
      `Die Vorderseite dreht die Kante nach oben ins Kreuz. ${colorName('U')} zeigt nach oben.`,
    ),
    { spot: ['UF'] },
  )
  s.claim(s.home(), 'lifted into the cross')
  s.turn(
    t('Turn it back.', 'Zurückdrehen.'),
    t(
      'The right side comes back. The top right looks the way it did before.',
      'Die rechte Seite kommt zurück. Oben rechts steht wieder alles wie vorher.',
    ),
  )
  s.claim(s.occupant('UR') === upRight, 'the top right is restored')
  crossCheck(s)
}

function makeRoom(s: Script) {
  const [, c] = s.piece
  const w = name('U')
  s.name = plainName('cross')
  const from = s.at()[0]
  s.hand = from === 'L' ? 'L' : 'R'
  const front = s.trick.frame[2]
  const home = s.toLocal(s.piece)
  s.claim(s.at()[1] === 'F' && 'LR'.includes(from), 'the second color is on the front')
  s.claim(home !== 'UF', 'the spot is not above the front')
  const before = ['UF', 'UR', 'UB', 'UL'].filter((p) => s.home(p))
  s.open(edge())
  crossTarget(s)
  s.head(
    2,
    t(
      `Is the edge’s ${name(c)} square next to the ${adj(c)} center?`,
      `Liegt das ${adj(c)} Feld der Kante an der ${adj(c, 'en')} Mitte?`,
    ),
  )
  s.ask(
    s.short
      ? ''
      : t(
          'The edge sits in the middle row. Look at its second color.',
          'Die Kante steht in der mittleren Reihe. Schau auf ihre zweite Farbe.',
        ),
    [t('Yes', 'Ja'), t('No', 'Nein')],
    1,
    [
      t('Exactly.', 'Genau.'),
      t(
        `${capital(name(c))} is on the side with the ${adj(front)} center. Lifted straight up, the edge would land in the wrong spot.`,
        `${colorName(c)} liegt auf der Seite mit der ${adj(front, 'en')} Mitte. Direkt hochgedreht käme die Kante an den falschen Platz.`,
      ),
    ],
    t(
      `Which center is on the same side as the ${adj(c)} square?`,
      `Welche Mitte ist auf derselben Seite wie das ${adj(c)} Feld?`,
    ),
    t(
      'If the second color doesn’t match the center, bring the gap in the cross over to the edge first.',
      'Passt die zweite Farbe nicht zur Mitte, holst du zuerst die Lücke im Kreuz zur Kante.',
    ),
    { marks: [{ piece: c, tone: 'place' }], spot: [home], look: s.view('F' + from) },
  )
  if (!s.short) {
    s.head(3, t('The trick: the gap comes to the edge.', 'Der Trick: Die Lücke kommt zur Kante.'))
    s.say(
      t(
        'The finished arms of the cross turn along and come back at the end.',
        'Die fertigen Arme vom Kreuz drehen sich mit und kommen am Ende wieder zurück.',
      ),
      {
        steps: [
          t(
            `Turn the ${place('gap')} in the cross over to the edge.`,
            `Die ${place('Lücke')} im Kreuz zur Kante drehen.`,
          ),
          t('Lift the edge in.', 'Die Kante hineinheben.'),
          t('Turn the top row back.', 'Die obere Reihe zurückdrehen.'),
        ],
        spot: [home],
      },
    )
  }
  s.head(4, '')
  s.turn(
    t('Fetch the gap.', 'Die Lücke holen.'),
    t(
      `The ${place('spot')} of our edge now sits above the front.`,
      `Der ${place('Platz')} unserer Kante steht jetzt über der Vorderseite.`,
    ),
    { spot: [home, true] },
  )
  s.turn(
    t('Lift it in.', 'Hineinheben.'),
    t(
      `The edge now sits in the cross. ${capital(w)} faces up.`,
      `Die Kante sitzt jetzt im Kreuz. ${colorName('U')} zeigt nach oben.`,
    ),
    { spot: ['UF'] },
  )
  s.claim(s.at() === 'UF', 'lifted into the gap')
  s.turn(
    t('Turn it back.', 'Zurückdrehen.'),
    t(
      `The top row comes back. Now ${name(c)} touches ${name(c)}, and the other arms match again.`,
      `Die obere Reihe kommt zurück. Jetzt liegt ${colorName(c)} an ${colorName(c)}, und die anderen Arme passen wieder.`,
    ),
    { spot: ['UF', true], marks: [{ piece: c, tone: 'place' }] },
  )
  s.claim(
    before.every((p) => s.home(p)),
    'the other arms are back',
  )
  crossCheck(s)
}

// ---- stage 1: the corners (first color underneath) -------------------------
const corner = () => t('corner', 'Ecke')

function cornerTarget(s: Script, slot: string) {
  const [, a, b] = s.piece
  const w = name('U')
  const centers: Mark[] = [
    { piece: a, tone: 'place' },
    { piece: b, tone: 'place' },
  ]
  s.claim(
    s.toLocal(s.piece)[0] === 'D' && [...s.toLocal(s.piece)].sort().join('') === [...slot].sort().join(''),
    'the slot',
  )
  s.head(1, t('Its other colors tell you where it goes.', 'Ihre anderen Farben verraten den Platz.'))
  if (s.short) {
    s.say(
      t(
        `${capital(name(a))} and ${name(b)}: its ${place('spot')} is in the bottom row, between those two centers.`,
        `${colorName(a)} und ${colorName(b)}: Ihr ${place('Platz')} ist unten, zwischen diesen beiden Mitten.`,
      ),
      { marks: centers, spot: [slot], look: s.side },
    )
  } else {
    s.say(
      t(`Besides ${w} it has ${name(a)} and ${name(b)}.`, `Außer ${w} hat sie ${name(a)} und ${name(b)}.`),
    )
    s.say(
      t(
        `Find the ${adj(a)} and the ${adj(b)} center. They’re outlined in blue.`,
        `Such die ${adj(a)} und die ${adj(b)} Mitte. Sie sind blau umrandet.`,
      ),
      { marks: centers, look: s.side },
    )
    s.say(
      t(
        `Right between them, in the bottom row, is its ${place('spot')}.`,
        `Genau dazwischen, in der unteren Reihe, ist ihr ${place('Platz')}.`,
      ),
      { marks: centers, spot: [slot], look: s.side },
    )
    s.say(
      t(`In the end its ${w} square faces down.`, `Am Ende zeigt ihr ${adj('U', 'es')} Feld nach unten.`),
      { marks: centers, spot: [slot], look: s.side },
    )
  }
  const purpose = t(
    'The corner should sit right above its spot. From there we can put it in.',
    'Die Ecke soll genau über ihrem Platz stehen. Von dort aus können wir sie einsetzen.',
  )
  if (s.setup) s.turn(t('Why?', 'Warum?'), purpose, { spot: [slot] })
  else if (!s.short)
    s.say(t('It already sits right above its spot.', 'Sie steht schon genau über ihrem Platz.'), {
      spot: [slot],
    })
}
function cornerCheck(s: Script) {
  const [, a, b] = s.piece
  s.claim(s.home(), 'the corner is home')
  s.claim(s.crossWhole(), 'the cross is whole')
  s.head(5, t('Check: is the corner in?', 'Schau nach: Sitzt die Ecke?'))
  s.say('', {
    ticks: [
      t(`${capital(name('U'))} faces down.`, `${colorName('U')} zeigt nach unten.`),
      coloredSides(a + b) + '.',
      t('The cross on the underside is whole again.', 'Das Kreuz auf der Unterseite ist wieder ganz.'),
    ],
  })
}
// Where white faces above the spot decides how the corner goes in.
const cornerCases = (h: 'L' | 'R'): [string, string][] => [
  [
    capital(toward(h)),
    turnWords(
      t(`turn the ${h === 'L' ? 'left' : 'right'} side`, `${h === 'L' ? 'linke' : 'rechte'} Seite drehen`),
    ),
  ],
  [capital(toward('F')), t('change your grip', 'Würfel umgreifen')],
  [capital(toward('U')), t('tip it first', 'erst kippen')],
]
// The three turns that put a corner in: the side up, the top across, the side down.
function insertTurns(s: Script, h: 'L' | 'R', round = '') {
  const w = name('U')
  const slot = 'DF' + h,
    above = 'UF' + h,
    away = 'UB' + h
  const arm = s.occupant('D' + h)
  const armMark: Mark[] = [{ piece: arm, tone: 'arm' }]
  s.claim(s.sits(above), 'the corner is above its spot')
  s.claim(s.at()[0] === h, 'white faces the side we turn')
  s.claim(arm[0] === 'U', 'the arm is part of the cross')
  s.turn(
    round + t('Bring the spot up.', 'Den Platz holen.'),
    t(
      `The ${place('spot')} comes up, and the ${armWord('arm of the cross')} comes with it. Our corner steps to the back for a moment.`,
      `Der ${place('Platz')} kommt nach oben, und der ${armWord('Arm vom Kreuz')} kommt mit. Unsere Ecke weicht kurz nach hinten aus.`,
    ),
    { spot: [slot, true], marks: armMark },
  )
  s.claim(s.sits(away), 'the corner stepped back')
  s.claim(s.at(arm) === 'F' + h, 'the arm came up, white facing front')
  s.turn(
    t('Slide the corner in.', 'Die Ecke hineinschieben.'),
    t(
      `Look closely: its ${w} square now sits right above the ${w} square of the ${armWord('arm')}.`,
      `Schau genau hin: Ihr ${adj('U', 'es')} Feld liegt jetzt direkt über dem ${adj('U', 'en')} Feld vom ${armWord('Arm')}.`,
    ),
    { spot: [above], marks: armMark },
  )
  s.claim(s.sits(above) && s.at()[0] === 'F', 'the corner is in, white facing front')
  s.turn(
    t('Down together.', 'Zusammen nach unten.'),
    t(
      `The corner and the ${armWord('arm')} go down together. Both ${w} squares end up facing down.`,
      `Ecke und ${armWord('Arm')} fahren gemeinsam herunter. Beide ${adj('U', 'en')} Felder zeigen danach nach unten.`,
    ),
    { spot: [above, true], marks: armMark },
  )
  s.claim(s.home() && s.home(arm), 'both are home')
}

function insertCorner(s: Script) {
  const h = (s.hand = s.trick.id === 'burger_left' ? 'L' : 'R')
  const w = name('U')
  const slot = 'DF' + h,
    above = 'UF' + h
  s.key = 'insert_corner'
  s.name = plainName('insert')
  s.open(corner())
  cornerTarget(s, slot)
  s.claim(s.sits(above) && s.at()[0] === h, 'above the spot, white on the side')
  const arm = s.occupant('D' + h)
  const armMark: Mark[] = [{ piece: arm, tone: 'arm' }]
  const sideWord = turnWords(t(h === 'L' ? 'left' : 'right', h === 'L' ? 'linke' : 'rechte'))
  s.head(2, t(`Which way does the corner’s ${w} square face?`, `Wohin zeigt das ${adj('U')} Feld der Ecke?`))
  s.ask(
    '',
    cornerCases(h),
    0,
    [
      t(`Exactly, ${toward(h)}.`, `Genau, ${toward(h)}.`),
      t(`That’s why we’ll turn the ${sideWord} side.`, `Deshalb drehen wir gleich die ${sideWord} Seite.`),
    ],
    t(
      `Take another close look: where is the ${w} square of the outlined corner?`,
      `Schau noch mal genau hin: Wo ist das ${adj('U')} Feld der umrandeten Ecke?`,
    ),
    '',
    { spot: [slot] },
  )
  if (!s.short) {
    s.head(3, t('Just turn it down?', 'Einfach nach unten drehen?'))
    const wrong = s.demo(
      t(
        `The spot is right below the corner. What happens if we simply turn the ${sideWord} side down?`,
        `Der Platz ist direkt unter der Ecke. Was passiert, wenn wir die ${sideWord} Seite einfach herunterdrehen?`,
      ),
      h === 'L' ? 'L' : "R'",
      [
        t('That doesn’t work.', 'Das klappt nicht.'),
        t(
          `The corner is down, but ${w} faces sideways. And the cross on the underside has lost an ${armWord('arm')}.`,
          `Die Ecke ist zwar unten, aber ${colorName('U')} zeigt zur Seite. Und dem Kreuz auf der Unterseite fehlt jetzt ein ${armWord('Arm')}.`,
        ),
      ],
      { marks: armMark },
    )
    const there = s.toLocal(pieceLocation(wrong, s.piece))
    s.claim(
      [...there].sort().join('') === [...slot].sort().join('') && there[0] === h,
      'the naive turn leaves white sideways',
    )
    s.claim(pieceLocation(wrong, arm) !== arm, 'the naive turn costs an arm')
    s.head(3, t('Here’s how it works: three steps.', 'So geht es richtig: drei Schritte.'))
    s.say(
      t(
        `The ${armWord('arm of the cross')} rides up and back down with them. That keeps the cross whole.`,
        `Der ${armWord('Arm vom Kreuz')} fährt mit hoch und wieder herunter. So bleibt das Kreuz ganz.`,
      ),
      {
        steps: [
          t(`Bring the ${place('spot')} up.`, `Den ${place('Platz')} nach oben holen.`),
          t('Slide the corner in.', 'Die Ecke hineinschieben.'),
          t('Take both back down together.', 'Beide zusammen nach unten bringen.'),
        ],
        spot: [slot],
        marks: armMark,
      },
    )
  }
  insertTurns(s, h)
  cornerCheck(s)
}

function cornerUp(s: Script) {
  const w = name('U')
  s.hand = 'R'
  s.key = 'corner_up'
  s.name = plainName('insert')
  s.open(corner())
  cornerTarget(s, 'DFR')
  s.claim(s.sits('UFR') && s.at()[0] === 'U', 'above the spot, white on top')
  s.head(2, t(`Which way does the corner’s ${w} square face?`, `Wohin zeigt das ${adj('U')} Feld der Ecke?`))
  s.ask(
    '',
    cornerCases('R'),
    2,
    [
      t('Exactly, up.', 'Genau, nach oben.'),
      t(
        'On their own, the three turns would put this corner in twisted. So we tip it first.',
        'Der Dreierzug allein würde diese Ecke verdreht einsetzen. Deshalb kippen wir sie zuerst.',
      ),
    ],
    t(
      `Take another close look: where is the ${w} square of the outlined corner?`,
      `Schau noch mal genau hin: Wo ist das ${adj('U')} Feld der umrandeten Ecke?`,
    ),
    '',
    { spot: ['DFR'] },
  )
  if (!s.short) {
    s.head(3, t('The same three turns, three times.', 'Dreimal derselbe Dreierzug.'))
    s.say(
      t(
        'Between the rounds you turn the top row back once. After every round the cross is whole again.',
        'Zwischen den Runden drehst du die obere Reihe einmal zurück. Nach jeder Runde ist das Kreuz wieder ganz.',
      ),
      {
        steps: [
          t('Round 1: the corner goes in, but twisted.', 'Runde 1: Die Ecke geht verdreht hinein.'),
          t(
            `Round 2: it comes back out. Now ${w} faces a side.`,
            `Runde 2: Sie kommt wieder heraus. Jetzt zeigt ${colorName('U')} zur Seite.`,
          ),
          t('Round 3: now the three turns fit.', 'Runde 3: Jetzt passt der Dreierzug.'),
        ],
        spot: ['DFR'],
      },
    )
  }
  const arm = s.occupant('DR')
  const armMark: Mark[] = [{ piece: arm, tone: 'arm' }]
  const round = (n: number) => t(`Round ${n}: `, `Runde ${n}: `)
  s.turn(
    round(1) + t('Bring the spot up.', 'Den Platz holen.'),
    t(
      `The ${place('spot')} comes up, and the ${armWord('arm of the cross')} comes with it. Our corner steps to the back.`,
      `Der ${place('Platz')} kommt nach oben, und der ${armWord('Arm vom Kreuz')} kommt mit. Unsere Ecke weicht nach hinten aus.`,
    ),
    { spot: ['DFR', true], marks: armMark },
  )
  s.claim(s.sits('UBR'), 'round 1: stepped back')
  s.turn(
    t('Slide the corner in.', 'Die Ecke hineinschieben.'),
    t(
      `This time its ${w} square faces ${toward('R')}, not the front.`,
      `Diesmal zeigt ihr ${adj('U', 'es')} Feld ${toward('R')}, nicht nach vorne.`,
    ),
    { spot: ['UFR'], marks: armMark },
  )
  s.claim(s.sits('UFR') && s.at()[0] === 'R', 'round 1: in, white facing right')
  s.turn(
    t('Down together.', 'Zusammen nach unten.'),
    t(
      `The corner is in, but twisted: ${w} faces right instead of down.`,
      `Die Ecke sitzt, aber verdreht: ${colorName('U')} zeigt nach rechts statt nach unten.`,
    ),
    { spot: ['UFR', true], marks: armMark },
  )
  s.claim(s.sits('DFR') && s.at()[0] === 'R' && s.crossWhole(), 'round 1: twisted in the slot')
  s.turn(
    t('Turn the top back.', 'Oben zurückdrehen.'),
    t('The top row comes back. Then round 2 begins.', 'Die obere Reihe kommt zurück. Dann beginnt Runde 2.'),
    { spot: ['DFR'] },
  )
  s.turn(
    round(2) + t('Bring the corner back up.', 'Die Ecke wieder hochholen.'),
    t(
      `The right side brings the corner up again, together with the ${armWord('arm of the cross')}.`,
      `Die rechte Seite bringt die Ecke wieder nach oben, zusammen mit dem ${armWord('Arm vom Kreuz')}.`,
    ),
    { marks: armMark, spot: ['DFR', true] },
  )
  s.claim(s.sits('UFR'), 'round 2: back up')
  s.turn(
    t('Slide the corner out.', 'Die Ecke herausschieben.'),
    t(
      `The corner moves out to the left. Now ${w} faces the front.`,
      `Die Ecke fährt nach links heraus. Jetzt zeigt ${colorName('U')} nach vorne.`,
    ),
    { marks: armMark },
  )
  s.claim(s.sits('UFL') && s.at()[0] === 'F', 'round 2: out, white facing front')
  s.turn(
    t('Right side back down.', 'Rechte Seite zurück.'),
    t(
      'The cross is whole again, and the corner is free in the top row.',
      'Das Kreuz ist wieder ganz, und die Ecke liegt frei in der oberen Reihe.',
    ),
    { marks: armMark, spot: ['UFR', true] },
  )
  s.claim(s.crossWhole(), 'round 2: cross whole')
  s.turn(
    t('Back above its spot.', 'Zurück über den Platz.'),
    t(
      `The corner is above its spot again. Now ${w} faces right, and you know that case!`,
      `Die Ecke steht wieder über ihrem Platz. Jetzt zeigt ${colorName('U')} nach rechts. Das kennst du!`,
    ),
    { spot: ['DFR'] },
  )
  s.claim(s.sits('UFR') && s.at()[0] === 'R', 'tipped: white faces right')
  insertTurns(s, 'R', round(3))
  cornerCheck(s)
}

function freeCorner(s: Script) {
  const w = name('U')
  s.hand = 'L'
  s.name = plainName('free')
  const twisted = s.toLocal(s.piece).includes('L') && s.toLocal(s.piece).includes('F')
  s.open(
    corner(),
    twisted
      ? t('It’s in its spot, but twisted.', 'Sie sitzt an ihrem Platz, aber verdreht.')
      : t('It’s stuck in the wrong spot.', 'Sie steckt am falschen Platz.'),
  )
  s.claim(s.sits('DFL'), 'the stuck corner is at the bottom front left')
  s.head(1, t('This corner is stuck in the bottom row.', 'Diese Ecke steckt unten fest.'))
  if (!s.short)
    s.say(
      t(
        'Down there we can’t move it without breaking the cross.',
        'Unten können wir sie nicht bewegen, ohne das Kreuz zu zerstören.',
      ),
      { look: 'left' },
    )
  s.say(
    t(
      `So we bring it up to the top row. A corner without ${w} takes its place.`,
      `Also holen wir sie in die obere Reihe. Eine Ecke ohne ${w} nimmt dafür ihren Platz ein.`,
    ),
    { spot: ['UFL'], look: 'left' },
  )
  const other = s.occupant('UFL', s.cursor + s.setup)
  const otherMark: Mark[] = [{ piece: other, tone: 'arm' }]
  const purpose = t(
    `A ${armWord('corner without ' + w)} should sit right above the stuck one. The two are about to swap places.`,
    `Über der festsitzenden Ecke soll eine ${armWord('Ecke ohne ' + colorName('U'))} stehen. Die beiden tauschen gleich die Plätze.`,
  )
  if (s.setup) s.turn(t('Why?', 'Warum?'), purpose, { marks: otherMark })
  s.claim(!other.includes('U'), 'the corner above has no white')
  s.head(
    2,
    t(
      'Do all three colors of this corner match their centers?',
      'Passen alle drei Farben dieser Ecke zu ihren Mitten?',
    ),
  )
  s.ask(
    s.short
      ? ''
      : t('Compare each color with the center next to it.', 'Vergleiche jede Farbe mit der Mitte daneben.'),
    [t('Yes', 'Ja'), t('No', 'Nein')],
    1,
    [t('Exactly.', 'Genau.'), t('That’s why it has to come out first.', 'Deshalb muss sie erst heraus.')],
    t(
      `Look where its ${w} square faces, and at the centers next to it.`,
      `Schau, wohin ihr ${adj('U', 'es')} Feld zeigt, und auf die Mitten daneben.`,
    ),
    t(
      `A corner is only right when ${w} faces down and both side colors match their centers.`,
      `Eine Ecke sitzt nur richtig, wenn ${w} nach unten zeigt und beide Seitenfarben zu ihren Mitten passen.`,
    ),
  )
  if (!s.short) {
    s.head(3, t('The same three turns get it out.', 'Derselbe Dreierzug holt sie heraus.'))
    s.say(
      t(
        'The cross stays whole, and our corner ends up free in the top row.',
        'Das Kreuz bleibt ganz, und unsere Ecke liegt danach frei in der oberen Reihe.',
      ),
      {
        steps: [
          t('Bring the stuck corner up.', 'Die Ecke nach oben holen.'),
          t('Slide it aside.', 'Sie zur Seite schieben.'),
          t(`Turn the ${armWord('other corner')} down.`, `Die ${armWord('andere Ecke')} nach unten drehen.`),
        ],
        marks: otherMark,
        look: 'left',
      },
    )
  }
  s.turn(
    t('Bring it up.', 'Hochholen.'),
    t(
      `The left side brings our corner up. The ${armWord('corner without ' + w)} steps to the back.`,
      `Die linke Seite bringt unsere Ecke nach oben. Die ${armWord('Ecke ohne ' + colorName('U'))} weicht nach hinten aus.`,
    ),
    { marks: otherMark },
  )
  s.claim(s.sits('UFL'), 'the stuck corner came up')
  s.turn(
    t('Slide it out.', 'Herausschieben.'),
    t(
      `Our corner moves to the right. The ${armWord('other corner')} moves up into its place.`,
      `Unsere Ecke fährt nach rechts. Die ${armWord('andere Ecke')} rückt an ihre Stelle.`,
    ),
    { marks: otherMark },
  )
  s.claim(s.sits('UFR'), 'the corner moved out to the right')
  s.turn(
    t('Left side back down.', 'Linke Seite zurück.'),
    t(
      `The ${armWord('other corner')} goes down, and the cross is whole again.`,
      `Die ${armWord('andere Ecke')} fährt nach unten, und das Kreuz ist wieder ganz.`,
    ),
    { marks: otherMark },
  )
  s.claim(s.sits('UFR') && s.crossWhole(), 'free in the top row, cross whole')
  s.head(5, t('Check: is the corner free?', 'Schau nach: Ist die Ecke frei?'))
  s.say(t('Next we’ll put it in properly.', 'Als Nächstes setzen wir sie richtig ein.'), {
    ticks: [
      t('The corner is now in the top row.', 'Die Ecke liegt jetzt in der oberen Reihe.'),
      t('The cross on the underside is whole.', 'Das Kreuz auf der Unterseite ist ganz.'),
    ],
    look: 'right',
  })
}

// ---- stage 2: the middle row ----------------------------------------------
// A corner and an edge travel into the slot as a pair: the second half of
// every middle-row insert, and of pushing a stuck edge out.
function pairTurns(s: Script, h: 'L' | 'R', pair: string, edgeName: string, fresh: boolean) {
  const mark: Mark[] = [{ piece: pair, tone: 'arm' }]
  const cornerWord = armWord(t(`${name('U')} corner`, `${adj('U')} Ecke`))
  // Part 1: fetch the corner below the slot and join it to the edge.
  s.turn(
    t('Step aside.', 'Ausweichen.'),
    t(
      `${capital(edgeName)} moves away from the spot. Now it’s out of the way of the ${turnWords(t(h === 'L' ? 'left' : 'right', h === 'L' ? 'linken' : 'rechten'))} side.`,
      `${capital(edgeName)} rückt weg vom Platz. So ist sie der ${turnWords(h === 'L' ? 'linken' : 'rechten')} Seite nicht im Weg.`,
    ),
    { spot: ['F' + h], marks: mark },
  )
  s.turn(
    fresh
      ? t('Bring the corner up.', 'Die Ecke hochholen.')
      : t('Bring our edge up.', 'Unsere Kante hochholen.'),
    fresh
      ? t(
          `This side brings the ${cornerWord} below the spot up to the top row.`,
          `Diese Seite bringt die ${cornerWord} unter dem Platz nach oben.`,
        )
      : t(
          `This side brings our edge up to the top row, and the ${cornerWord} below it as well.`,
          `Diese Seite bringt unsere Kante nach oben, und die ${cornerWord} darunter gleich mit.`,
        ),
    { spot: ['F' + h, true], marks: mark },
  )
  s.claim([...s.at(pair)].sort().join('') === [...('UF' + h)].sort().join(''), 'the corner came up')
  s.turn(
    t('Come back.', 'Zurückkommen.'),
    fresh
      ? t(
          `${capital(edgeName)} comes back to the front. The ${cornerWord} rides to the back.`,
          `${capital(edgeName)} kommt zurück nach vorne. Die ${cornerWord} fährt dabei nach hinten.`,
        )
      : t(
          `${capital(edgeName)} comes back to the front. Our edge rides to the back: it’s free!`,
          `${capital(edgeName)} kommt zurück nach vorne. Unsere Kante fährt nach hinten: Sie ist frei!`,
        ),
    { marks: mark },
  )
  s.turn(
    t('Turn the side back.', 'Die Seite zurückdrehen.'),
    t(
      `Now the ${cornerWord} and ${edgeName} lie side by side. The two are a pair.`,
      `Jetzt liegen die ${cornerWord} und ${edgeName} direkt nebeneinander. Die beiden sind ein Paar.`,
    ),
    // The spot went up with this side two turns ago. Now it comes back down.
    { spot: ['U' + h, true], marks: mark },
  )
  s.claim(
    [...s.at(pair)].sort().join('') === [...('UF' + h)].sort().join(''),
    'the corner sits next to the edge',
  )
  s.claim(s.crossWhole(), 'the cross is whole in between')
  // Part 2: the same idea as a corner. Spot up, pair in, down together.
  s.turn(
    t('Pair to the side.', 'Das Paar zur Seite.'),
    t(
      'Edge and corner move over together. Now they’re out of the way of the front.',
      'Kante und Ecke rücken gemeinsam weg. So sind sie der Vorderseite nicht im Weg.',
    ),
    { spot: ['F' + h], marks: mark },
  )
  s.claim([...s.at(pair)].sort().join('') === [...('UB' + h)].sort().join(''), 'the pair moved aside')
  s.turn(
    t('Bring the spot up.', 'Den Platz holen.'),
    t(
      `The front turns the ${place('spot')} up, right in front of the pair.`,
      `Die Vorderseite dreht den ${place('Platz')} nach oben, direkt vor das Paar.`,
    ),
    { spot: ['F' + h, true], marks: mark },
  )
  s.turn(
    t('Slide the pair in.', 'Das Paar hineinschieben.'),
    t('Edge and corner move into the spot.', 'Kante und Ecke rücken in den Platz.'),
    { spot: ['UF'], marks: mark },
  )
  s.turn(
    t('Down together.', 'Zusammen nach unten.'),
    t(
      `The front turns back. The ${name('U')} side underneath is whole again.`,
      `Die Vorderseite dreht zurück. Die ${adj('U')} Seite unten ist wieder ganz.`,
    ),
    { spot: ['UF', true], marks: mark },
  )
  s.claim(s.whiteWhole(), 'the first layer is whole')
}

function insertEdge(s: Script) {
  const h = (s.hand = s.trick.id === 'car_left' ? 'L' : 'R')
  const w = name('U')
  s.key = 'insert_edge'
  s.name = plainName('bridge')
  const slot = 'F' + h
  const [a, b] = s.piece
  const centers: Mark[] = [
    { piece: a, tone: 'place' },
    { piece: b, tone: 'place' },
  ]
  s.claim([...s.toLocal(s.piece)].sort().join('') === [...slot].sort().join(''), 'the slot')
  s.open(edge())
  s.head(1, t('Its two colors tell you where it goes.', 'Ihre zwei Farben verraten den Platz.'))
  if (s.short)
    s.say(
      t(
        `${capital(name(a))} and ${name(b)}: its ${place('spot')} is in the middle row, between those two centers.`,
        `${colorName(a)} und ${colorName(b)}: Ihr ${place('Platz')} ist in der mittleren Reihe, zwischen diesen beiden Mitten.`,
      ),
      { marks: centers, spot: [slot], look: s.side },
    )
  else {
    s.say(t(`It has ${name(a)} and ${name(b)}.`, `Sie hat ${name(a)} und ${name(b)}.`))
    s.say(
      t(
        `Find the ${adj(a)} and the ${adj(b)} center. They’re outlined in blue.`,
        `Such die ${adj(a)} und die ${adj(b)} Mitte. Sie sind blau umrandet.`,
      ),
      { marks: centers, look: s.side },
    )
    s.say(
      t(
        `Right between them, in the middle row, is its ${place('spot')}.`,
        `Genau dazwischen, in der mittleren Reihe, ist ihr ${place('Platz')}.`,
      ),
      { marks: centers, spot: [slot], look: s.side },
    )
  }
  // After the setup the edge is at the top front: one color faces us, one faces up.
  const done = s.setup
  const frontColor = s.trick.frame[2]
  const topColor = s.piece.replace(frontColor, '')
  const purpose = t(
    `The edge’s side color should sit above its own center: ${name(frontColor)} above ${name(frontColor)}.`,
    `Die Farbe an der Seite der Kante soll über ihrer Mitte stehen: ${colorName(frontColor)} über ${colorName(frontColor)}.`,
  )
  if (s.setup)
    s.turn(t('Why?', 'Warum?'), purpose, { spot: [slot], marks: [{ piece: frontColor, tone: 'place' }] })
  else if (!s.short)
    s.say(
      t(
        `Its side color already sits above its own center: ${name(frontColor)} above ${name(frontColor)}.`,
        `Ihre Seitenfarbe steht schon über ihrer Mitte: ${colorName(frontColor)} über ${colorName(frontColor)}.`,
      ),
      { spot: [slot], marks: [{ piece: frontColor, tone: 'place' }] },
    )
  s.claim(s.sits('UF') && s.at(frontColor + topColor) === 'FU', 'side color above its center')
  s.claim(s.toLocal(topColor) === h, 'the top color belongs to the working side')
  const pair = s.occupant('DF' + h)
  s.claim(pair[0] === 'U', 'a white corner sits below the slot')
  const pairMark: Mark[] = [{ piece: pair, tone: 'arm' }]
  s.head(
    2,
    t(`Which side is the ${adj(topColor)} center on?`, `Auf welcher Seite ist die ${adj(topColor)} Mitte?`),
  )
  s.ask(
    s.short
      ? ''
      : t(
          `On top the edge shows ${name(topColor)}. That color tells you which way it has to go.`,
          `Oben zeigt die Kante ${colorName(topColor)}. Diese Farbe verrät dir, wohin sie muss.`,
        ),
    [capital(turnWords(t('left', 'links'))), capital(turnWords(t('right', 'rechts')))],
    h === 'L' ? 0 : 1,
    [
      t(
        `Exactly, on the ${turnWords(h === 'L' ? 'left' : 'right')}.`,
        `Genau, ${turnWords(h === 'L' ? 'links' : 'rechts')}.`,
      ),
      t(
        `So the edge has to go down to the ${turnWords(h === 'L' ? 'left' : 'right')}.`,
        `Die Kante muss also nach ${turnWords(h === 'L' ? 'links' : 'rechts')} unten.`,
      ),
    ],
    t(
      `Find the ${adj(topColor)} center. It’s outlined in blue.`,
      `Such die ${adj(topColor)} Mitte. Sie ist blau umrandet.`,
    ),
    t(
      'The side color goes above its center. The color on top tells you whether the edge goes left or right.',
      'Die Seitenfarbe kommt über ihre Mitte. Die Farbe oben zeigt dir, ob es nach links oder nach rechts geht.',
    ),
    { marks: [{ piece: topColor, tone: 'place' }], spot: [slot] },
  )
  if (!s.short) {
    s.head(3, t('Just turn it in?', 'Einfach hineindrehen?'))
    const wrong = s.demo(
      t(
        'The spot is right next to the edge. What happens if we simply turn the front?',
        'Der Platz ist direkt neben der Kante. Was passiert, wenn wir einfach die Vorderseite drehen?',
      ),
      h === 'L' ? "F'" : 'F',
      [
        t('That doesn’t work.', 'Das klappt nicht.'),
        t(
          `The edge is in, but the front has torn the ${w} side open underneath.`,
          `Die Kante sitzt zwar, aber die Vorderseite hat die ${adj('U')} Seite unten aufgerissen.`,
        ),
      ],
      { spot: [slot], marks: pairMark },
    )
    s.claim(pieceLocation(wrong, s.piece) === s.piece, 'the naive turn does place the edge')
    s.claim(side(wrong, 'U') !== 'U'.repeat(9), 'the naive turn opens the first layer')
    s.head(3, t('Here’s how it works: as a pair.', 'So geht es richtig: als Paar.'))
    s.say(
      t(
        `That way the ${w} side is whole again at the end.`,
        `So ist die ${adj('U')} Seite am Ende wieder ganz.`,
      ),
      {
        steps: [
          t(
            `Bring the ${armWord(w + ' corner')} below the spot up.`,
            `Die ${armWord(adj('U') + ' Ecke')} unter dem Platz nach oben holen.`,
          ),
          t('Put it next to the edge: a pair.', 'Sie neben die Kante legen: ein Paar.'),
          t(
            `Turn the pair into the ${place('spot')} together.`,
            `Das Paar gemeinsam in den ${place('Platz')} drehen.`,
          ),
        ],
        spot: [slot],
        marks: pairMark,
      },
    )
  }
  pairTurns(s, h, pair, t('the edge', 'die Kante'), true)
  s.claim(s.cursor - done === 8, 'eight turns')
  s.claim(s.home(), 'the edge is home')
  s.head(5, t('Check: is the edge in?', 'Schau nach: Sitzt die Kante?'))
  s.say('', {
    ticks: [
      coloredSides(a + b) + '.',
      t('The edge sits in the middle row.', 'Die Kante sitzt in der mittleren Reihe.'),
      t(`The ${w} side underneath is whole.`, `Die ${adj('U')} Seite unten ist ganz.`),
    ],
    look: s.side,
  })
}

function freeMiddle(s: Script) {
  const w = name('U'),
    y = name('D')
  s.hand = 'L'
  s.name = plainName('eject')
  const flipped = [...s.toLocal(s.piece)].sort().join('') === 'FL'
  s.claim(s.sits('FL'), 'the stuck edge is at the front left')
  s.open(
    edge(),
    flipped
      ? t('It’s in its spot, but flipped.', 'Sie sitzt an ihrem Platz, aber verkehrt herum.')
      : t('It’s stuck between the wrong centers.', 'Sie steckt zwischen den falschen Mitten.'),
  )
  s.head(1, t('This edge is stuck in the middle row.', 'Diese Kante steckt in der Mitte fest.'))
  s.say(
    t(
      `We bring it up to the top row. An edge with ${y} takes its place for now.`,
      `Wir holen sie in die obere Reihe. Eine Kante mit ${y} nimmt solange ihren Platz ein.`,
    ),
    { spot: ['FL'] },
  )
  const filler = s.occupant('UF', s.cursor + s.setup)
  const purpose = t(
    `An ${armWord('edge with ' + y)} should sit at the top front. It’s about to swap places with the stuck edge.`,
    `Vorne oben soll eine ${armWord('Kante mit ' + colorName('D'))} stehen. Sie tauscht gleich den Platz mit der festsitzenden Kante.`,
  )
  if (s.setup) s.turn(t('Why?', 'Warum?'), purpose, { spot: ['FL'], marks: [{ piece: filler, tone: 'arm' }] })
  s.claim(filler.includes('D'), 'a yellow edge is at the top front')
  const pair = s.occupant('DFL')
  s.claim(pair[0] === 'U', 'a white corner sits below the slot')
  s.head(
    2,
    t(
      'Do both colors of this edge match their centers?',
      'Passen beide Farben dieser Kante zu ihren Mitten?',
    ),
  )
  s.ask(
    s.short
      ? ''
      : t('Compare each color with the center next to it.', 'Vergleiche jede Farbe mit der Mitte daneben.'),
    [t('Yes', 'Ja'), t('No', 'Nein')],
    1,
    [t('Exactly.', 'Genau.'), t('That’s why it has to come out first.', 'Deshalb muss sie erst heraus.')],
    t(
      'Look at the two centers next to the outlined edge.',
      'Schau auf die zwei Mitten neben der umrandeten Kante.',
    ),
    t(
      'An edge in the middle row is only right when both colors match their centers.',
      'Eine Kante in der mittleren Reihe sitzt nur richtig, wenn beide Farben zu ihren Mitten passen.',
    ),
  )
  if (!s.short) {
    s.head(3, t('Another edge pushes it out.', 'Eine andere Kante schiebt sie heraus.'))
    s.say(
      t(
        `These are the same turns as for putting an edge in. The edge with ${y} goes in, and ours comes out.`,
        `Es sind dieselben Züge wie beim Einsetzen. Die Kante mit ${y} fährt hinein, und unsere kommt dabei heraus.`,
      ),
      { spot: ['FL'], marks: [{ piece: filler, tone: 'arm' }] },
    )
    s.say(
      t(
        `Our edge is free after only two turns. The rest repairs the ${w} side underneath.`,
        `Unsere Kante ist schon nach zwei Zügen frei. Der Rest repariert die ${adj('U')} Seite unten.`,
      ),
      { spot: ['FL'] },
    )
  }
  const before = s.cursor
  pairTurns(s, 'L', pair, t(`the edge with ${y}`, `die Kante mit ${y}`), false)
  s.claim(s.at(s.piece, before + 2).includes('U'), 'in the top row after two turns')
  s.claim(s.at().includes('U'), 'the edge ends in the top row')
  s.head(5, t('Check: is the edge free?', 'Schau nach: Ist die Kante frei?'))
  s.say(t('Next we’ll put it in properly.', 'Als Nächstes setzen wir sie richtig ein.'), {
    ticks: [
      t('The edge is now in the top row.', 'Die Kante liegt jetzt in der oberen Reihe.'),
      t(`The ${w} side underneath is whole.`, `Die ${adj('U')} Seite unten ist ganz.`),
    ],
    look: s.view(s.at()),
  })
}

// ---- everything else: a spell --------------------------------------------
// The last layer can't be argued from first principles in a sentence. Say
// what to look for, what will move and what stays, then walk the turns.
function spell(s: Script) {
  const { trick } = s
  const info = trickInfo(trick)
  const last = trick.stage >= 3
  s.name = trickTitle(trick.id)
  if (last && !s.short) {
    s.head(0, t('From here on, read the pattern.', 'Ab jetzt liest du das Muster.'))
    s.say(
      t(
        'For the last layer you don’t hunt for a single piece any more. You look at the pattern on top.',
        'In der letzten Ebene suchst du keinen einzelnen Stein mehr. Du schaust dir das Muster oben an.',
      ),
      { bare: true, look: 'right' },
    )
  }
  s.open(t('piece', 'Stein'))
  s.head(1, t('The goal', 'Das Ziel'))
  s.say(capital(info.purpose) + '.', { look: 'right' })
  s.head(2, t('How to spot it', 'So erkennst du es'))
  s.say(turnWords(info.spot), { look: 'right' })
  if (!s.short) {
    s.head(
      3,
      last
        ? t('A spell, not a single step', 'Ein Zauberspruch, kein einzelner Schritt')
        : t('Why this works', 'Warum das klappt'),
    )
    s.say(turnWords(info.why), { look: 'right' })
    if (last && s.seq.length > 3)
      s.say(
        t(
          'In between, the cube looks mixed up. That’s normal. Only after the last turn is everything back in place.',
          'Zwischendurch sieht der Würfel durcheinander aus. Das ist normal. Erst nach dem letzten Zug stimmt wieder alles.',
        ),
        { look: 'right' },
      )
  }
  s.head(4, '')
  s.seq.forEach((_, i) => s.turn(turnWords(trickBeat(trick, i + 1)) + '.', '', { look: 'right' }))
  s.head(5, t('Check', 'Prüfen'))
  s.say(
    t(
      'Compare your cube with the picture. Look at all six sides.',
      'Vergleiche deinen Würfel mit dem Bild. Schau auf alle sechs Seiten.',
    ),
    { look: 'right' },
  )
}

const scripts: Record<string, (s: Script) => void> = {
  line_up: lineUp,
  free_edge: freeEdge,
  lift,
  crane,
  make_room: makeRoom,
  burger_left: insertCorner,
  burger_right: insertCorner,
  burger_triple: cornerUp,
  free_corner: freeCorner,
  car_left: insertEdge,
  car_right: insertEdge,
  free_middle: freeMiddle,
}

// The idea a trick teaches. Mirror images share it, so they fade together.
export function lessonKey(engine: Engine, start: string, trick: Trick) {
  return teach(engine, start, trick, { short: true }).key
}

export function teach(engine: Engine, start: string, trick: Trick, options: Options = {}): Lesson {
  const run = (write: (s: Script) => void) => {
    const s = new Script(engine, start, trick, options)
    write(s)
    s.finish()
    return s
  }
  const lesson = (s: Script, bespoke: boolean, broken = s.broken, key = s.key): Lesson => ({
    key,
    name: s.name,
    hold: trick.hold,
    frames: s.frames,
    broken,
    bespoke,
    short: s.short,
  })
  const write = scripts[trick.id]
  if (!write) return lesson(run(spell), false)
  const s = run(write)
  // A claim failed on this cube. Don't say it; walk through the turns plainly.
  return s.broken.length ? lesson(run(spell), false, s.broken, s.key) : lesson(s, true)
}

// ---- what the learner sees -------------------------------------------------
// The first color's face as it looks when the cube is tipped back: the
// front row on top, left on the left.
export function underside(state: string, trick: Trick, turning = false) {
  const vector: Record<string, [number, number]> = { F: [0, 1], B: [0, -1], R: [1, 0], L: [-1, 0] }
  const [fx, fz] = vector[trick.frame[2]]
  const [lx, lz] = vector[trick.frame[4]]
  const face = side(state, 'U')
  let cells = ''
  for (let row = 0; row < 3; row++)
    for (let column = 0; column < 3; column++) {
      // Toward the front for the first row, toward the left for the first column.
      const x = fx * (1 - row) + lx * (1 - column)
      const z = fz * (1 - row) + lz * (1 - column)
      cells += face[4 + 3 * z + x]
    }
  const arms = [1, 3, 5, 7].filter((i) => cells[i] !== 'U').length
  const whole = trick.stage === 1 ? !arms : cells === 'U'.repeat(9)
  // In the middle of a trick an open first layer is the plan, not a mistake.
  const label =
    trick.stage === 1
      ? whole
        ? t('Cross whole', 'Kreuz ganz')
        : turning
          ? t('An arm is on its way', 'Ein Arm ist unterwegs')
          : arms === 1
            ? t('An arm is missing', 'Ein Arm fehlt')
            : t('Cross broken', 'Kreuz kaputt')
      : whole
        ? t(`${colorName('U')} side whole`, `${colorName('U')} ganz`)
        : turning
          ? t('Open for now', 'Kurz offen')
          : t(`${colorName('U')} side open`, `${colorName('U')} offen`)
  return `<div class="underside ${whole ? 'whole' : turning ? 'away' : 'open'}"><b>${t('Underside', 'Unterseite')}</b>${grid(cells)}<span>${label}</span></div>`
}

export function phaseBar(stage: number, phase: number) {
  const names = phaseNames()
  return `<div class="teach-phases" aria-label="${t('Lesson steps', 'Schritte der Lektion')}">
    <b>${stage < 7 ? stageName(stage) : ''}</b>
    <span class="now">${phase + 1}/6 · ${names[phase]}</span>
    <ol>${names.map((n, i) => `<li class="${i === phase ? 'now' : i < phase ? 'done' : ''}" title="${n}"></li>`).join('')}</ol>
  </div>`
}

const note = (text: string, tone = '', lead = '') =>
  text || lead ? `<p class="teach-note ${tone}">${lead ? `<b>${lead}</b> ` : ''}${text}</p>` : ''

// A new step starts with what we are about to build. Then comes the search.
export function huntView(h: Hunt, feedback: string, intro: boolean, extras: string) {
  const back = tool('hold', t('Back', 'Zurück'), 'ArrowLeft')
  if (intro)
    return `<div class="teach-copy hunting">
        <h2>${stageName(h.stage)}</h2>
        ${note(h.goal)}${holdLabel(h.hold)}
      </div>
      <div class="teach-links">${extras}</div>
      <div class="step-buttons teach-nav">${back}${next('hunt-go')}</div>`
  const what = feedback
    ? note(feedback, 'warn')
    : h.stuck
      ? note(h.stuck, '', t('What now?', 'Was jetzt?'))
      : `<p class="teach-note"><b>${t('What?', 'Was?')}</b> ${h.what} <b>${t('Where?', 'Wo?')}</b> ${h.where}</p>`
  return `<div class="teach-copy hunting">
      <h2>${h.title}</h2>
      ${what}
      <p class="teach-tip">${t('Tap it to pick it · Drag to look around', 'Antippen zum Wählen · Ziehen zum Umschauen')}</p>
    </div>
    <div class="teach-links">${extras}</div>
    <div class="step-buttons teach-nav">${back}${btn('recommend', t('Show me one', 'Zeig mir eine'), 'Lightbulb')}</div>`
}

export type Progress = { answer?: number; wrong?: number[]; tried?: boolean }
// Everything below the cube for one frame. Past sentences of the same
// headline stay in the document; narrow screens show only the current one.
export function lessonView(lesson: Lesson, index: number, progress: Progress, links: string, code = '') {
  const frame = lesson.frames[index]
  const group = lesson.frames.slice(0, index + 1).filter((f) => f.group === frame.group)
  const asking = frame.kind === 'ask'
  const answered = progress.answer !== undefined
  const correct = answered && progress.answer === frame.correct
  const line = (f: Frame, now: boolean) => {
    const shown = now && f.kind === 'demo' && progress.tried && f.result
    // An answered question leaves its answer behind, not the prompt.
    const told = f.kind === 'ask' && (!now || correct)
    const lead = shown ? f.result![0] : told ? f.right![0] : f.lead
    const text = shown
      ? f.result![1]
      : told
        ? f.right![1]
        : f.kind === 'demo'
          ? `${f.text} ${watch()}`
          : f.text
    if (!lead && !text) return ''
    return `<li class="${now ? 'now' : 'past'}${told ? ' good' : ''}"${now ? ' aria-current="step"' : ''}>${lead ? `<b>${lead}</b> ` : ''}${text}</li>`
  }
  const lines = group.map((f, i) => line(f, i === group.length - 1)).join('')
  const said = lines ? `<ol class="teach-lines">${lines}</ol>` : ''
  const steps = frame.steps
    ? `<ol class="teach-steps${frame.recap ? ' recap' : ''}">${frame.steps.map((s, i) => `<li><b>${i + 1}</b>${s}</li>`).join('')}</ol>`
    : ''
  const ticks = frame.ticks
    ? `<ul class="teach-ticks">${frame.ticks.map((s) => `<li><b>${icon('Check', 15)}</b>${s}</li>`).join('')}</ul>`
    : ''
  // With outcomes the choices are a small table: what you see, what follows.
  // A wrong guess leaves it, and the right one stays alone with its reason.
  const table = frame.outcomes
  const gone = (i: number) => !!table && (correct ? i !== frame.correct : !!progress.wrong?.includes(i))
  const choices = asking
    ? `<div class="teach-choices${table ? ' table' : ''}" data-count="${frame.choices!.length}">${frame
        .choices!.map((label, i) =>
          gone(i)
            ? ''
            : `<button class="btn${progress.answer === i ? (i === frame.correct ? ' correct' : ' wrong') : ''}" data-action="teach-answer-${i}" ${correct ? 'disabled' : ''}>${
                table ? `<b>${label}</b>${icon('ArrowRight', 17)}<span>${table[i]}</span>` : label
              }</button>`,
        )
        .join('')}</div>`
    : ''
  const retry = asking && answered && !correct ? note(frame.retry!, 'warn') : ''
  // Ask, then answer: the choices sit between the prompt and its feedback.
  const body = asking
    ? correct
      ? choices + said
      : (answered ? '' : said) + choices + retry
    : steps + said + ticks
  const copy = `<div class="teach-copy" data-kind="${frame.kind}" data-phase="${frame.phase}">
      ${frame.chip ? `<span class="goal">${frame.chip}${code ? `<code>${code}</code>` : ''}</span>` : ''}
      <h2>${frame.title}</h2>${frame.grip ? holdLabel(lesson.hold) : ''}
      ${body}
      ${frame.nick && (!asking || correct) ? `<p class="teach-nick">${t('Nickname', 'Merkname')}: ${frame.nick}</p>` : ''}
    </div>
    <div class="teach-links">${links}</div>`
  const last = index === lesson.frames.length - 1
  const forward =
    frame.kind === 'turn'
      ? next('advance', t('I did it!', 'Geschafft!'))
      : frame.kind === 'demo' && !progress.tried
        ? next('teach-try', t('Try it', 'Ausprobieren'))
        : next('teach-next', last ? t('Done', 'Fertig') : t('Next', 'Weiter'), asking && !correct)
  const nav = `<div class="step-buttons teach-nav">${tool('prev', t('Back', 'Zurück'), 'ArrowLeft')}${forward}</div>`
  return { copy, nav }
}
