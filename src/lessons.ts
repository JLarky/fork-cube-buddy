import { afterHold, rotation, turnFixed, widthOf } from './shuffle-hold'
import { type Engine, type Lesson, type Trick, type RGB, faces, solved } from './engine'
import { colorName, t } from './ui'
import { sizeOf, turnBig } from './big-moves'
import { phrase, type Move, type Cue, type LayerMove } from './lines'
import type { Drill } from './practice'
import { findPattern } from './patterns'
import { pieceLocation } from './cube'
import { coaching, type Beat } from './coach'
import { local as inHold } from './learn/method'

export type Turn = {
  hold?: string
  targetHold?: string
  step: number
  total: number
  stage: number
  goal: string
  piece: string
  move: Move | LayerMove // canonical for simulation, rendering and live matching
  local: Move | LayerMove // relative to the centers the child is holding up and in front
  trick?: Trick
  guided?: Trick // explanation only; never change the guide’s grip or route
  beat?: Beat
}
export type Progress = {
  start: string
  index: number
  practice: false | 'demo' | 'pll' | Drill
  palette?: RGB[]
  lessons?: Lesson[]
  corrections?: { moves: string[]; returning: boolean }
  regrasp?: { index: number; hold: string; beforeUndo?: true }
  choosing?: boolean
  // `shuffle` leads to a mixed cube, not a solved one. Otherwise a big cube's route turns it into a 3x3 first: that takes `split` turns.
  route?: { moves: string; target: string; optimal?: boolean; split?: number } & Kind
}
// `learn` says that Learn v2 started this shuffle: the page to go back to, or '' for a lesson with the first cube.
// `hold` is how they already hold the 3x3 then, the centers on top and in front.
export type Kind = {
  pattern?: string; shuffle?: boolean; fromHome?: boolean; learn?: string; hold?: string
  ask?: number // at this turn nobody knows yet that they hold it like that
  offset?: number // turns counted before a shuffle restarted from a scanned cube
}
export const isBig = (state: string) => state.length > 54
export function plan(engine: Engine, progress: Progress) {
  const { route, practice } = progress
  const drill = typeof practice === 'object' ? practice : undefined
  const preparing = practice === 'pll' || (!!drill && route?.target !== solved)
  const big = isBig(progress.start)
  const all = route?.moves.split(' ') ?? []
  const lessons: Lesson[] | null = route && big && !route.shuffle
    ? [
        { stage: 7, goal: 'reduce', piece: '', moves: all.slice(0, route.split).join(' ') },
        { stage: 8, goal: 'like3', piece: '', moves: all.slice(route.split).join(' ') },
      ]
    : route
    ? [
        {
          stage: 7,
          goal: route.shuffle ? 'shuffle' : practice === 'pll' ? 'pll' : preparing ? 'mix' : drill ? 'answer' : (route.pattern ?? 'fast'),
          piece: '',
          moves: route.moves,
        },
      ]
    : (progress.lessons ?? engine.solve(progress.start))
  if (!lessons) throw Error('Invalid cube')
  const timeline = [progress.start],
    turns: Turn[] = []
  const n = sizeOf(progress.start)
  let hold = route?.hold ?? 'UF'
  for (const { moves, stage, goal, piece, trick } of lessons) {
    if (!moves) continue
    const group = moves.split(' ')
    const layer = big ? /^([3-6]?[URFDLB]w|[23]?[URFDLB])['2]?$/ : /^[URFDLB]['2]?$/
    if (group.some(move => !(route?.shuffle && rotation(move)) && (!layer.test(move) || widthOf(move) >= n)))
      throw Error('Invalid move')
    const start = timeline.length - 1
    for (const move of group) {
      const state = timeline.at(-1)!
      if (rotation(move)) timeline.push(state)
      else if (big) timeline.push(route?.shuffle ? turnFixed(state, move) : turnBig(state, move))
      else timeline.push(engine.apply(state, move))
    }
    const beats = route || trick ? [] : coaching(goal, group, piece, timeline.slice(start))
    const guided = beats.length
      ? (engine.guided(timeline[start], goal, piece, moves) ?? undefined)
      : undefined
    group.forEach((move, i) => {
      const before = hold
      const local = route ? (inHold(before, move) as Move) : localMove(move, trick)
      if (route?.shuffle) hold = afterHold(n, before, local)
      turns.push({
        hold: route ? before : undefined, targetHold: rotation(move) ? hold : undefined,
        step: i + 1,
        total: group.length,
        stage,
        goal,
        piece,
        move: move as Move,
        local,
        trick,
        guided,
        beat: beats[i],
      })
    })
  }
  if (timeline.at(-1) !== (route?.target ?? solved)) throw Error('Incomplete solution')
  return { timeline, turns, lessons, progress, drill, preparing, endHold: hold }
}

