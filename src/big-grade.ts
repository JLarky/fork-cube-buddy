import { faces, side } from './engine'
import { isSolved } from './big-moves'
import { ring, rotate } from './tracker'

// Upper bounds from random turns. Paired edges or orderly centers can
// hold a cube at "poorly scrambled" even when few neighbors match.
const limits = {
  5: { well: { neighbors: 51, edges: 3, centers: 15 }, almost: { neighbors: 71, edges: 10, centers: 22 }, poor: 139 },
  7: { well: { neighbors: 101, edges: 6, centers: 37 }, almost: { neighbors: 151, edges: 20, centers: 65 }, poor: 294 },
}

// Average and spread of 4000 solved cubes after 60 (5x5) or 100 (7x7) random turns.
const typical = {
  5: { neighbors: [41, 6], edges: [1, 1], centers: [8, 2.6] },
  7: { neighbors: [85, 9], edges: [2, 1.5], centers: [24, 4.6] },
} as const

// How much less mixed than a typical random cube: 0 for as good or better.
export function shortfall(state: string, n: 5 | 7) {
  const grade = gradeBig(state, n)
  return (['neighbors', 'edges', 'centers'] as const).reduce((sum, key) => {
    const [average, spread] = typical[n][key]
    return sum + Math.max(0, (grade[key] - average) / spread)
  }, 0)
}

export function gradeBig(state: string, n: 5 | 7) {
  let neighbors = 0, edges = 0, centers = 0
  const mid = (n * n - 1) / 2
  // Read each shared edge at the top of both faces, in opposite directions.
  const row = (f: string, g: string) =>
    rotate([...side(state, f)], (4 - ring[f].indexOf(g)) % 4).slice(1, n - 1)

  for (const f of faces) {
    const tiles = side(state, f)
    for (let i = 0; i < tiles.length; i++) {
      const x = i % n, y = Math.floor(i / n)
      if (x && tiles[i] === tiles[i - 1]) neighbors++
      if (y && tiles[i] === tiles[i - n]) neighbors++
      if (x && x < n - 1 && y && y < n - 1 && i !== mid && tiles[i] === tiles[mid]) centers++
    }
    for (const g of ring[f]) {
      if (g < f) continue
      const a = row(f, g), b = row(g, f).reverse()
      for (let i = 1; i < a.length; i++)
        if (a[i] === a[i - 1] && b[i] === b[i - 1]) edges++
    }
  }

  const { well, almost, poor } = limits[n]
  const within = (max: typeof well) => neighbors <= max.neighbors && edges <= max.edges && centers <= max.centers
  const grade = isSolved(state) ? 'solved' : within(well) ? 'well' : within(almost) ? 'almost'
    : neighbors <= poor ? 'poor' : 'near'
  return { grade, neighbors, edges, centers, well } as const
}
