import { colorName, german, t } from '../ui'
import { parse } from '../big-moves'
import { centerOf } from './big-visibility'
import { whole, type CenterPlan, type CenterStep } from './centers'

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
    const count = [t('one', 'einen'), t('two', 'zwei'), t('three', 'drei'), t('four', 'vier'), t('five', 'fünf')][many - 1] ?? String(many)
    return many ? [`${count} ${names[f]}`] : []
  })
  return { parts, text: new Intl.ListFormat(t('en', 'de')).format(parts) }
}

// Before a line: which pieces, and on which sides to look.
export function findWords({ n, steps }: CenterPlan, index: number, { center, partner, part, parts, focus, lastRound }: CenterStep) {
  const color = lower(center), { parts: sides, text } = where(focus, n)
  const one = focus.length === 1
  const look = sides.length === 1 && !one
    ? t(`${focus.length === 2 ? 'Both' : 'All of them'} are ${text.replace(/^\S+ /, '')}.`, `${focus.length === 2 ? 'Beide' : 'Alle'} sind ${text.replace(/^\S+ /, '')}.`)
    : t(`Look for ${text}.`, `Such ${text}.`)
  if (lastRound) return {
    title: t(`Find the ${color} pieces for rounds ${part}–${lastRound}`, `Finde ${colorName(center)} für die Runden ${part}–${lastRound}`),
    text: `${look} ${t('Do these rounds in one go.', 'Mach diese Runden am Stück.')}`,
  }
  if (partner) return {
    title: t(`Find the ${color} ${one ? 'piece' : 'pieces'} for round ${part}`, `Finde ${colorName(center)} für Runde ${part}`),
    text: `${look} ${one ? t('It trades places with a piece on top.', 'Er tauscht den Platz mit einem Stein oben.') : t('They trade places with pieces on top.', 'Sie tauschen den Platz mit Steinen oben.')}`,
  }
  const first = steps.slice(0, index).every(s => !isCenter(s) || s.center !== center || s.goal === 'grip')
  const already = first && n === 5 && part > 1 ? part === 2
    ? t('One line is already done. ', 'Eine Linie ist schon fertig. ')
    : t('Two lines are already done. ', 'Zwei Linien sind schon fertig. ') : ''
  return {
    title: t(`Find the pieces for ${color} line ${part}`, `Finde die Steine für Linie ${part} in ${colorName(center)}`),
    text: `${already}${look} ${focus.length !== n - 3 || !first ? '' : t('This line goes through the middle.', 'Diese Linie geht durch die Mitte.')}`.trim() +
      (part === parts && parts > 1 ? ' ' + t('It’s the last line.', 'Es ist die letzte Linie.') : ''),
  }
}

// A whole-cube turn in the middle of a line.
export function turnWords({ states }: CenterPlan, index: number) {
  const [top, front] = [...'UF'].map(f => centerOf(states[index + 1], f))
  return {
    title: t(`Turn your whole cube so ${lower(front)} is in front`, `Dreh den ganzen Würfel, bis ${colorName(front)} vorne ist`),
    text: t(`${colorName(top)} stays on top, and no layer turns.`, `${colorName(top)} bleibt oben. Dreh keine einzelne Ebene.`),
  }
}

// "Bring layers over, turn a side, put them back" is the one trick here.
export function trickWords({ moves, steps }: CenterPlan, index: number) {
  const on = (i: number) => { const s = steps[i]; return isCenter(s) && ['over', 'turn', 'back', 'switch'].includes(s.goal) ? s : undefined }
  if (!on(index)) return
  const chain = [index]
  while (!on(chain[0])!.first && on(chain[0] - 1)) chain.unshift(chain[0] - 1)
  for (let i = index + 1; on(i) && !on(i)!.first; i++) chain.push(i)
  const turns = chain.map(i => moves[i])
  const turnList = chain.map(i => { const text = moves[i].replace("'", '′'); return i === index ? `<b aria-current="step">${text}</b>` : text }).join(' ')
  const tricks = 1 + chain.filter(i => ['tricks', 'lines'].includes(on(i)!.joins!)).length
  if (tricks > 1) return t(`${[, , 'Two', 'Three', 'Four', 'Five'][tricks] ?? tricks} tricks in one go: ${turnList}`, `${[, , 'Zwei', 'Drei', 'Vier', 'Fünf'][tricks] ?? tricks} Tricks am Stück: ${turnList}`)
  const [one, count] = turns.length === 1 ? [t('turn', 'Zug'), t('one', 'ein')] : [t('turns', 'Züge'), [, , t('two', 'zwei'), t('three', 'drei'), t('four', 'vier')][turns.length] ?? turns.length]
  return t(`One trick, ${count} ${one}: ${turnList}`, `Ein Trick, ${count} ${one}: ${turnList}`)
}

// On the short way, without lines.
export const leftWords = (n: number, left: number) => (left === 1 ? t('This is the last turn.', 'Das ist der letzte Zug.')
  : t(`Only ${left} turns are left.`, `Es fehlen nur noch ${left} Züge.`)) + ' ' + (n === 5
  ? t('Then all six centers are done.', 'Dann sind alle sechs Mitten fertig.') : t('Then the white center is done.', 'Dann ist die weiße Mitte fertig.'))

