import { faces, type Assembly, type Engine } from './engine'
import { holds } from './learn/box-turns'
import { sides } from './pose/geometry'
import { ring, rotate } from './tracker'

// All sides are read, but how some of them are turned is open: the cubes that
// fit, the first one as good as any.
export type Rival = { state: string; rotations: number[] }

// Which tiles of two sides belong to one piece?
const joints = new Map<number, [number, number][][]>()
function joined(n: number, a: number, b: number) {
  let all = joints.get(n)
  if (!all) {
    const place = (f: number, i: number) => sides[f].at((2 * (i % n) + 1) / n - 1, (2 * Math.floor(i / n) + 1) / n - 1)
      .toArray().map(x => Math.min(n - 1, Math.floor((x + 1) / 2 * n + 1e-6))).join()
    const at = Array.from({ length: 6 }, (_, f) => new Map(Array.from({ length: n * n }, (_, i) => [place(f, i), i])))
    all = Array.from({ length: 36 }, (_, k) => [...at[Math.floor(k / 6)]].flatMap(([key, i]) => {
      const j = at[k % 6].get(key)
      return j === undefined ? [] : [[i, j] as [number, number]]
    }))
    joints.set(n, all)
  }
  return all[a * 6 + b]
}

// Quicker than asking the engine: no corner and no middle edge comes twice.
function eachOnce(n: number, text: string[]) {
  const middle = (n - 1) / 2, last = n - 1, spots: [number, number][] = [], edges = new Set<string>()
  for (let a = 0; a < 6; a++) for (let b = a + 1; b < 6; b++) {
    if (a % 3 === b % 3) continue
    const all = joined(n, a, b), [i, j] = all.find(([i]) => i % n === middle || Math.floor(i / n) === middle)!
    const key = [text[a][i], text[b][j]].sort().join('')
    if (edges.has(key)) return false
    edges.add(key)
    for (const [i, j] of all) if ([i % n, Math.floor(i / n)].every(v => v === 0 || v === last)) spots.push([a * n * n + i, b * n * n + j])
  }
  const whole = text.join(''), corners = new Map<number, Set<string>>()
  for (const [i, j] of spots) {
    const set = corners.get(i) ?? corners.get(j) ?? new Set<string>()
    set.add(whole[i]).add(whole[j])
    corners.set(i, set).set(j, set)
  }
  const keys = [...new Set(corners.values())].map(c => [...c].sort().join(''))
  return new Set(keys).size === keys.length
}

export function rivals(engine: Engine, { state, rotations, loose, uncertain }: Assembly): Rival[] {
  if (uncertain) return []
  const count = state.length / 6, n = Math.sqrt(count)
  type Way = { text: string; turns: number }
  const ways = [...faces].map((f, i) => {
    const side = [...state.slice(i * count, (i + 1) * count)], found = new Map<string, Way>()
    for (const k of loose.includes(f) ? [0, 1, 2, 3] : [0]) {
      const text = rotate(side, k).join('')
      if (!found.has(text)) found.set(text, { text, turns: (rotations[i] + k) % 4 })
    }
    return [...found.values()]
  })
  // No piece has a color twice, or two that are on opposite sides.
  let all: Way[][] = [[]]
  for (let b = 0; b < 6; b++) all = all.flatMap(before => ways[b].filter(way => before.every((other, a) =>
    a % 3 === b % 3 || joined(n, a, b).every(([i, j]) => faces.indexOf(other.text[i]) % 3 !== faces.indexOf(way.text[j]) % 3)))
    .map(way => [...before, way]))
  const left = all.filter(w => eachOnce(n, w.map(x => x.text)))
  // A cube full of stripes: its sides are easy to read, two at a time.
  if (left.length > 40) return []
  return left.map(w => ({ state: w.map(x => x.text).join(''), rotations: w.map(x => x.turns) }))
    .filter(r => !engine.bigProblems(r.state).length)
}

export const looseSides = (all: Rival[]) => [...faces].filter((_, i) => all.some(r => r.rotations[i] !== all[0].rotations[i])).join('')

// Which two sides, seen together, tell these cubes apart most clearly? Count
// the tiles that differ however the other cube is held. Red is close to
// orange and white to yellow: those count half. When several pairs with the
// most separations clear 2 * n, prefer one solid side next to a patterned one
// (easier to hold), then U before D.
export function clearestPair(cubes: string[]) {
  const count = cubes[0].length / 6, n = Math.sqrt(count), drawn = cubes.map(holds)
  const solid = [...faces].map((_, s) => cubes.every((c) => c.slice(s * count, (s + 1) * count) === cubes[0][s * count].repeat(count)))
  const better = (a: number[], b: number[]) => {
    const i = a.findIndex((v, k) => v !== b[k])
    return i >= 0 && a[i] > b[i]
  }
  let best = '', most = [-1]
  for (const [a, f] of [...faces].entries()) for (let b = a + 1; b < 6; b++) {
    if (!ring[f].includes(faces[b])) continue
    let told = 0, least = Infinity
    for (let i = 0; i < cubes.length; i++) for (let j = 0; j < cubes.length; j++) {
      if (i === j) continue
      let differ = Infinity
      for (let h = 0; h < 24; h++) {
        let sum = 0
        for (const s of [a, b]) for (let k = s * count; k < (s + 1) * count && sum < differ; k++) {
          const c = faces.indexOf(cubes[i][k]), d = drawn[j][h * 6 * count + k]
          if (c !== d) sum += c % 3 === d % 3 && c % 3 < 2 ? .5 : 1
        }
        differ = Math.min(differ, sum)
      }
      if (!differ) continue
      told++
      least = Math.min(least, differ)
    }
    const pair = f + faces[b], clear = told > 0 && least >= 2 * n
    const rank = [told, +clear, +(clear && solid[a] !== solid[b]), +(clear && pair.includes('U')), +(clear && pair.includes('D')), told ? least : 0]
    if (better(rank, most)) {
      most = rank
      best = pair
    }
  }
  return best
}
