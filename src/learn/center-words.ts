import { colorName, german, t } from '../ui'
import { centerOf } from './big-visibility'
import type { CenterPlan, CenterStep } from './centers'

type Step = CenterPlan['steps'][number]
export const isCenter = (step: Step | undefined): step is CenterStep => !!step && 'center' in step
export const isFind = (step: Step | undefined): step is CenterStep => step?.goal === 'find'
export const isGrip = (step: Step | undefined) => step?.goal === 'grip'

const lower = (face: string) => colorName(face).toLowerCase()
// "2 in front and 1 on the right"
function where(slots: number[], n: number) {
  const names: Record<string, string> = {
    U: t('on top', 'oben'), F: t('in front', 'vorne'), R: t('on the right', 'rechts'),
    L: t('on the left', 'links'), B: t('at the back', 'hinten'), D: t('on the bottom', 'unten'),
  }
  const parts = [...'UFRLBD'].flatMap(f => {
    const many = slots.filter(s => Math.floor(s / (n * n)) === 'URFDLB'.indexOf(f)).length
    const count = [t('one', 'einen'), t('two', 'zwei'), t('three', 'drei'), t('four', 'vier'), t('five', 'fünf')][many - 1]
    return many ? [`${count} ${names[f]}`] : []
  })
  return { parts, text: new Intl.ListFormat(t('en', 'de')).format(parts) }
}

// Before a line: which pieces, and on which sides to look.
export function findWords({ n, steps }: CenterPlan, index: number, { center, partner, part, parts, focus }: CenterStep) {
  const color = lower(center), { parts: sides, text } = where(focus, n)
  const one = focus.length === 1
  const look = sides.length === 1 && !one
    ? t(`${focus.length === 2 ? 'Both' : 'All of them'} are ${text.replace(/^\S+ /, '')}.`, `${focus.length === 2 ? 'Beide' : 'Alle'} sind ${text.replace(/^\S+ /, '')}.`)
    : t(`Look for ${text}.`, `Such ${text}.`)
  if (partner) return {
    title: t(`Find the ${color} ${one ? 'piece' : 'pieces'} for round ${part}`, `Finde ${colorName(center)} für Runde ${part}`),
    text: `${look} ${t('They trade places with pieces on top.', 'Sie tauschen den Platz mit Steinen oben.')}`,
  }
  const first = steps.slice(0, index).every(s => !isCenter(s) || s.center !== center || s.goal === 'grip')
  return {
    title: t(`Find the pieces for ${color} line ${part}`, `Finde die Steine für Linie ${part} in ${colorName(center)}`),
    text: `${look} ${part > 1 || !first ? '' : t('This line goes through the middle.', 'Diese Linie geht durch die Mitte.')}`.trim() +
      (part === parts && parts > 1 ? ' ' + t('It’s the last line.', 'Es ist die letzte Linie.') : ''),
  }
}

// A whole-cube turn in the middle of a line.
export function turnWords({ states, steps, n }: CenterPlan, index: number) {
  const [from, state] = [states[index], states[index + 1]]
  const [top, front] = [...'UF'].map(f => centerOf(state, f)), before = centerOf(from, 'U')
  const next = steps[index + 1], white = !!next && !isCenter(next) && next.goal !== 'first'
  const title = top === before ? t(`Turn your whole cube so ${lower(front)} is in front`, `Dreh den ganzen Würfel, bis ${colorName(front)} vorne ist`)
    : top === 'U' ? t(`Turn your whole cube so white is on top and ${lower(front)} is in front`, `Dreh den ganzen Würfel, bis Weiß oben und ${colorName(front)} vorne ist`)
    : centerOf(state, 'R') === 'U' ? t(`Turn your whole cube so white is on the right and ${lower(top)} is on top`, `Dreh den ganzen Würfel, bis Weiß rechts und ${colorName(top)} oben ist`)
    : t(`Turn your whole cube so ${lower(top)} is on top and ${lower(front)} is in front`, `Dreh den ganzen Würfel, bis ${colorName(top)} oben und ${colorName(front)} vorne ist`)
  const text = !white ? t(`${colorName(top)} stays on top, and no layer turns.`, `${colorName(top)} bleibt oben. Dreh keine einzelne Ebene.`)
    : top === 'U' ? before === 'U' ? t('White stays on top, and no layer turns.', 'Weiß bleibt oben. Dreh keine einzelne Ebene.')
      : t('Now the line can go up to the other white lines.', 'Jetzt kann die Linie nach oben zu den anderen weißen Linien.')
    : t('Here the white lines stay whole while we build the next one.', 'So bleiben die weißen Linien ganz, während wir die nächste bauen.')
  return { title, text }
}

// "Bring layers over, turn the top, put them back" is the one trick here.
export function trickWords({ moves, steps }: CenterPlan, index: number) {
  const on = (i: number) => { const s = steps[i]; return isCenter(s) && ['over', 'turn', 'back'].includes(s.goal) ? s : undefined }
  if (!on(index)) return
  let start = index, end = index + 1
  while (!on(start)!.first) start--
  while (on(end) && !on(end)!.first) end++
  const turns = moves.slice(start, end), names: Record<number, string> = { 3: t('three', 'drei'), 5: t('five', 'fünf') }
  const turnList = turns.map((m, i) => { const text = m.replace("'", '′'); return start + i === index ? `<b aria-current="step">${text}</b>` : text }).join(' ')
  return t(`One trick, ${names[turns.length]} turns: ${turnList}`, `Ein Trick, ${names[turns.length]} Züge: ${turnList}`)
}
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
