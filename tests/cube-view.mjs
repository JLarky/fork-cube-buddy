// A cube seen by a camera: where its tiles are in the picture. For testing the
// scanner without one.
export const faces = 'URFDLB'
const normals = { U: [0, 1, 0], D: [0, -1, 0], F: [0, 0, 1], B: [0, 0, -1], R: [1, 0, 0], L: [-1, 0, 0] }
const ring = { F: 'URDL', R: 'UBDF', B: 'ULDR', L: 'UFDB', U: 'BRFL', D: 'FRBL' }
export const rotate = (grid, turns) => {
  const n = Math.sqrt(grid.length)
  for (let k = 0; k < turns; k++) grid = [...grid].map((_, i) => grid[(n - 1 - (i % n)) * n + Math.floor(i / n)])
  return [...grid]
}
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0)
const cross = ([a, b, c], [x, y, z]) => [b * z - c * y, c * x - a * z, a * y - b * x]
const unit = (v) => v.map((x) => x / Math.hypot(...v))

// The middle of each row, with half a side as 1.
export const middles = (n, outer) => {
  const pitch = 2 / (n - 2 + 2 * outer)
  return Array.from({ length: n }, (_, i) =>
    i === 0 ? -1 + (outer * pitch) / 2 : i === n - 1 ? 1 - (outer * pitch) / 2 : (i - (n - 1) / 2) * pitch)
}

// Look at the sides given, each as much as its weight says, with any roll.
export function camera(weights, roll, size = 75, far = 7) {
  const to = unit([0, 1, 2].map((i) => Object.entries(weights).reduce((s, [f, w]) => s + w * normals[f][i], 0)))
  const up = unit(cross(to, Math.abs(to[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]))
  const side = cross(up, to)
  const [s, c] = [Math.sin(roll), Math.cos(roll)]
  const x = up.map((v, i) => v * c + side[i] * s)
  const y = cross(x, to)
  const scale = size * far
  return { to: to.map((v) => v * far), x, y: y, scale, center: 240 }
}
export const axes = (face) => ({ out: normals[face], right: normals[ring[face][1]], down: normals[ring[face][2]] })
export function project({ to, x, y, scale, center }, p) {
  const far = Math.hypot(...to)
  const z = far - dot(p, to) / far
  return [center + (dot(p, x) * scale) / z, center + (dot(p, y) * scale) / z]
}
// What the detector would find of one side: `turns` is how it reads the picture.
export function see(cam, state, face, paints, { outer = 1.4, turns = 0, noise = 0, random = Math.random } = {}) {
  const count = state.length / 6
  const n = Math.sqrt(count)
  const at = middles(n, outer)
  const { out, right, down } = axes(face)
  const points = Array.from({ length: count }, (_, i) =>
    project(cam, out.map((v, k) => v + right[k] * at[i % n] + down[k] * at[Math.floor(i / n)])))
  const start = faces.indexOf(face) * count
  const colors = [...state.slice(start, start + count)].map((c) =>
    paints[c].map((v) => Math.max(0, Math.min(255, Math.round(v + noise * (random() - 0.5))))))
  return { colors: rotate(colors, turns), points: rotate(points, turns), confidence: 0.9, outer }
}

// A real 7x7 with stripes. Many cubes fit its colors.
const seen = {
  U: 'RW GW RW GW RW GW RW', R: 'YR BR YR BR YR GO YR', F: 'GO WB GO YG GO YG GO',
  D: 'OY BY OY BY OY BY OY', L: 'WO BR WO GO WO GO WO', B: 'BR WB BR WB BR YG BR',
}
export const striped = [...faces].map((f, k) => {
  const tiles = seen[f].split(' ').flatMap((row) => Array.from({ length: 7 }, (_, i) => faces['WRGYOB'.indexOf(row[i % 2])]))
  return rotate(tiles, [1, 2, 0, 2, 0, 2][k]).join('')
}).join('')
