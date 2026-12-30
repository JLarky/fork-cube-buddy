import { inverseOf, parse } from '../big-moves'
import { phrase, type LayerMove } from '../lines'
import type { Big } from '../size'
import { t } from '../ui'
import { sliceFix, type Slip } from './big-slips'

function layers(move: string, n: Big) {
  const { face, depths } = parse(move, n)!
  const [en, de, from] = {
    U: ['top', 'obere', 'oben'], D: ['bottom', 'untere', 'unten'], R: ['right', 'rechte', 'rechts'],
    L: ['left', 'linke', 'links'], F: ['front', 'vordere', 'vorne'], B: ['back', 'hintere', 'hinten'],
  }[face]!
  if (depths[0]) {
    const [layer, ebene] = [
      ['second', 'zweite'], ['third', 'dritte'], ['fourth', 'vierte'],
      ['fifth', 'fünfte'], ['sixth', 'sechste'], ['seventh', 'siebte'],
    ][depths[0] - 1]
    return t(`the ${layer} layer from the ${en}`, `die ${ebene} Ebene von ${from}`)
  }
  return depths.length === 1 ? t(`the ${en} layer`, `die ${de} Ebene`)
    : t(`the ${en} ${['two', 'three', 'four', 'five', 'six'][depths.length - 2]} layers`,
      `die ${['zwei', 'drei', 'vier', 'fünf', 'sechs'][depths.length - 2]} ${de}n Ebenen`)
}

export function slipWords({ kind, move }: Slip, n: Big, expected?: string) {
  const which = layers(move, n)
  // After a half turn, one turn back is the one asked for.
  const twice = kind !== 'half' && move.endsWith('2')
  const what = kind === 'half' ? t('That was a half turn.', 'Das war eine halbe Drehung.')
    : kind === 'reverse' ? t('That was the wrong way.', 'Das war die falsche Richtung.')
    : kind === 'more' ? t('That was one layer too many.', 'Das war eine Ebene zu viel.')
    : kind === 'other' ? t('That was a different turn.', 'Das war ein anderer Zug.')
    : kind === 'after' ? t('That was one turn too many.', 'Das war ein Zug zu viel.')
    : t('That was one layer too few.', 'Das war eine Ebene zu wenig.')
  if (expected) {
    const fix = sliceFix({ kind, move }, expected, n)
    if (fix) {
      const count = parse(move, n)!.depths.length
      const en = ['one layer', 'two layers', 'three layers', 'four layers', 'five layers', 'six layers'][count - 1]
      const de = ['eine Ebene', 'zwei Ebenen', 'drei Ebenen', 'vier Ebenen', 'fünf Ebenen', 'sechs Ebenen'][count - 1]
      const amount = t(`That was ${en}.`, `Das ${count === 1 ? 'war' : 'waren'} ${de}.`)
      return `${amount} ${t(...phrase(fix.move as LayerMove))} (${fix.move})`
    }
    const correction = inverseOf(kind === 'half' ? expected : move)
    if (kind === 'after') return `${what} ${t(`Turn ${which} back (${correction}), and we go on.`, `Dreh ${which} zurück (${correction}), dann geht’s weiter.`)}`
    return kind === 'half'
      ? `${what} ${t(`Turn ${which} once (${correction}).`, `Dreh ${which} einmal (${correction}).`)}`
      : `${what} ${t(`Turn ${which} back (${correction}), then do the step again.`, `Dreh ${which} zurück (${correction}) und mach den Schritt nochmal.`)}`
  }
  return `${what} ${twice ? t(`Turn ${which} back twice.`, `Dreh ${which} zweimal zurück.`) : t(`Turn ${which} back once.`, `Dreh ${which} einmal zurück.`)}`
}
