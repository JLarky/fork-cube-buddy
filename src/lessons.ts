import { type Engine, type RGB, solved } from './engine'
import { colorName, t } from './ui'
import { patterns } from './patterns'
import { pieceLocation } from './cube'

export type Turn = { step: number; total: number; stage: number; goal: string; piece: string; move: string }
export type Progress = {
  start: string
  index: number
  practice: boolean
  palette?: RGB[]
  route?: { moves: string; target: string; pattern?: string }
}
export function plan(engine: Engine, progress: Progress) {
  const { route } = progress
  const lessons = route
    ? [{ stage: 7, goal: route.pattern ?? 'fast', piece: '', moves: route.moves }]
    : engine.solve(progress.start)
  if (!lessons) throw Error('Invalid cube')
  const timeline = [progress.start],
    turns: Turn[] = []
  for (const { moves, stage, goal, piece } of lessons) {
    if (!moves) continue
    const group = moves.split(' ')
    if (group.some((move) => !/^[URFDLB]['2]?$/.test(move))) throw Error('Invalid move')
    group.forEach((move, i) => {
      turns.push({ step: i + 1, total: group.length, stage, goal, piece, move })
      timeline.push(engine.apply(timeline.at(-1)!, move))
    })
  }
  if (timeline.at(-1) !== (route?.target ?? solved)) throw Error('Incomplete solution')
  return { timeline, turns, progress }
}

export function stageName(stage: number, goal?: string) {
  if (stage === 7) return patterns.find((p) => p.id === goal)?.name() ?? t('Fast solve', 'Schnell lösen')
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
  const { goal, piece, step, total } = turn
  const u = colorName('U'),
    d = colorName('D')
  if (piece) {
    const from = pieceLocation(before, piece)
    const to = pieceLocation(after, piece)
    const colors = [...piece].map(colorName).join(' + ')
    if (to === piece && from !== to && goal !== 'yellow_twist') {
      return piece.length === 2
        ? t(
            `This turn puts the ${colors} edge in its home. See how both colors line up with their centers?`,
            `Jetzt kommt die Kante ${colors} an ihren Platz. Siehst du, wie beide Farben zu ihren Mitten passen?`,
          )
        : t(
            `This brings the ${colors} corner home. All three colors will match their sides!`,
            `So kommt die Ecke ${colors} an ihren Platz. Alle drei Farben passen dann zu ihren Seiten!`,
          )
    }
    if (step > 1 && from === to && step === total) {
      return t(
        'Our piece stays put. This turn puts the pieces we moved out of the way back in place.',
        'Unser Stein bleibt stehen. Jetzt bringen wir die Steine zurück, die wir aus dem Weg gedreht haben.',
      )
    }
    if ((goal === 'white_corner' || goal === 'middle_edge') && step === 1 && turn.move[0] === 'D') {
      return t(
        `We slide ${colors} along the bottom to line it up. That way the pieces on top stay safe.`,
        `Wir schieben ${colors} unten an die richtige Stelle. So bleiben die Steine oben an ihrem Platz.`,
      )
    }
    if (goal === 'yellow_twist' && to[0] === 'D' && step === total) {
      return t(
        `Now ${d.toLowerCase()} points down. We can leave this corner alone!`,
        `Jetzt zeigt ${d} nach unten. Diese Ecke ist fertig!`,
      )
    }
  }
  switch (goal) {
    case 'white_edge':
      return t(
        `A piece with two colors is an edge. Let’s put its ${u.toLowerCase()} square next to the ${u.toLowerCase()} center. Its other color has to match the side, too!`,
        `Ein Stein mit zwei Farben heißt Kante. Lege ${u} neben die Mitte in ${u}. Die andere Farbe muss auch zur Seite passen!`,
      )
    case 'white_corner':
      return t(
        'A corner has three colors. It belongs between the three centers of those colors. We’ll open a space, slide it in and close it again.',
        'Eine Ecke hat drei Farben. Sie gehört zwischen die drei passenden Mitten. Wir machen Platz, schieben die Ecke hinein und schließen die Lücke wieder.',
      )
    case 'free_corner':
      return t(
        'This corner is stuck the wrong way. Let’s bring it down so it can go back up the right way.',
        'Diese Ecke steckt falsch drin. Wir holen sie nach unten, damit sie richtig nach oben kann.',
      )
    case 'middle_edge':
      return t(
        `An edge without ${u.toLowerCase()} or ${d.toLowerCase()} belongs in the middle row. Let’s tuck it between its two matching centers.`,
        `Eine Kante ohne ${u} und ${d} gehört in die mittlere Reihe. Wir schieben sie zwischen die zwei passenden Mitten.`,
      )
    case 'free_middle':
      return t(
        'This edge is in the wrong spot. Let’s push it out so we can put it back the right way.',
        'Diese Kante sitzt falsch. Wir schieben sie heraus und setzen sie dann richtig ein.',
      )
    case 'yellow_cross':
      return t(
        `Look underneath. We want four ${d.toLowerCase()} edges around the ${d.toLowerCase()} center. This trick flips edges to make the cross.`,
        `Schau unten nach. Wir möchten vier Kanten in ${d} um die passende Mitte. Dieser Trick kippt Kanten für das Kreuz um.`,
      )
    case 'yellow_edges':
      return t(
        `The ${d.toLowerCase()} cross is ready. Now we’re moving its edges around so their other colors match the sides.`,
        `Das Kreuz in ${d} ist fertig. Wir verschieben die Kanten, damit ihre anderen Farben zu den Seiten passen.`,
      )
    case 'yellow_positions':
      return t(
        `Let’s move the corners between their matching centers. It’s okay if ${d.toLowerCase()} still points sideways.`,
        `Wir schieben die Ecken zwischen die passenden Mitten. ${d} darf noch zur Seite zeigen.`,
      )
    case 'yellow_twist':
      return t(
        `We twist one corner at a time until ${d.toLowerCase()} faces down. Some pieces will look mixed up. Keep going and they’ll come back!`,
        `Wir drehen eine Ecke nach der anderen mit ${d} nach unten. Ein paar Steine geraten durcheinander. Mach weiter, sie kommen zurück!`,
      )
    case 'finish':
      return t(
        `All the ${d.toLowerCase()} squares face down. Just line up the bottom row with the sides!`,
        `Alle Felder in ${d} zeigen nach unten. Jetzt muss die unterste Reihe noch zu den Seiten passen!`,
      )
  }
  throw Error('Unknown lesson')
}

export function instruction(move: string) {
  const reverse = move.endsWith("'")
  const direction: Record<string, string> = {
    U: reverse
      ? t('Slide the top to the right', 'Dreh die obere Reihe nach rechts')
      : t('Slide the top to the left', 'Dreh die obere Reihe nach links'),
    D: reverse
      ? t('Slide the bottom to the left', 'Dreh die untere Reihe nach links')
      : t('Slide the bottom to the right', 'Dreh die untere Reihe nach rechts'),
    R: reverse
      ? t('Turn the right side down', 'Dreh die rechte Seite nach unten')
      : t('Turn the right side up', 'Dreh die rechte Seite nach oben'),
    L: reverse
      ? t('Turn the left side up', 'Dreh die linke Seite nach oben')
      : t('Turn the left side down', 'Dreh die linke Seite nach unten'),
    F: reverse
      ? t('Turn the front face counterclockwise', 'Dreh die Vorderseite gegen den Uhrzeigersinn')
      : t('Turn the front face clockwise', 'Dreh die Vorderseite im Uhrzeigersinn'),
    B: reverse
      ? t('Move the top of the back face to the right', 'Dreh die hintere Seite oben nach rechts')
      : t('Move the top of the back face to the left', 'Dreh die hintere Seite oben nach links'),
  }
  return direction[move[0]] + (move.endsWith('2') ? t(' twice.', ' – zweimal.') : '.')
}

export function milestone(stage: number) {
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