export function inverse(moves: string) {
  return moves
    .split(' ')
    .reverse()
    .map((m) => (m.endsWith('2') ? m : m.length === 1 ? m + "'" : m[0]))
    .join(' ')
}

export function canPick(turns: Turn[], index: number) {
  const turn = turns[index]
  // The guided final twists borrow pieces from the first two layers. Only
  // the start of the entire routine is a safe place to change strategy.
  return (
    turn?.step === 1 && turn.stage < 7 && (!!turn.trick || turn.stage !== 6 || turns[index - 1]?.stage !== 6)
  )
}

export function localMove(move: string, trick?: Trick): Move {
  return (trick ? faces[trick.frame.indexOf(move[0])] + move.slice(1) : move) as Move
}

export function trickLesson(trick: Trick): Lesson {
  const { stage, goal, pieces, setup, moves, frame } = trick
  const sequence = [setup, moves]
    .filter(Boolean)
    .join(' ')
    .replace(/[URFDLB]/g, (f) => frame[faces.indexOf(f)])
  return { stage, goal, piece: pieces[0] ?? '', moves: sequence, trick }
}

// Branch only at a lesson boundary. Never reconstruct the child's history
// from the scramble: several routes can reach exactly the same cube.
export function branch(engine: Engine, session: ReturnType<typeof plan>, choice?: Trick) {
  const { timeline, turns, lessons, progress } = session
  const { index } = progress
  if (progress.route || !canPick(turns, index)) throw Error('Not a decision point')
  const prefix = lessons.slice(0, turns.slice(0, index).filter((turn) => turn.step === 1).length)
  const state = timeline[index]
  if (choice) {
    const selected = trickLesson(choice)
    const rest = engine.suggest(engine.apply(state, selected.moves))
    if (!rest) return null
    prefix.push(selected, ...rest.map(trickLesson))
  } else {
    prefix.push(...engine.solve(state)!)
  }
  return plan(engine, { ...progress, lessons: prefix, choosing: false })
}

