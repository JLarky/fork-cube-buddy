import { faces, side, type RGB, type Engine } from './engine.ts'

// A check only tests nearby steps and a single accidental face turn. Never
// silently infer the unseen five sides from a photograph of just one side.
export type Candidate = { state: string; index?: number }
export function candidates(engine: Engine, timeline: string[], current: number): Candidate[] {
  const possible = new Map<string, Candidate>()
  for (const index of [current, current - 1, current + 1]) {
    if (!timeline[index]) continue
    for (const letter of faces)
      for (const end of ['', "'", '2']) {
        const state = engine.apply(timeline[index], letter + end)
        possible.set(state, { state })
      }
  }
  for (let d = 3; d >= 0; d--)
    for (const i of [current + d, current - d]) {
      if (timeline[i]) possible.set(timeline[i], { state: timeline[i], index: i })
    }
  return [...possible.values()]
}

// Prefer faces that distinguish many possible mistakes with one scan.
export function nextFace(options: Candidate[], seen: string): string {
  let best = '',
    min = Infinity
  for (const f of 'FRULBD') {
    if (seen.includes(f)) continue
    const counts = new Map<string, number>()
    for (const { state } of options) {
      const key = side(state, f)
      counts.set(key, 1 + (counts.get(key) ?? 0))
    }
    const cost = [...counts.values()].reduce((s, n) => s + n * n, 0)
    if (cost < min) {
      min = cost
      best = f
    }
  }
  return best
}

export function hue([r, g, b]: RGB) {
  const hi = Math.max(r, g, b),
    d = hi - Math.min(r, g, b)
  const h = hi === r ? (g - b) / d : hi === g ? 2 + (b - r) / d : 4 + (r - g) / d
  return { h: d ? (h * 60 + 360) % 360 : 0, s: d / (hi || 1) }
}

// Only a live preview and a quick check. For a full scan Rust reclassifies
// all 54 samples jointly, using the actual center colors and cube constraints.
export function guess(rgb: RGB, centers?: RGB[]): string {
  const { h, s } = hue(rgb)
  if (s < (centers ? Math.max(0.31, hue(centers[0]).s + 0.12) : 0.33)) return 'U'
  if (!centers) return h < 13 || h >= 320 ? 'R' : h < 43 ? 'L' : h < 80 ? 'D' : h < 176 ? 'F' : 'B'
  let best = 'U',
    min = Infinity
  for (let i = 1; i < 6; i++) {
    const ref = hue(centers[i])
    const delta = Math.abs(h - ref.h)
    const score = Math.min(delta, 360 - delta) + 10 * Math.abs(s - ref.s)
    if (score < min) {
      best = faces[i]
      min = score
    }
  }
  return best
}

// A child may have held one face sideways during entry. Only suggest a
// correction when exactly one rotation would produce a legal cube.
export function rotatedFace(engine: Engine, state: string) {
  const fixes = new Map<string, string>()
  for (const f of faces) {
    const offset = faces.indexOf(f) * 9
    let row = side(state, f)
    for (let i = 0; i < 3; i++) {
      row = [6, 3, 0, 7, 4, 1, 8, 5, 2].map((j) => row[j]).join('')
      const test = state.slice(0, offset) + row + state.slice(offset + 9)
      if (engine.valid(test)) fixes.set(test, f)
    }
  }
  if (fixes.size === 1) {
    const [fixed, face] = [...fixes][0]
    return { fixed, face }
  }
}
