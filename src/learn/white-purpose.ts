import { faces, side } from '../engine'
import { colorName, t } from '../ui'
import type { WhiteLine } from './white-line'

export function purpose({ marks, moves, n, states, focus }: WhiteLine, index: number) {
  const top = (i: number) => marks[i].filter(s => s < n * n).length
  const added = top(index + 1) - top(index)
  if (added < 0) return t('Move the marked white pieces away from the top.', 'Dreh die markierten weißen Steine von oben weg.')
  if (added > 0) {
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