// Two turns of the same layers that became one.
export function joinWords({ joins, part }: Pick<Step, 'joins' | 'part'>, partner?: string) {
  switch (joins) {
    case 'tricks': return t('This closes one trick and opens the next one in one go.', 'Das beendet einen Trick und beginnt gleich den nächsten.')
    case 'lines': return partner
      ? t(`This ends round ${part} and begins round ${part + 1} in one go.`, `Das beendet Runde ${part} und beginnt gleich Runde ${part + 1}.`)
      : t(`This finishes line ${part} and begins line ${part + 1} in one go.`, `Das beendet Linie ${part} und beginnt gleich Linie ${part + 1}.`)
    case 'both': return t('This brings the marked pieces and the line before them into place in one go.', 'Das bringt die markierten Steine und die Linie davor in einem Zug an ihren Platz.')
    case 'close': return t('This closes the trick and brings the pieces along for the next step in one go.', 'Das beendet den Trick und bringt die Steine gleich für den nächsten Schritt mit.')
    default: return t('This moves the marked pieces and opens the layers for a trick in one go.', 'Das bewegt die markierten Steine und öffnet gleich die Ebenen für einen Trick.')
  }
}

// "Turn the top one layer deeper than needed, then all others back" is a slide.
// Both of its screens have the same title.
export function slideWords({ moves, steps, n }: CenterPlan, index: number) {
  const slide = steps[index]?.slide
  if (!slide) return
  const start = index + 1 - slide, move = moves[index], one = steps[index].focus.length === 1
  const layers = parse(move, n)!.depths.length
  const names = [t('two', 'zwei'), t('three', 'drei'), t('four', 'vier'), t('five', 'fünf'), t('six', 'sechs')]
  const top = layers === 1 ? t('the top layer', 'die obere Ebene') : t(`the top ${names[layers - 2]} layers`, `die oberen ${names[layers - 2]} Ebenen`)
  const letters = ` <b>${move.replace("'", '′')}</b>`
  const half = moves[start].endsWith('2'), right = moves[start].endsWith("'")
  const way = half ? t('halfway around', 'halb herum') : right ? t('to the right', 'nach rechts') : t('to the left', 'nach links')
  return {
    title: one ? t(`Slide this piece ${way}`, `Schieb diesen Stein ${way}`) : t(`Slide these pieces ${way}`, `Schieb diese Steine ${way}`),
    text: (slide === 1 ? t(`Turn ${top} ${way}:`, `Dreh ${top} ${way}:`) : t(`Turn ${top} back:`, `Dreh ${top} zurück:`)) + letters +
      // Once in a lesson is enough.
      (slide === 1 && !steps.slice(0, index).some(s => s.slide) ? '. ' + t('The bottom layer always stays in your hand.', 'Die unterste Ebene bleibt immer in deiner Hand.') : ''),
  }
}
const list = (colors: string) => new Intl.ListFormat(t('en', 'de'))
  .format([...colors].map((c, i) => i && !german ? colorName(c).toLowerCase() : colorName(c)))

// How to hold the cube before the first turn.
export function holdWords({ states }: Pick<CenterPlan, 'states'>) {
  const [top, front] = [...'UF'].map(f => centerOf(states[0], f)), topName = colorName(top), frontName = colorName(front)
  return {
    title: t(`Turn your whole cube so ${topName.toLowerCase()} is on top`, `Dreh den ganzen Würfel, bis ${topName} oben ist`),
    text: top !== 'U' ? (whole(states[0]).includes('U') ? t('The white center is done. ', 'Die weiße Mitte ist fertig. ') : '') +
      t(`Turn ${frontName.toLowerCase()} to the front, and don’t turn any layers.`, `Dreh ${frontName} nach vorn und dabei keine einzelne Ebene.`) : t(
      `The middle of each side is fixed. Find the white middle and bring it to the top with ${frontName.toLowerCase()} facing you. Don’t turn any layers.`,
      `Die Mitte jeder Seite ist fest. Dreh die weiße Mitte nach oben, mit ${frontName} nach vorn. Dreh dabei keine einzelne Ebene.`),
  }
}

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
export function centerWords(plan: CenterPlan, index: number, step: CenterStep) {
  const words = purpose(plan, index, step)
  if (!step.through) return words
  if (step.joins === 'lines') return t('This finishes lines 1 and 2 and starts line 3.', 'Damit sind Linien 1 und 2 fertig und Linie 3 beginnt.')
  return words + ' ' + (step.through === step.parts
    ? t('That completes the remaining lines and the whole center!', 'Damit sind die restlichen Linien und die ganze Mitte fertig!')
    : t('Lines 1 and 2 are done together.', 'Linien 1 und 2 sind zusammen fertig.'))
}

