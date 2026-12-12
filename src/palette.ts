import { faces, type RGB } from './engine'

// Solver letters describe positions, not pigments. Only use the illustrated
// colors for practice, manual entry and faces we haven't seen yet.
const defaults = ['#fffdf6', '#f13946', '#09c78a', '#ffda32', '#ff8327', '#2784ff']
export const COLORS: Record<string, string> = { '?': '#8495ae' }
export const hex = (rgb: RGB) => '#' + rgb.map((c) => c.toString(16).padStart(2, '0')).join('')

export function hue([r, g, b]: RGB) {
  const hi = Math.max(r, g, b),
    d = hi - Math.min(r, g, b)
  const h = hi === r ? (g - b) / d : hi === g ? 2 + (b - r) / d : 4 + (r - g) / d
  return { h: d ? (h * 60 + 360) % 360 : 0, s: d / (hi || 1) }
}

// Ignore changes in exposure and suppress hue on nearly neutral stickers.
export function difference(a: RGB, b: RGB) {
  const x = hue(a),
    y = hue(b)
  const dh = Math.abs(x.h - y.h)
  const chroma = Math.max(0, Math.min(1, (Math.min(x.s, y.s) - 0.21) * 2.5))
  return Math.min(dh, 360 - dh) * chroma + (65 - 25 * chroma) * Math.abs(x.s - y.s)
}

// Descriptive names are only for speech and labels, never for classification.
const names = [
  ['White', 'Weiß'],
  ['Red', 'Rot'],
  ['Green', 'Grün'],
  ['Yellow', 'Gelb'],
  ['Orange', 'Orange'],
  ['Blue', 'Blau'],
  ['Pink', 'Pink'],
  ['Purple', 'Lila'],
  ['Turquoise', 'Türkis'],
  ['Lime', 'Hellgrün'],
]
function nameIndex(rgb: RGB) {
  const { h, s } = hue(rgb)
  if (s < 0.26) return 0
  if ((h >= 305 && h < 345) || ((h >= 345 || h < 10) && s < 0.6)) return 6
  if (h < 13 || h >= 345) return 1
  if (h < 43) return 4
  if (h < 78) return 3
  if (h < 100) return 9
  if (h < 173) return 2
  if (h < 194) return 8
  return h < 258 ? 5 : 7
}

const labels: Record<string, string[]> = {}
export function usePalette(palette?: (RGB | undefined)[]) {
  for (const [i, f] of [...faces].entries()) {
    const rgb = palette?.[i]
    COLORS[f] = rgb ? hex(rgb) : defaults[i]
    labels[f] = names[rgb ? nameIndex(rgb) : i]
  }
}
usePalette()
export const paintName = (f: string, german: boolean) => labels[f]?.[german ? 1 : 0]

// Before the last center appears we may already have seen its color on
// several other faces. Suggest it only when the stickers agree.
export function missingColor(samples: Record<string, RGB[]>) {
  const groups = Object.values(samples)
  const unknown = groups.flat().filter((c) => groups.every((face) => difference(face[4], c) > 15))
  return unknown.find(
    (c) => unknown.filter((other) => difference(c, other) < 10).length >= Math.max(3, unknown.length * 0.7),
  )
}

// Use all nine stickers in their final, solver-verified orientation. A logo,
// reflection or shadow on one center shouldn't tint the whole virtual cube.
export function measuredPalette(state: string, samples: Record<string, RGB[]>) {
  const pixels = [...faces].flatMap((f) => samples[f])
  return [...faces].map((f) => {
    const group = pixels.filter((_, i) => state[i] === f)
    if (group.length !== 9) return samples[f][4]
    return [0, 1, 2].map((channel) => group.map((rgb) => rgb[channel]).sort((a, b) => a - b)[4]) as RGB
  })
}