export function stageName(stage: number, goal?: string) {
  if (goal === 'pll') return t('PLL setup', 'PLL vorbereiten')
  if (goal === 'mix') return t('Mix your cube', 'Würfel mischen')
  if (goal === 'shuffle') return t('Shuffle', 'Mischen')
  if (goal === 'answer') return t('Solve it', 'Würfel lösen')
  if (goal === 'reduce') return t('Make it a 3×3', 'Mach einen 3×3 daraus')
  if (goal === 'like3') return t('Finish like a 3×3', 'Fertig wie beim 3×3')
  if (stage === 7) return findPattern(goal)?.name() ?? t('Fast solve', 'Schnell lösen')
  const u = colorName('U'),
    d = colorName('D')
  return [
    t(`${u} cross`, u === 'Weiß' ? 'Weißes Kreuz' : `Kreuz in ${u}`),
    t(`${u} corners`, u === 'Weiß' ? 'Weiße Ecken' : `Ecken in ${u}`),
    t('Middle row', 'Mittlere Reihe'),
    t(`${d} cross`, d === 'Gelb' ? 'Gelbes Kreuz' : `Kreuz in ${d}`),
    t(`${d} edges`, d === 'Gelb' ? 'Gelbe Kanten' : `Kanten in ${d}`),
    t('Last corners', 'Letzte Ecken'),
    t('Final twists', 'Letzte Drehungen'),
  ][stage]
}
export function explain(turn: Turn, before: string, after: string) {
  const why = (cue: Cue, en: string, de: string) => ({ cue, text: t(en, de) })
  const { goal, piece, step, total } = turn
  const u = colorName('U'),
    d = colorName('D')
  if (piece) {
    const from = pieceLocation(before, piece)
    const to = pieceLocation(after, piece)
    const colors = [...piece].map(colorName).join(' + ')
    if (to === piece && from !== to && goal !== 'yellow_twist') {
      return piece.length === 2
        ? why(
            'edgeHome',
            `This turn puts the ${colors} edge in place. See how both colors line up with their centers?`,
            `Jetzt kommt die Kante ${colors} an ihren Platz. Siehst du, wie beide Farben zu den Mittelsteinen passen?`,
          )
        : why(
            'cornerHome',
            `This brings the ${colors} corner into place. All three colors will match their sides!`,
            `So kommt die Ecke ${colors} an ihren Platz. Alle drei Farben passen dann zu ihren Seiten!`,
          )
    }
    if (step > 1 && from === to && step === total) {
      return why(
        'stays',
        'Our piece stays put. This turn puts the pieces we moved out of the way back in place.',
        'Unser Stein bleibt stehen. Jetzt bringen wir die Steine zurück, die wir aus dem Weg gedreht haben.',
      )
    }
    if ((goal === 'white_corner' || goal === 'middle_edge') && step === 1 && turn.move[0] === 'D') {
      return why(
        'slide',
        `We slide ${colors} along the bottom to line it up. That way the pieces on top stay safe.`,
        `Wir schieben ${colors} unten an die richtige Stelle. So bleiben die Steine oben an ihrem Platz.`,
      )
    }
    if (goal === 'yellow_twist' && to[0] === 'D' && step === total) {
      return why(
        'twisted',
        `Now ${d.toLowerCase()} points down. We can leave this corner alone!`,
        `Jetzt zeigt ${d} nach unten. Diese Ecke ist fertig!`,
      )
    }
  }
  switch (goal) {
    case 'white_edge':
      return why(
        'white_edge',
        `A piece with two colors is an edge. Let’s put its ${u.toLowerCase()} square next to the ${u.toLowerCase()} center. Its other color has to match the side, too!`,
        `Ein Stein mit zwei Farben heißt Kante. Lege ${u} neben die Mitte in ${u}. Die andere Farbe muss auch zur Seite passen!`,
      )
    case 'white_corner':
      return why(
        'white_corner',
        'A corner has three colors. It belongs between the three centers of those colors. Slide it into place and turn the side back.',
        'Eine Ecke hat drei Farben. Sie gehört zwischen die drei passenden Mittelsteine. Schieb die Ecke an ihren Platz und dreh die Seite zurück.',
      )
    case 'free_corner':
      return why(
        'free_corner',
        'This corner is stuck the wrong way. Let’s bring it down so it can go back up the right way.',
        'Diese Ecke steckt falsch drin. Wir holen sie nach unten, damit sie richtig nach oben kann.',
      )
    case 'middle_edge':
      return why(
        'middle_edge',
        `An edge without ${u.toLowerCase()} or ${d.toLowerCase()} belongs in the middle row. Let’s tuck it between its two matching centers.`,
        `Eine Kante ohne ${u} und ${d} gehört in die mittlere Reihe. Wir schieben sie zwischen die zwei passenden Mittelsteine.`,
      )
    case 'free_middle':
      return why(
        'free_middle',
        'This edge is in the wrong spot. Let’s push it out so we can put it back the right way.',
        'Diese Kante sitzt falsch. Wir schieben sie heraus und setzen sie dann richtig ein.',
      )
    case 'yellow_cross':
      return why(
        'yellow_cross',
        `Look underneath. We want four ${d.toLowerCase()} edges around the ${d.toLowerCase()} center. We’ll flip two edges to make the cross.`,
        `Schau unten nach. Wir möchten vier Kanten in ${d} um die passende Mitte. Dafür drehen wir zwei Kanten um.`,
      )
    case 'yellow_edges':
      return why(
        'yellow_edges',
        `The ${d.toLowerCase()} cross is ready. Now we’re moving its edges around so their other colors match the sides.`,
        `Das Kreuz in ${d} ist fertig. Wir verschieben die Kanten, damit ihre anderen Farben zu den Seiten passen.`,
      )
    case 'yellow_positions':
      return why(
        'yellow_positions',
        `Let’s move the corners between their matching centers. It’s okay if ${d.toLowerCase()} still points sideways.`,
        `Wir schieben die Ecken zwischen die passenden Mittelsteine. ${d} darf noch zur Seite zeigen.`,
      )
    case 'yellow_twist':
      return why(
        'yellow_twist',
        `We twist one corner at a time until ${d.toLowerCase()} faces down. Some pieces will look mixed up. Keep going and they’ll come back!`,
        `Wir drehen eine Ecke nach der anderen mit ${d} nach unten. Ein paar Steine geraten durcheinander. Mach weiter, sie kommen zurück!`,
      )
    case 'finish':
      return why(
        'finish',
        `All the ${d.toLowerCase()} squares face down. Just line up the bottom row with the sides!`,
        `Alle Felder in ${d} zeigen nach unten. Jetzt muss die unterste Reihe noch zu den Seiten passen!`,
      )
  }
  throw Error('Unknown lesson')
}

