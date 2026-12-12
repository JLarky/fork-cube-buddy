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

function median(pixels: RGB[]) {
  return [0, 1, 2].map(
    (channel) => pixels.map((rgb) => rgb[channel]).sort((a, b) => a - b)[pixels.length >> 1],
  ) as RGB
}

// Camera exposure and shading are already baked into the samples. Estimate
// the plastic's color under diffuse light before the 3D scene lights it again.
// This transform is display-only: never feed corrected pixels back to tracking.
export function displayCorrection(samples: RGB[]) {
  const neutral = (rgb: RGB) => hue(rgb).s <= 0.21 && Math.max(...rgb) >= 85
  const whites = samples.filter(neutral)
  const white = whites.length ? median(whites) : undefined
  // Use a restrained white balance: sides are seen at different angles and
  // their color casts may differ. No neutral? Keep the measured hue intact.
  const balance =
    white && hue(white).s > 0.03
      ? white.map((v) => Math.pow((white[0] + white[1] + white[2]) / (3 * v), 0.65))
      : [1, 1, 1]
  // The upper quartile ignores both shadows and isolated specular glints.
  const peaks = samples.map((c) => Math.max(...c)).sort((a, b) => a - b)
  const reference = peaks[Math.floor(peaks.length * 0.75)] ?? 250
  const exposure = Math.max(1, Math.min(2.4, 250 / reference))
  return (rgb: RGB): RGB => {
    if (neutral(rgb)) return [255, 254, 252]
    const balanced = rgb.map((v, i) => v * balance[i])
    const peak = Math.max(...rgb)
    // Fill shadows on individual faces. Scale all channels together instead
    // of clipping them independently (which turns orange into yellow).
    const fill = peak + 0.68 * Math.max(0, 218 - peak)
    const value = Math.max(peak, Math.min(250, peak * 2.4, Math.max(fill, peak * exposure)))
    const gain = value / Math.max(1, ...balanced)
    return balanced.map((v) => Math.round(v * gain)) as RGB
  }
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
  const correct = displayCorrection(palette?.filter((c): c is RGB => !!c) ?? [])
  for (const [i, f] of [...faces].entries()) {
    const rgb = palette?.[i]
    COLORS[f] = rgb ? hex(correct(rgb)) : defaults[i]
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
    return median(group)
  })
}
