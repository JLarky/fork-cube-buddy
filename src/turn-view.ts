import { parse } from './big-moves'
import { t } from './ui'

// How many layers a turn of a big cube moves: in words, and as a small bar
// for every layer of the cube. The bars lie the way the layers do. Front to
// back they are cards, one behind the other.
export function layerCount(move: string, n: number) {
  const turn = parse(move, n)
  if (!turn || turn.depths.length === n) return ''
  const { face, depths } = turn
  const count = depths.length
  const on = (i: number) => depths.includes('RDB'.includes(face) ? n - 1 - i : i) ? ' class="on"' : ''
  const row = Array.from({ length: n }, (_, i) => i)
  const long = 42, high = 34, gap = 1.6
  const drawing = 'LR'.includes(face)
    ? row.map((i) => `<rect${on(i)} x="${(i * long) / n}" y="0" width="${long / n - gap}" height="${high}" rx="1"/>`)
    : 'UD'.includes(face)
      ? row.map((i) => `<rect${on(i)} x="0" y="${(i * high) / n}" width="${long}" height="${high / n - gap}" rx="1"/>`)
      : row.map((i) => `<path${on(i)} d="M${(i * long) / n} ${10 - (i * 6) / n}l${long / n - gap} -3v24l-${long / n - gap} 3z"/>`)
  return `<div class="layer-count"><svg viewBox="0 0 ${long} ${high}" width="${long}" height="${high}" aria-hidden="true">${drawing.join('')}</svg>
    <b>${count === 1 ? t('1 layer', '1 Ebene') : t(`${count} layers`, `${count} Ebenen`)}</b></div>`
}

export const afterView = () =>
  `<figure class="after-turn"><canvas></canvas><figcaption>${t('After this turn', 'Nach diesem Zug')}</figcaption></figure>`