export function gripInstruction(hold: string) {
  const [up, front] = [...hold].map(colorName)
  return t(`Turn the whole cube so ${up.toLowerCase()} is on top and ${front.toLowerCase()} is in front.`,
    `Dreh den ganzen Würfel, bis ${up} oben und ${front} vorne ist.`)
}

export function instruction(move: Move | LayerMove) {
  const [en, de] = phrase(move)
  return t(en, de)
}

export function milestone(stage: number) {
  if (stage === 7)
    return t(
      'Every center is one color and the edges are paired. From now on it turns like a 3×3: only the outer layers.',
      'Jede Mitte hat eine Farbe und die Kanten sind gepaart. Ab jetzt ist es ein 3×3: Nur die äußeren Ebenen drehen sich.',
    )
  const u = colorName('U'),
    d = colorName('D')
  return [
    t(
      `Can you see the ${u.toLowerCase()} cross? Each arm matches a side center.`,
      `Siehst du das Kreuz in ${u}? Jeder Arm passt zu einer Mitte an der Seite.`,
    ),
    t(
      `All nine squares on top are ${u.toLowerCase()}. The first row on every side matches, too!`,
      `Alle neun Felder oben haben die Farbe ${u}. Auch die erste Reihe an jeder Seite passt!`,
    ),
    t(
      `Two whole rows are done! Now we can work on the ${d.toLowerCase()} layer.`,
      `Zwei ganze Reihen sind fertig! Jetzt kommt die Ebene in ${d}.`,
    ),
    t(
      `Peek underneath. ${d} makes a cross, just like ${u.toLowerCase()} on top!`,
      `Schau unten nach. ${d} bildet ein Kreuz, genau wie ${u} oben!`,
    ),
    t(
      'Check the middle stripe on each side. All three squares match!',
      'Schau auf den mittleren Streifen jeder Seite. Alle drei Felder passen zusammen!',
    ),
    t(
      'Every corner is in the right spot. Now we just need to turn them the right way.',
      'Jede Ecke ist am richtigen Platz. Jetzt drehen wir sie noch richtig herum.',
    ),
  ][stage]
}
