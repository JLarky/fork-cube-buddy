import { faces, side, type RGB } from './engine'
import { names, type Cue } from './lines'

// Solver letters describe positions, not pigments. Only use the illustrated
// colors for practice, manual entry and faces we haven't seen yet.
export const defaultPalette: RGB[] = [
  [255, 253, 246],
  [241, 57, 70],
  [9, 199, 138],
  [255, 218, 50],
  [255, 131, 39],
  [39, 132, 255],
]
export const COLORS: Record<string, string> = { '?': '#8495ae' }
export const hex = (rgb: RGB) => '#' + rgb.map((c) => c.toString(16).padStart(2, '0')).join('')

export function hue([r, g, b]: RGB) {
  const hi = Math.max(r, g, b),
    d = hi - Math.min(r, g, b)
  const h = hi === r ? (g - b) / d : hi === g ? 2 + (b - r) / d : 4 + (r - g) / d
  return { h: d ? (h * 60 + 360) % 360 : 0, s: d / (hi || 1) }
}

// Without measured swatches, only trust unambiguous conventional colors in
// daylight. Leave gaps between hues and reject clipped white glare.
export function clearColor(c: RGB) {
  const { h, s } = hue(c)
  if (Math.max(...c) < 80 || Math.min(...c) > 249) return
  if (s < 0.085) return 'U'
  if (s < 0.62) return
  if (h >= 345 || h <= 4) return 'R'
  if (h >= 17 && h <= 32) return 'L'
  if (h >= 43 && h <= 68) return 'D'
  if (h >= 115 && h <= 170) return 'F'
  if (h >= 194 && h <= 235) return 'B'
}

// Ignore changes in exposure and suppress hue on nearly neutral stickers.
export function difference(a: RGB, b: RGB) {
  const x = hue(a),
    y = hue(b)
  const dh = Math.abs(x.h - y.h)
  const chroma = Math.max(0, Math.min(1, (Math.min(x.s, y.s) - 0.21) * 2.5))
  return Math.min(dh, 360 - dh) * chroma + (65 - 25 * chroma) * Math.abs(x.s - y.s)
}

// In lamp light white looks beige, a different color from the white seen in
// daylight. Take the white tiles of a side as white, and correct the rest too.
export function daylight(colors: RGB[]): RGB[] {
  const beige = colors.filter((c) => {
    const { h, s } = hue(c)
    return h >= 12 && h < 60 && s >= 0.12 && s < 0.48 && c[0] > 96
  })
  if (beige.length < 3) return colors
  const white = median(beige)
  const gain = white.map((v) => white[0] / v)
  return colors.map((c) => c.map((v, i) => Math.min(255, Math.round(v * gain[i]))) as RGB)
}

function median(pixels: RGB[]) {
  return [0, 1, 2].map(
    (channel) => pixels.map((rgb) => rgb[channel]).sort((a, b) => a - b)[pixels.length >> 1],
  ) as RGB
}

const ramp = (x: number, low: number, high: number) => Math.max(0, Math.min(1, (x - low) / (high - low)))

// Camera exposure and shading are already baked into the samples. Estimate
// the plastic's color under diffuse light before the 3D scene lights it again.
// This transform is display-only: never feed corrected pixels back to tracking.
export function displayCorrection(samples: RGB[]) {
  const neutral = (rgb: RGB) => hue(rgb).s <= 0.21 && Math.max(...rgb) >= 85
  const whites = samples.filter(neutral)
  const white = whites.length ? median(whites) : undefined
  // Use a restrained white balance: sides are seen at different angles and
  // their color casts may differ. Don't infer a global cast without a neutral.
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
    const balanced = rgb.map((v, i) => v * balance[i]) as RGB
    const peak = Math.max(...rgb)
    // Fill shadows on individual faces. Scale all channels together instead
    // of clipping them independently (which turns orange into yellow).
    const fill = peak + 0.68 * Math.max(0, 218 - peak)
    const value = Math.max(peak, Math.min(250, peak * 2.4, Math.max(fill, peak * exposure)))

    // Dark orange and gold look brown, especially once the model shades
    // them again. Give these hues extra fill even on a single shadowed side.
    // Fade out toward reds, lime, pale colors and near-black sensor noise.
    const { h, s } = hue(balanced)
    const warm = ramp(h, 10, 16) * (1 - ramp(h, 65, 75)) * ramp(s, 0.35, 0.6) * ramp(peak, 15, 40)
    const gain = (value + warm * Math.max(0, 250 - value)) / Math.max(1, ...balanced)

    // Warm indoor light can also suppress green. In shadow, nudge the
    // hue toward orange (27°) or yellow (55°), blending between them so
    // nearby shades stay distinct and a live sample can't jump between bins.
    const target = 27 + (55 - 27) * ramp(h, 32, 44)
    const lift = warm * (1 - ramp(peak, 130, 230)) * 0.7 * Math.max(0, target - h)
    balanced[1] += (lift / 60) * (balanced[0] - balanced[2])
    return balanced.map((v) => Math.round(v * gain)) as RGB
  }
}

// Descriptive names for individual samples, including nonstandard paints.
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

