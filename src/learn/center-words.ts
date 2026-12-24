import { colorName, german, t } from '../ui'
import { centerOf } from './big-visibility'
import type { CenterPlan, CenterStep } from './centers'

export const isCenter = (step: CenterPlan['steps'][number] | undefined): step is CenterStep => !!step && 'center' in step
const list = (colors: string) => new Intl.ListFormat(t('en', 'de'))
  .format([...colors].map((c, i) => i && !german ? colorName(c).toLowerCase() : colorName(c)))

export function gripWords({ states, steps }: CenterPlan, index: number, { center, partner }: CenterStep) {
  const front = colorName(centerOf(states[index + 1], 'F')), color = colorName(center)
  const before = steps[index - 1]
  const done = before && (isCenter(before) ? before.center : 'U')
  return {
    title: t(`Turn your whole cube so ${color.toLowerCase()} is on top`, `Dreh den ganzen Würfel, bis ${color} oben ist`),
    text: (done ? t(`The ${colorName(done).toLowerCase()} center is done. `, `Die Mitte in ${colorName(done)} ist fertig. `) : '') +
      (partner
        ? t(`Only ${list(center + partner).toLowerCase()} are left. Solve them together, with ${front.toLowerCase()} facing you.`, `Jetzt fehlen nur noch ${list(center + partner)}. Löse beide zusammen, mit ${front} nach vorn.`)
        : t(`Next is ${color.toLowerCase()}, with ${front.toLowerCase()} facing you. Don’t turn any layers.`, `Als Nächstes kommt ${color}, mit ${front} nach vorn. Dreh dabei keine einzelne Ebene.`)),
    label: t(`${color} is on top`, `${color} ist oben`),
  }
}

// What a turn is for, from yellow on.
export function centerWords({ states, steps }: CenterPlan, index: number, step: CenterStep) {
  const { goal, center, partner, part, parts, focus, face, repaired, finished, wrong } = step
  const it = focus.length > 1 ? t('the marked pieces', 'die markierten Steine') : t('the marked piece', 'den markierten Stein')
  const side = face === 'F' ? t('front', 'Vorderseite') : face === 'R' ? t('right side', 'rechte Seite') : t('top', 'Oberseite')
  const are = (colors: string) => t(colors.length > 1 ? 'are' : 'is', colors.length > 1 ? 'sind' : 'ist')
  switch (goal) {
    case 'gap': return t(`Turn the top to make room for ${it}.`, `Dreh die Oberseite, um Platz für ${it} zu machen.`)
    case 'show': return t('Bring a marked piece to where you can see it.', 'Hol einen markierten Stein dahin, wo du ihn sehen kannst.')
    case 'ready': return t('Join the marked pieces. Now you have a line of three.', 'Verbinde die markierten Steine. Jetzt hast du eine Dreierlinie.')
    case 'align': return t(`Line up ${it} for the next turns.`, `Richte ${it} für die nächsten Züge aus.`)
    case 'slide': {
      const ends = centerOf(states[index], 'L') + centerOf(states[index], 'R')
      return (finished ? t(`This slides ${it} into the gap on top.`, `So kommen ${it} in die Lücke oben.`)
        : t('This brings a marked piece to the top.', 'So kommt ein markierter Stein nach oben.')) +
        ' ' + t(`${list(ends)} only spin and stay whole.`, `${list(ends)} drehen sich nur und bleiben ganz.`)
    }
    case 'over': return step.story === 'line' ? t('A line faces a line. Bring two layers over.', 'Eine Linie liegt der anderen gegenüber. Hol zwei Ebenen herüber.')
      : step.story === 'join' ? t('Bring two layers over. Then three on top are in a row.', 'Hol zwei Ebenen herüber. Dann liegen oben drei in einer Reihe.')
      : step.story === 'room' ? t(`Bring two layers over, to make room for ${it}.`, `Hol zwei Ebenen herüber, um Platz für ${it} zu machen.`)
      : step.story === 'one' ? t('Bring two layers over. They carry a marked piece.', 'Hol zwei Ebenen herüber. Sie bringen einen markierten Stein mit.')
      : t(`Bring two layers over. They carry ${it}.`, `Hol zwei Ebenen herüber. Sie bringen ${it} mit.`)
    case 'turn': return step.story === 'stay'
      ? t(`Turn the ${side}, so ${it} can stay there when the layers go back.`, `Dreh die ${side}, damit die Ebenen ${it} nicht wieder mitnehmen.`)
      : step.story === 'go'
        ? t(`Turn the ${side}, so the layers take ${it} back with them.`, `Dreh die ${side}, damit die Ebenen ${it} mit zurücknehmen.`)
        : t(`Turn the ${side} to put ${it} in place.`, `Dreh die ${side}, um ${it} an die richtige Stelle zu bringen.`)
    case 'back': {
      const next = steps[index + 1]
      if (isCenter(next) && next.goal === 'back') return t('Put the first two layers back.', 'Dreh die ersten zwei Ebenen zurück.')
      const left = parts - part
      return [
        t('Put the layers back.', 'Dreh die Ebenen zurück.'),
        repaired && t(`${list(repaired)} ${are(repaired)} whole again.`, `${list(repaired)} ${are(repaired)} wieder ganz.`),
        !repaired && step.lines && t('The finished lines are whole again.', 'Die fertigen Linien sind wieder ganz.'),
        finished && (partner ? t('Both centers are done!', 'Beide Mitten sind fertig!')
          : part === parts ? t(`The ${colorName(center).toLowerCase()} center is done!`, `Die Mitte in ${colorName(center)} ist fertig!`)
          : t(`Line ${part} is done.`, `Linie ${part} ist fertig.`)),
        wrong === 'line' ? t('The wrong pieces are now in a line: one easy round is left.', 'Die falschen Steine liegen jetzt in einer Linie: Es fehlt nur noch eine leichte Runde.')
          : wrong && (left === 1 ? t('One more round.', 'Noch eine Runde.') : t(`${left} more rounds.`, `Noch ${left} Runden.`)),
      ].filter(Boolean).join(' ')
    }
  }
}
