import * as T from 'three'

// Arrows for the turns of a big cube, to try out: ?arrow=a, b, c or d in the
// address (it is remembered), or localStorage.arrow. Without it, d.
//  d  the app's own arrow, with two heads for a half turn (in cube.ts)
//  a  a dial around the turning side: a quarter or a half of its circle
//  b  a slim line along the seam of the turning block, one or two heads
//  c  an arrow outside of the cube, in line with the block, and the angle
export type ArrowKind = 'a' | 'b' | 'c' | 'd'
const isKind = (x: unknown): x is ArrowKind => x === 'a' || x === 'b' || x === 'c' || x === 'd'
export function arrowKind(): ArrowKind {
  const asked = new URLSearchParams(location.search).get('arrow')
  if (isKind(asked)) localStorage.arrow = asked
  return isKind(localStorage.arrow) ? localStorage.arrow : 'd'
}
// How much room the cube and its arrow take, and how far up the cube moves.
export const arrowFrame = { a: [5.75, 0], b: [5.34, 0], c: [6.15, 0.33] } as const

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

function label(text: string) {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 128
  const pen = canvas.getContext('2d')!
  pen.fillStyle = white
  pen.font = "900 92px 'Chivo Variable', sans-serif"
  pen.textAlign = 'center'
  pen.textBaseline = 'middle'
  pen.fillText(text, 134, 68)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  const sprite = new T.Sprite(new T.SpriteMaterial({ map, depthTest: false, depthWrite: false }))
  sprite.scale.set(1.08, 0.54, 1)
  sprite.renderOrder = 5
  return sprite
}

// The block turns around `axis`, counterclockwise for sign 1, and reaches from
// `low` to `high` along it. `eye` points at the viewer. All in cube coordinates.
export function turnArrow(kind: Exclude<ArrowKind, 'd'>, { axis, sign, half, low, high, eye }: {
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

  if (kind === 'a') {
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
  } else if (kind === 'b') {
    // One head for each quarter: the first of two ends at the cube's edge.
    const long = 0.3 / Math.sqrt(1 - tail.dot(eye) ** 2)
    const seam = high < 1.49 ? high : low
    const reach = half ? 1.32 : 0.1 // beyond the middle of both sides
    const face = 1.545
    const length = 2 * (face + reach)
    add({
      length,
      at: (s) => {
        const d = s - length / 2
        return tail.clone().multiplyScalar(d < 0 ? face : face - d)
          .addScaledVector(head, d < 0 ? face + d : face).addScaledVector(axis, seam)
      },
      across: () => axis,
    }, 0.042, 0.024, { long, wide: 0.18, tips: half ? [0, length / 2 + 0.03] : [0] })
  } else {
    // Beyond the end of the block's row on one of the two sides, whichever
    // direction we see less shortened.
    const seen = (v: T.Vector3) => 1 - v.dot(eye) ** 2
    const push = seen(head) > seen(tail)
    const direction = push ? head : tail.clone().negate()
    const middle = (low + high) / 2
    const length = half ? 0.92 : 0.7, gap = 0.12
    const start = (push ? tail : head).clone().multiplyScalar(1.5).addScaledVector(axis, middle)
      .addScaledVector(direction, push ? -1.5 - gap - length : 1.5 + gap)
    add({ length, at: (s) => start.clone().addScaledVector(direction, s), across: () => axis },
      0.1, 0.03, { long: 0.38, wide: 0.31, tips: half ? [0, 0.44] : [0] })
    const text = label(half ? '180°' : '90°')
    text.position.copy(start).addScaledVector(direction, length / 2).addScaledVector(axis, 0.78)
    group.add(text)
  }
  return group
}