// A single pigment can span several named shades under a webcam's auto
// exposure. These are color families, not positions on the physical cube.
export function pigment(rgb: RGB) {
  const { h, s } = hue(rgb)
  if (s < 0.34 && h >= 15 && h < 250) return 0 // warm or cool white
  if ((h >= 345 || h < 10) && s >= 0.46) return 1
  const name = nameIndex(rgb)
  if (name === 9) return 2 // lime green
  if (name === 8) return h < 180 ? 2 : 5 // blue can look cyan
  return name
}

// Only resolve borderline shades when all six *different* conventional
// paints are present. Never infer a missing white/blue from a solver letter.
function paletteCorrection(centers: RGB[], samples = centers) {
  const pigments = new Set(centers.map(pigment))
  const standard = pigments.size === 6 && [...pigments].every((i) => i < 6)
  const correct = displayCorrection(samples)
  return (rgb: RGB) => {
    const color = correct(rgb)
    if (!standard) return color
    const i = pigment(rgb)
    if (i === 0) return [255, 254, 252] as RGB
    if (nameIndex(color) === i) return color
    // Pull a cast toward the measured paint's family, retaining its shade.
    return color.map((v, j) => Math.round((v + defaultPalette[i][j]) / 2)) as RGB
  }
}

const labels: Record<string, (typeof names)[number]> = {}
export function usePalette(palette?: (RGB | undefined)[]) {
  const correct = paletteCorrection(palette?.filter((c): c is RGB => !!c) ?? [])
  for (const [i, f] of [...faces].entries()) {
    const rgb = palette?.[i]
    const color = rgb ? correct(rgb) : defaultPalette[i]
    COLORS[f] = hex(color)
    labels[f] = names[nameIndex(color)]
  }
}
usePalette()
export const paintName = (f: string, german: boolean) => labels[f]?.[german ? 1 : 0]

export const colorCue = (kind: 'top' | 'front' | 'center', face: string): Cue => `${kind}:${labels[face][0]}`

// Before the last center appears we may already have seen its color on
// several other faces. Suggest it only when the stickers agree.
export function missingColor(samples: Record<string, RGB[]>) {
  const groups = Object.values(samples)
  const unknown = groups.flat().filter((c) => groups.every((face) => difference(face[(face.length - 1) >> 1], c) > 15))
  return unknown.find(
    (c) => unknown.filter((other) => difference(c, other) < 10).length >= Math.max(3, unknown.length * 0.7),
  )
}

// Paint saved thumbnails with at most six consistent swatches. Start with
// actual centers; while some are missing, prefer clusters over isolated
// samples (a fingertip or glare). Never send these guesses to assembly.
export function scanPreview(samples: Record<string, RGB[]>, centers: RGB[]) {
  const pixels = Object.values(samples).flat()
  const correct = paletteCorrection(centers, pixels)
  const swatches = [...centers]
  let remaining = pixels.filter((c) => swatches.every((s) => difference(c, s) > 15))
  while (swatches.length < 6 && remaining.length) {
    const groups = remaining.map((c) => remaining.filter((s) => difference(c, s) < 10))
    const group = groups.reduce((a, b) => (a.length >= b.length ? a : b))
    const swatch = median(group)
    swatches.push(swatch)
    remaining = remaining.filter((c) => !group.includes(c) && difference(c, swatch) > 15)
  }
  return (rgb: RGB) => {
    let best = 24,
      match: RGB | undefined
    for (const swatch of swatches) {
      const cost = difference(rgb, swatch)
      if (cost < best) {
        best = cost
        match = swatch
      }
    }
    return match && correct(match)
  }
}

// The sides of a known cube, as if seen in these colors.
export const painted = (state: string, centers: RGB[]): Record<string, RGB[]> =>
  Object.fromEntries([...faces].map((f) => [f, [...side(state, f)].map((c) => centers[faces.indexOf(c)])]))

// Use all nine stickers in their final, solver-verified orientation. A logo,
// reflection or shadow on one center shouldn't tint the whole virtual cube.
export function measuredPalette(state: string, samples: Record<string, RGB[]>) {
  const pixels = [...faces].flatMap((f) => samples[f])
  return [...faces].map((f) => {
    const group = pixels.filter((_, i) => state[i] === f)
    const count = samples[f].length
    if (group.length !== count) return samples[f][(count - 1) >> 1]
    return median(group)
  })
}

// Keep only the six measured swatches, separately for each cube size.
export function rememberPalette(n: number, colors: RGB[]) {
  try {
    localStorage.setItem(`palette:${n}`, JSON.stringify(colors))
  } catch {
    // Scanning still works without persistent storage.
  }
}

export function lastPalette(n: number): RGB[] {
  try {
    const colors = JSON.parse(localStorage.getItem(`palette:${n}`) ?? 'null')
    if (Array.isArray(colors) && colors.length === 6 &&
      colors.every(c => Array.isArray(c) && c.length === 3 && c.every(v => Number.isFinite(v) && v >= 0 && v <= 255)))
      return colors
  } catch {
    // Invalid or unavailable storage.
  }
  return defaultPalette
}
