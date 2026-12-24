import * as T from 'three'

// Arrows for the turns of a big cube, to try out: ?arrow=a or d in the
// address (it is remembered), or localStorage.arrow. Without it, d.
//  d  the app's own arrow, with two heads for a half turn (in cube.ts)
//  a  a dial around the turning side: a quarter or a half of its circle
export type ArrowKind = 'a' | 'd'
const isKind = (x: unknown): x is ArrowKind => x === 'a' || x === 'd'
export function arrowKind(): ArrowKind {
  const asked = new URLSearchParams(location.search).get('arrow')
  if (isKind(asked)) localStorage.arrow = asked
  return isKind(localStorage.arrow) ? localStorage.arrow : 'd'
}

type Path = { length: number; at: (s: number) => T.Vector3; across: (s: number) => T.Vector3 }
type Heads = { long: number; wide: number; tips: number[] } // tips: how far each lies from the end
const white = '#fffdf6', navy = '#141c33'

function ribbon(path: Path, half: number, pad: number, color: string, order: number, opacity = 1, heads?: Heads) {
  const vertices: number[] = [], indices: number[] = []
  const strip = (from: number, to: number, width: (t: number) => number) => {
    const n = Math.max(2, Math.ceil((to - from) * 24))
    for (let i = 0; i <= n; i++) {
      const s = from + ((to - from) * i) / n
      const p = path.at(s), w = path.across(s).clone().multiplyScalar(width(i / n))
      const k = vertices.length / 3
      vertices.push(...p.clone().sub(w).toArray(), ...p.clone().add(w).toArray())
      if (i) indices.push(k - 2, k, k + 1, k - 2, k + 1, k - 1)
    }
  }
  const tip = path.length
  if (heads) {
    const { long, wide, tips } = heads
    strip(-pad, tip - long, () => half + pad)
    for (const back of tips) {
      const end = tip - back
      strip(end - long - pad, end + pad * 1.9, (t) => (1 - t) * (wide + pad * 2.4))
    }
  } else strip(0, tip, () => half + pad)
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  geometry.setIndex(indices)
  const mesh = new T.Mesh(geometry, new T.MeshBasicMaterial({
    color, side: T.DoubleSide, depthWrite: false, transparent: opacity < 1, opacity,
  }))
  mesh.renderOrder = order
  return mesh
}

// The block turns around `axis`, counterclockwise for sign 1, and reaches from
// `low` to `high` along it. `eye` points at the viewer. All in cube coordinates.
export function dial({ axis, sign, half, low, high, eye }: {
  axis: T.Vector3; sign: number; half: boolean; low: number; high: number; eye: T.Vector3
}) {
  const group = new T.Group()
  // Of the four sides around the axis we see two. The turn goes from one to the other.
  const onward = (v: T.Vector3) => axis.clone().cross(v).multiplyScalar(sign)
  const around = ['x', 'y', 'z'].flatMap((k) => [1, -1].map((s) => {
    const v = new T.Vector3()
    v[k as 'x'] = s
    return v
  })).filter((v) => Math.abs(v.dot(axis)) < 0.5)
  const tail = around.find((v) => v.dot(eye) > 0 && onward(v).dot(eye) > 0)!
  const head = onward(tail)
  const outer = high > 1.49
  const add = (path: Path, width: number, pad: number, heads: Heads) =>
    group.add(ribbon(path, width, pad, navy, 1, 1, heads), ribbon(path, width, 0, white, 2, 1, heads))

  const radius = 2.24
  const height = !outer ? (low + high) / 2 : axis.dot(eye) > 0 ? high + 0.26 : high
  const circle = (from: number, angle: number): Path => {
    const place = (s: number, r = radius) => tail.clone().multiplyScalar(Math.cos(from + s / radius) * r)
      .addScaledVector(head, Math.sin(from + s / radius) * r)
    return {
      length: angle * radius,
      at: (s) => place(s).addScaledVector(axis, height),
      // Always face the viewer, so the line is equally wide everywhere.
      across: (s) => place(s + 0.01).sub(place(s - 0.01)).cross(eye).normalize(),
    }
  }
  const angle = half ? Math.PI : Math.PI / 2
  group.add(ribbon(circle(0, 2 * Math.PI), 0.014, 0, white, 0.8, 0.38))
  add(circle(Math.PI / 4 - angle / 2, angle), 0.048, 0.028, { long: 0.42, wide: 0.19, tips: [0] })
  return group
}
