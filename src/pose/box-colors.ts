import { faces, type RGB } from '../engine'
import { clearColor, difference, hue } from '../palette'
import type { Tile } from './box'

const tint = (c: RGB) => c.map(v => v / Math.max(...c, 1))

// Which of the six measured colors a tile has, '' if it isn't beyond doubt.
// Glare and skin come out nearly white: that needs the very tint of the white.
export function paint({ rgb, stable }: Pick<Tile, 'rgb' | 'stable'>, palette?: RGB[]) {
  if (stable < .95 || Math.max(...rgb) < 42) return ''
  if (!palette) return clearColor(rgb) ?? ''
  const { h, s } = hue(rgb)
  if (s > .23 && s < .55 && (h < 38 || h > 345)) return ''
  const sorted = palette.map((p, i) => ({ i, cost: difference(rgb, p) })).sort((a, b) => a.cost - b.cost)
  const [best, next] = sorted, red = 'RL'.includes(faces[best.i])
  if (best.cost > 20 || next.cost - best.cost < (red ? 10 : 8)) return ''
  if (!best.i) {
    const white = tint(palette[0])
    if (Math.hypot(...tint(rgb).map((v, k) => v - white[k])) > .15) return ''
  }
  return faces[best.i]
}
