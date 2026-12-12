import { faces, side, type Engine } from './engine.ts'

// A lesson can revisit the same state. Prefer the closest occurrence so
// checking the cube never skips ahead just because a sequence repeats.
export function matchingStep(timeline: string[], current: number, state: string) {
  for (let d = 0; current + d < timeline.length || current - d >= 0; d++) {
    if (timeline[current + d] === state) return current + d
    if (timeline[current - d] === state) return current - d
  }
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
