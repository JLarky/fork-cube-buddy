import { side } from './engine'
import type { View } from './live-match'
import { ring, rotate } from './tracker'

type Point = [number, number]
const blend = (p: Point, q: Point, t: number): Point => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]

// A clockwise turn pulls the top row left, the right column up, etc. in
// the view of a neighboring face. The camera mirrors the entire drawing
// with the video; neither the move nor the detected colors are reflected.
export function movingRow(view: View, move: string, goal: string) {
  const direction = ring[view.face].indexOf(move[0])
  if (direction < 0 || view.turns === undefined) return
  const edge = (direction + 4 - view.turns) % 4
  const at = (i: number) => view.corners[(edge + i) % 4]
  const left = blend(at(0), at(3), 1 / 3)
  const right = blend(at(1), at(2), 1 / 3)
  const ends = [blend(at(0), left, 0.5), blend(at(1), right, 0.5)]
  if (!move.endsWith("'")) ends.reverse()
  const cells = [
    [0, 1, 2],
    [2, 5, 8],
    [6, 7, 8],
    [0, 3, 6],
  ][edge]
  const target = rotate([...side(goal, view.face)], (4 - view.turns) % 4)
  return {
    bounds: [at(0), at(1), right, left],
    start: blend(ends[0], ends[1], 0.15),
    end: blend(ends[0], ends[1], 0.85),
    vertical: edge % 2 === 1,
    colors: cells.map((i) => target[i]),
  }
}

// Draw only on a verified pose. Prefer a strip over the turning face, as
// it shows which pieces travel together and what will replace them.
export function guideInk(views: View[], move: string, goal: string) {
  const row = views.map((v) => movingRow(v, move, goal)).find(Boolean)
  const face = views.find((v) => v.face === move[0])
  if (!row && !face) return
  let bounds: Point[], path: string
  if (row) {
    bounds = row.bounds
    path = `M${row.start} L${row.end}`
  } else {
    bounds = face!.corners
    const points = face!.points
    const arc = move.endsWith("'") ? [5, 2, 1, 0, 3] : [3, 0, 1, 2, 5]
    const [a, b, c, d, e] = arc.map((i) => points[i])
    path = `M${a} Q${b} ${c} Q${d} ${e}`
  }
  const width = Math.max(3, Math.hypot(bounds[1][0] - bounds[0][0], bounds[1][1] - bounds[0][1]) / 19)
  return {
    row,
    svg: `<g class="live-arrow" stroke-width="${width}">
    <defs><marker id="live-tip" viewBox="0 0 4 4" refX="3.5" refY="2" markerWidth="3.5" markerHeight="3.5" orient="auto"><path d="M0 0L4 2L0 4Z" fill="#ffdf46"/></marker></defs>
    <polygon points="${bounds.join(' ')}" stroke-width="${width * 0.55}"/>
    <path d="${path}" fill="none" stroke="#ffdf46" marker-end="url(#live-tip)"/>
  </g>`,
  }
}