function purpose({ states, steps, moves }: CenterPlan, index: number, step: CenterStep) {
  const { goal, center, partner, part, parts, focus, face, repaired, finished, wrong } = step
  const it = focus.length > 1 ? t('the marked pieces', 'die markierten Steine') : t('the marked piece', 'den markierten Stein')
  const side = face === 'F' ? t('front', 'Vorderseite') : face === 'R' ? t('right side', 'rechte Seite') : t('top', 'Oberseite')
  const over = parse(moves[index] || 'U', 5)!.depths.length === 3 ? t('three', 'drei') : t('two', 'zwei')
  const are = (colors: string) => t(colors.length > 1 ? 'are' : 'is', colors.length > 1 ? 'sind' : 'ist')
  switch (goal) {
    case 'switch': return joinWords(step, partner)
    case 'direct': return leftWords(5, step.left!)
    case 'gap': return t(`Turn the top to make room for ${it}.`, `Dreh die Oberseite, um Platz für ${it} zu machen.`)
    case 'pair': return step.slide ? t('Now two marked pieces are joined.', 'Jetzt sind zwei markierte Steine verbunden.')
      : t('Join two of the marked pieces.', 'Verbinde zwei der markierten Steine.')
    case 'show': return t('Bring a marked piece to where you can see it.', 'Hol einen markierten Stein dahin, wo du ihn sehen kannst.')
    case 'ready': return t('Join the marked pieces. Now you have a line of three.', 'Verbinde die markierten Steine. Jetzt hast du eine Dreierlinie.')
    case 'align': return t(`Line up ${it} for the next turns.`, `Richte ${it} für die nächsten Züge aus.`)
    case 'lift': {
      const state = states[index], ends = [...'LR'].map(f => centerOf(state, f)).filter(c => whole(state).includes(c)).join('')
      return (finished ? t(`This lifts ${it} into the gap on top.`, `So kommen ${it} in die Lücke oben.`)
        : t('This brings a marked piece to the top.', 'So kommt ein markierter Stein nach oben.')) +
        (ends.length < 2 ? '' : ' ' + t(`${list(ends)} only spin and stay whole.`, `${list(ends)} drehen sich nur und bleiben ganz.`))
    }
    case 'over': return step.story === 'meet' ? t('Bring the open line down to the front. The pieces meet there.', 'Hol die offene Linie nach vorne. Dort treffen sich die Steine.')
      : step.story === 'down' ? t(`Bring ${over} layers from the top down to the front.`, `Hol ${over} Ebenen von oben nach vorne.`)
      : step.story === 'line' ? t(`A line faces a line. Bring ${over} layers over.`, `Eine Linie liegt der anderen gegenüber. Hol ${over} Ebenen herüber.`)
      : step.story === 'join' ? t(`Bring ${over} layers over. Then three on top are in a row.`, `Hol ${over} Ebenen herüber. Dann liegen oben drei in einer Reihe.`)
      : step.story === 'room' ? t(`Bring ${over} layers over, to make room for ${it}.`, `Hol ${over} Ebenen herüber, um Platz für ${it} zu machen.`)
      : step.story === 'one' ? t(`Bring ${over} layers over. They carry a marked piece.`, `Hol ${over} Ebenen herüber. Sie bringen einen markierten Stein mit.`)
      : t(`Bring ${over} layers over. They carry ${it}.`, `Hol ${over} Ebenen herüber. Sie bringen ${it} mit.`)
    case 'turn': return step.story === 'whole' ? t('Turn the front. Now the marked pieces stand in a line.', 'Dreh die Vorderseite. Jetzt stehen die markierten Steine in einer Linie.')
      : step.story === 'stay'
      ? t(`Turn the ${side}, so ${it} can stay there when the layers go back.`, `Dreh die ${side}, damit die Ebenen ${it} nicht wieder mitnehmen.`)
      : step.story === 'go'
        ? t(`Turn the ${side}, so the layers take ${it} back with them.`, `Dreh die ${side}, damit die Ebenen ${it} mit zurücknehmen.`)
        : t(`Turn the ${side} to put ${it} in place.`, `Dreh die ${side}, um ${it} an die richtige Stelle zu bringen.`)
    case 'back': {
      const left = parts - part
      return [
        t('Put the layers back.', 'Dreh die Ebenen zurück.'),
        repaired && t(`${list(repaired)} ${are(repaired)} whole again.`, `${list(repaired)} ${are(repaired)} wieder ganz.`),
        !repaired && step.lines && t('The finished lines are whole again.', 'Die fertigen Linien sind wieder ganz.'),
        finished && !step.through && (partner ? t('Both centers are done!', 'Beide Mitten sind fertig!')
          : part === parts ? t(`The ${colorName(center).toLowerCase()} center is done!`, `Die Mitte in ${colorName(center)} ist fertig!`)
          : t(`Line ${part} of ${parts} is done.`, `Linie ${part} von ${parts} ist fertig.`)),
        wrong === 'line' ? t('The wrong pieces are now in a line: one easy round is left.', 'Die falschen Steine liegen jetzt in einer Linie: Es fehlt nur noch eine leichte Runde.')
          : wrong && (left === 1 ? t('One more round.', 'Noch eine Runde.') : t(`${left} more rounds.`, `Noch ${left} Runden.`)),
      ].filter(Boolean).join(' ')
    }
  }
}
