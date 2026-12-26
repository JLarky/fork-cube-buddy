import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { outerRow, parse, sizeOf } from './big-moves'
import { liveBudget } from './learn/live-budget'
import { COLORS } from './palette'

// A teacher points at more than one thing at a time. Pieces are named by
// their colors and keep their outline through a turn; the spot is a place
// on the cube, drawn on top, and only rides along with a layer when asked.
export type Mark = { piece: string; tone?: 'piece' | 'arm' | 'place' }
export type CubeOptions = {
  move?: string
  reverseHalf?: boolean
  twice?: boolean // a half turn in two steps
  duration?: number // a single timed move instead of a repeating lesson preview
  piece?: string
  view?: string
  orientation?: string
  interactive?: boolean
  selectable?: string[]
  onPick?: (piece: string) => void
  marks?: Mark[]
  markedTiles?: number[] // big centers share colors, so point by sticker index
  spot?: { at: string; ride?: boolean }
  look?: [pitch: number, yaw: number] // resting camera, relative to the usual front-right view
  glide?: boolean // swing over from the previous look or grip instead of jumping
  onTap?: (piece: string) => void // every piece reports a tap, and none is outlined
  carry?: string // the grip we come from: show the whole cube turning from it, again and again
  steady?: boolean // one size and one center, whatever happens to the cube
  only?: string[] // the pieces that keep their colors, all others turn gray
  progress?: HTMLCanvasElement
  progressPieces?: string[]
  twisting?: boolean
  yellowCorners?: boolean
  yellowEdges?: boolean
  yellowCross?: boolean
  tilted?: HTMLCanvasElement
  heads?: boolean // the arrow ends in one head for a quarter turn, in two for a half turn
  after?: { state: string; canvas: HTMLCanvasElement; before: HTMLCanvasElement } // big cubes: point out the turning layers, and draw the cube after and before the turn here
  behind?: HTMLCanvasElement // also draw the cube here, always from the opposite corner
}
// From the front right and above to the back left and below. Together the two
// looks show every sticker.
const opposite: [pitch: number, yaw: number] = [-0.88, Math.PI]
const glare = (pitch: number) => 1 + 0.87 * Math.min(0, pitch)
const tapDistance = 6
const faces = 'URFDLB'
const normal: Record<string, T.Vector3> = {
  U: new T.Vector3(0, 1, 0),
  R: new T.Vector3(1, 0, 0),
  F: new T.Vector3(0, 0, 1),
  D: new T.Vector3(0, -1, 0),
  L: new T.Vector3(-1, 0, 0),
  B: new T.Vector3(0, 0, -1),
}

// The columns are right, up and out, as seen looking straight at the face.
function basis(face: string) {
  const out = normal[face]
  const up = face === 'U' ? normal.B : face === 'D' ? normal.F : normal.U
  return { out, up, right: up.clone().cross(out) }
}

function facelets(p: T.Vector3, n: number) {
  return [...faces].flatMap((f, i) => {
    const { out, up, right } = basis(f)
    if (p.dot(out) !== (n - 1) / 2) return []
    const axis = out.x ? 0 : out.y ? 1 : 2
    return [{ axis, index: n * n * i + (n * n - 1) / 2 - n * p.dot(up) + p.dot(right) }]
  })
}

// `at` counts pieces from the middle of the cube, and `home` is the way a
// piece faces: 1 or -1 along every axis on which it shows a side. `center` is
// where it is drawn: wider outer rows reach `extra` further on both sides.
type Piece = { at: T.Vector3; home: T.Vector3; center: T.Vector3; stickers: ReturnType<typeof facelets> }
type Size = { n: number; pieces: Piece[]; extra: number; scale: number }
const sizes = new Map<number, Size>()
// Every size takes up the room of a 3x3. Pieces you can't see aren't drawn.
function sized(n: number): Size {
  const known = sizes.get(n)
  if (known) return known
  const h = (n - 1) / 2
  const extra = (outerRow(n) - 1) / 2
  const outward = (x: number) => (Math.abs(x) === h ? Math.sign(x) : 0)
  const pieces: Piece[] = []
  for (let i = 0; i < n ** 3; i++) {
    const at = new T.Vector3((i % n) - h, (Math.floor(i / n) % n) - h, Math.floor(i / n ** 2) - h)
    const home = new T.Vector3(outward(at.x), outward(at.y), outward(at.z))
    const center = at.clone().addScaledVector(home, extra)
    if (home.lengthSq()) pieces.push({ at, home, center, stickers: facelets(at, n) })
  }
  const size = { n, pieces, extra, scale: 3 / (n + 4 * extra) }
  sizes.set(n, size)
  return size
}
const { pieces } = sized(3)
// Counted from the turning face, so 0 is the outer layer.
const depthOf = (at: T.Vector3, axis: T.Vector3, n: number) => Math.round((n - 1) / 2 - at.dot(axis))

// Colors of the piece at a position, one for each of the given faces.
export function pieceAt(state: string, position: string) {
  const slot = pieces.find(
    ({ stickers }) =>
      stickers.length === position.length &&
      stickers.every(({ index }) => position.includes(faces[Math.floor(index / 9)])),
  )!
  return [...position]
    .map((f) => state[slot.stickers.find(({ index }) => faces[Math.floor(index / 9)] === f)!.index])
    .join('')
}

// Face occupied by each color of the requested edge or corner. This lets
// teaching hints describe the same piece as the highlighted model.
export function pieceLocation(state: string, colors: string) {
  const slot = pieces.find(
    ({ stickers }) =>
      stickers.length === colors.length && stickers.every(({ index }) => colors.includes(state[index])),
  )!
  return [...colors]
    .map((c) => {
      const sticker = slot.stickers.find(({ index }) => state[index] === c)!
      return faces[Math.floor(sticker.index / 9)]
    })
    .join('')
}

export type CubeStyle = 'simplified' | 'classic' | 'speed'

// A big cube has many more pieces, each of them smaller on screen. Coarser
// curves keep a whole 7x7 within twice the triangles of a 3x3.
const detail = (n: number) =>
  n <= 3
    ? { plain: 5, body: 5, steps: 8, bevels: 4, lean: 0 }
    : n <= 5
      ? { plain: 4, body: 2, steps: 4, bevels: 2, lean: 0.02 }
      : { plain: 3, body: 1, steps: 3, bevels: 2, lean: 0.02 }

// One instanced mesh for all pieces. The detailed models add a rounded
// tile to each face of the body; only the outward tiles are drawn.
function cubieGeometry(style: CubeStyle, n: number) {
  const { plain, body, steps, bevels, lean } = detail(n)
  const { size, radius } = {
    simplified: { size: 0.989, radius: 0.108 },
    classic: { size: 0.984, radius: 0.066 },
    speed: { size: 0.964, radius: 0.177 },
  }[style]
  const geometry = new RoundedBoxGeometry(size, size, size, style === 'simplified' ? plain : body, radius)
  const side = new T.BufferAttribute(new Float32Array(geometry.attributes.position.count * 3), 3)
  for (const { start, count, materialIndex } of geometry.groups) {
    const n = normal['RLUDFB'[materialIndex!]]
    for (let i = start; i < start + count; i++) side.setXYZ(i, n.x, n.y, n.z)
  }
  geometry.setAttribute('side', side)
  if (style === 'simplified') return geometry

  const positions = [...geometry.attributes.position.array]
  const normals = [...geometry.attributes.normal.array]
  const sides = [...side.array]
  const indices = Array.from({ length: side.count }, (_, i) => i)
  const caps = new Array<number>(side.count * 4).fill(0)
  const { half, corner, bevel, top, base } = {
    classic: { half: 0.416, corner: 0.08, bevel: 0.014, top: 0.503, base: 0.48 },
    speed: { half: 0.494, corner: 0.056, bevel: 0.045, top: 0.497, base: 0.35 },
  }[style]
  for (const f of faces) {
    const { out, right, up } = basis(f)
    const center = positions.length / 3
    positions.push(...out.clone().multiplyScalar(top).toArray())
    normals.push(...out.toArray())
    sides.push(...out.toArray())
    caps.push(0, 0, 0, 1)
    // Sweep a quarter-circle bevel around a rounded square, then extend
    // its walls into the cubie. Each ring has four 90-degree corner arcs.
    const ring = 4 * (steps + 1)
    for (let row = 0; row <= bevels + 2; row++) {
      const angle = (Math.min(row, bevels) * Math.PI) / (2 * bevels)
      const width = corner - bevel + bevel * Math.sin(angle)
      const z = row > bevels ? base : top - bevel + bevel * Math.cos(angle)
      const start = positions.length / 3
      for (let i = 0; i < ring; i++) {
        const quadrant = Math.floor(i / (steps + 1))
        const a = ((quadrant + (i % (steps + 1)) / steps) * Math.PI) / 2
        const radial = right.clone().multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a))
        const diagonal = right
          .clone()
          .multiplyScalar(quadrant === 0 || quadrant === 3 ? 1 : -1)
          .addScaledVector(up, quadrant < 2 ? 1 : -1)
        const p = out
          .clone()
          .multiplyScalar(z)
          .addScaledVector(diagonal, half - corner)
          .addScaledVector(radial, width)
        // Return the lip underneath the cap so the gap stays closed mid-turn.
        if (row === bevels + 2) p.multiplyScalar(0.82)
        else if (row > bevels) p.addScaledVector(diagonal, -lean)
        const n = out.clone().multiplyScalar(Math.cos(angle)).addScaledVector(radial, Math.sin(angle))
        positions.push(...p.toArray())
        normals.push(...n.toArray())
        sides.push(...out.toArray())
        // Change in position per unit of extra corner radius.
        caps.push(...radial.sub(diagonal).toArray(), 1)
        const j = start + i
        const k = start + ((i + 1) % ring)
        if (row === 0) indices.push(center, j, k)
        else indices.push(j - ring, j, k, j - ring, k, k - ring)
      }
    }
  }
  geometry.clearGroups()
  geometry.setIndex(indices)
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new T.Float32BufferAttribute(normals, 3))
  geometry.setAttribute('side', new T.Float32BufferAttribute(sides, 3))
  geometry.setAttribute('cap', new T.Float32BufferAttribute(caps, 4))
  geometry.deleteAttribute('uv')
  return geometry
}

function body(style: CubeStyle, { n, pieces }: Size, material = plastic(style)) {
  const geometry = cubieGeometry(style, n)
  for (const name of ['border', 'tone', 'fade'])
    geometry.setAttribute(name, new T.InstancedBufferAttribute(new Float32Array(pieces.length), 1))
  for (const name of ['home', 'paintX', 'paintY', 'paintZ']) {
    geometry.setAttribute(name, new T.InstancedBufferAttribute(new Float32Array(pieces.length * 3), 3))
  }
  return new T.InstancedMesh(geometry, material, pieces.length)
}

function plastic(style: CubeStyle) {
  // Analytic softboxes in camera space. Occlusion increases as normals turn
  // into a seam, but the exposed outside corners still catch the lights.
  return new T.ShaderMaterial({
    defines: { [style.toUpperCase()]: 1 },
    uniforms: { shine: { value: 1 }, extra: { value: 0 } },
    vertexShader: `
      #ifndef SIMPLIFIED
        attribute vec4 cap;
        varying float tile, depth;
      #endif
      attribute vec3 side, home, paintX, paintY, paintZ;
      attribute float border, tone, fade;
      uniform float extra;
      varying vec3 paint, N, eye, sticker;
      varying vec2 wider;
      varying float ao, ink, faded;
      void main() {
        ink = tone;
        faded = fade;
        paint = abs(side.x) * paintX + abs(side.y) * paintY + abs(side.z) * paintZ;
        float exposure = dot(home, normal);
        vec3 p = position;
        #ifdef SIMPLIFIED
          sticker = vec3(uv - .5, border);
          if (dot(home, side) < .5) {
            sticker.z = 0.;
            paint = vec3(.018, .024, .053) + .36 * (paintX + paintY + paintZ) * smoothstep(.27, .7, exposure);
          }
          ao = smoothstep(.48, 1., exposure);
        #else
          tile = cap.w;
          depth = dot(p, side);
          #ifdef SPEED
            // Only corners at a four-way junction are deeply rounded. Keep
            // the outer silhouette square, even on the same piece.
            float faceCount = dot(home, home);
            if (dot(sign(p), home) <= 2. - faceCount) {
              p += cap.xyz * (.24 - .086 * (faceCount - 1.));
            }
          #endif
          if (tile > .5 && dot(home, side) < .5) p = vec3(0.);
          vec2 face = abs(side.x) > .5 ? p.zy : abs(side.y) > .5 ? p.xz : p.xy;
          sticker = vec3(face, border * tile);
          ao = smoothstep(.1, 1., exposure);
          #ifdef SPEED
            // Light bounces off the pale plastic inside a speed cube.
            ao = mix(.455, 1., ao);
          #endif
        #endif
        N = normalMatrix * mat3(instanceMatrix) * (normal + .145 * p);
        // A wider piece is pulled apart in the middle. Its corners, gaps and
        // outline stay as they are.
        vec3 grow = extra * abs(home);
        wider = abs(side.x) > .5 ? grow.zy : abs(side.y) > .5 ? grow.xz : grow.xy;
        sticker.xy += sign(sticker.xy) * wider;
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(p + sign(p) * grow, 1.);
        eye = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      #ifndef SIMPLIFIED
        varying float tile, depth;
      #endif
      varying vec3 paint, N, eye, sticker;
      varying vec2 wider;
      varying float ao, ink, faded;
      uniform float shine;
      void main() {
        vec3 n = normalize(N), v = normalize(eye);
        vec3 r = reflect(-v, n);
        float key = dot(n, normalize(vec3(-.53, .78, .45)));
        vec3 light = vec3(.70, .72, .79) + .28 * key + .046 * (eye.x - eye.y) + .13 * max(0., n.z - .4);
        // Seen from below, the sides tip back into the softbox above. Dim
        // it there, or the glare washes out the colors we came to look at.
        float panel = shine * pow(max(0., dot(r, normalize(vec3(-.75, .7, .28)))), 14.);
        float rim = shine * pow(max(0., dot(r, normalize(vec3(.8, .59, -.3)))), 22.);
        float fresnel = pow(1. - clamp(dot(n, v), 0., 1.), 4.);
        // Diffuse bounce keeps the shadow side readable. White caps reflect
        // more of the environment, but the seams still get full occlusion.
        float white = smoothstep(.70, .93, min(paint.r, min(paint.g, paint.b)));
        vec3 color = paint * mix(light, vec3(1.), .20 + .56 * white);
        color -= (.68 - .5 * white) * max(color - vec3(.77, .8, .86), 0.);
        #ifdef SIMPLIFIED
          color += .43 * panel + .34 * rim + (.065 - .21 * paint) * fresnel;
        #else
          // The softboxes behind the cube skim the top and the glossy rims.
          float sky = pow(max(0., dot(r, normalize(vec3(.29, .72, -.63)))), 10.);
          float strip = pow(max(0., dot(r, normalize(vec3(-.92, .16, -.33)))), 16.);
          float sheen = panel + .75 * rim + .62 * sky + .52 * strip;
          vec3 gloss = .32 + .68 * paint;
          color = pow(max(color, vec3(0.)), vec3(1.26)) * (1.10 - .08 * white);
          #ifdef CLASSIC
            if (tile < .5) {
              color = vec3(.007, .007, .009) * light + .52 * sheen * sheen + .10 * fresnel;
            } else {
              color += gloss * (.15 - .09 * white) * sheen + .045 * fresnel;
              color *= mix(.52, 1., smoothstep(.49, .503, depth));
            }
          #else
            color += gloss * (.19 - .13 * white) * sheen + (.035 - .17 * white) * fresnel;
            if (tile < .5) color = vec3(.39, .34, .24);
            else {
              color = mix(vec3(.17, .15, .10), color, smoothstep(.32, .47, depth));
              color *= mix(.86, 1., smoothstep(.48, .497, depth));
            }
          #endif
        #endif
        color *= mix(.21, 1., ao);
        // Layers that stay put step back, but keep their hue. Marks are drawn
        // after this, at full strength.
        if (faded > 0.) {
          vec3 seen = pow(clamp(color, 0., 1.), vec3(1. / 2.2));
          color = pow(mix(seen, vec3(.11), .33 * faded), vec3(2.2));
        }
        // Each sticker has its own UV square. Trace a rounded rectangle in
        // that space so the ink stays on the plastic throughout a turn.
        float width = sticker.z;
        if (width > 0.) {
          #ifdef CLASSIC
            float d = length(max(abs(sticker.xy) - .27 - wider, 0.)) - .07;
          #else
            float d = length(max(abs(sticker.xy) - .27 - wider, 0.)) - .11;
          #endif
          float aa = clamp(.5 * fwidth(d), .001, .05);
          // The piece keeps its white and navy ring. A second piece is pink,
          // and the centers that name a place share the spot's blue.
          vec3 inner = ink > 1.5 ? vec3(.03, .12, .78) : ink > .5 ? vec3(.76, .02, .33) : vec3(1.);
          vec3 outer = ink > 1.5 ? vec3(1.) : vec3(.009, .015, .045);
          vec3 line = mix(inner, outer, smoothstep(-aa, aa, d));
          color = mix(line, color, smoothstep(width - aa, width + aa, abs(d)));
        }
        gl_FragColor = vec4(color, 1.);
        #include <colorspace_fragment>
      }`,
  })
}

// Three intersecting spools approximate the fixed hub and the circular tracks
// under the six moving layers. The lips straddle the seams at ±0.5 and stay
// inside the turning radius, even with a layer rotated through 45 degrees.
function mechanism() {
  const lip = [
    new T.Vector2(1.32, 0.39),
    new T.Vector2(1.43, 0.45),
    new T.Vector2(1.45, 0.48),
    new T.Vector2(1.43, 0.5),
    new T.Vector2(1.45, 0.52),
    new T.Vector2(1.43, 0.55),
    new T.Vector2(0, 0.55),
  ]
  const profile = [...lip.map(({ x, y }) => new T.Vector2(x, -y)).reverse(), ...lip]
  const hub = new T.InstancedMesh(new T.LatheGeometry(profile, 64), new T.MeshMatcapMaterial(), 3)
  hub.setMatrixAt(1, new T.Matrix4().makeRotationX(Math.PI / 2))
  hub.setMatrixAt(2, new T.Matrix4().makeRotationZ(Math.PI / 2))
  return hub
}

// A big cube is hollow, and has too many seams for spools. A ball that just
// fits inside fills them instead: whatever layer turns, it stays inside it.
function core() {
  const ball = new T.Mesh(new T.SphereGeometry(1, 48, 32), new T.MeshMatcapMaterial())
  ball.visible = false
  return ball
}

// A ribbon around the moving layer with a contrasting keyline. Local +Y
// follows the turn axis, +Z is the point on the arc nearest the viewer.
// `heads` is for the arrow that counts quarter turns, with a bolder edge.
// `flat` is for an axis that points at us: a ribbon would show only its edge.
function arrow(whole = false, heads = 0, flat = false) {
  const double = heads === 2
  const group = new T.Group()
  // Around one layer, or a longer and wider band around the entire cube.
  // A quarter turn of the cube stays inside its outline: about one side long.
  const { radius, height, from, length, band, head, tip, gap } = whole
    ? double
      ? { radius: 2.26, height: 0, from: -1.25, length: 1.64, band: 0.15, head: 0.34, tip: 0.36, gap: 0.12 }
      : { radius: 2.26, height: 0, from: -0.65, length: 1.08, band: 0.09, head: 0.21, tip: 0.22, gap: 0.12 }
    : { radius: 2.19, height: 1, from: double ? -0.7 : -0.5, length: double ? 0.99 : 0.79, band: 0.074, head: 0.22, tip: 0.22, gap: 0.13 }
  // Two heads need a shorter shaft: the last one stays at the tip.
  const shaft = double ? length - tip - gap : length
  for (const outline of [true, false]) {
    const geometry = new T.BufferGeometry()
    const vertices: number[] = [],
      indices: number[] = []
    function strip(t: number, width: number, joined = true) {
      const x = Math.sin(t) * radius,
        z = Math.cos(t) * radius
      const i = vertices.length / 3
      if (flat) for (const r of [1 + width / radius, 1 - width / radius]) vertices.push(x * r * 0.75, 0, z * r * 0.75)
      else vertices.push(x, height - width, z, x, height + width, z)
      if (i && joined) indices.push(i - 2, i, i + 1, i - 2, i + 1, i - 1)
    }
    const pad = outline ? (heads && !whole ? 0.055 : 0.04) : 0
    for (let i = 0; i <= 24; i++) strip(from - pad / 2 + (i * shaft) / 24, band + pad)
    if (heads) {
      // Bend these heads with the ribbon, or a flat one hides its own edge
      // when we see it from the side.
      for (const end of double ? [shaft, length] : [length]) {
        const base = from + end - pad / 2, reach = tip + 1.7 * pad
        for (let i = 0; i <= 8; i++) strip(base + (i * reach) / 8, (head + 1.6 * pad) * (1 - i / 8), i > 0 || end === shaft)
      }
    } else {
      strip(from + length - pad / 2, head + 1.5 * pad)
      strip(from + length + tip + pad, 0)
    }
    geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
    geometry.setIndex(indices)
    const mesh = new T.Mesh(
      geometry,
      new T.MeshBasicMaterial({
        color: whole ? (outline ? '#17213c' : '#ffda32') : outline ? '#ffffff' : '#17213c',
        side: T.DoubleSide,
        depthWrite: false,
      }),
    )
    mesh.renderOrder = outline ? 1 : 2
    group.add(mesh)
  }
  return group
}

// A yellow line around the block of layers that turns: one bar with a dark
// keyline for each edge of the block. Which of them show depends on the view.
function blockOutline() {
  const group = new T.Group()
  for (const dark of [true, false]) {
    const radius = dark ? 0.031 : 0.017
    const material = new T.MeshBasicMaterial({ color: dark ? '#0b0c10' : '#ffe270', depthWrite: false })
    for (let i = 0; i < 12; i++) {
      const bar = new T.Mesh(new T.CapsuleGeometry(radius, 1, 6, 12), material)
      bar.renderOrder = dark ? 0.3 : 0.6
      group.add(bar)
    }
  }
  group.visible = false
  return group
}

// A dashed frame over one place on the cube: up to three tiles, one for
// each outward face. It marks where a piece belongs, whatever sits there.
function placeMarker() {
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { opacity: { value: 1 } },
    vertexShader: `
      varying vec2 at;
      void main() {
        at = uv - .5;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec2 at;
      uniform float opacity;
      void main() {
        float d = length(max(abs(at) - .3, 0.)) - .13;
        float aa = clamp(fwidth(d), .001, .05);
        float ring = 1. - smoothstep(.052 - aa, .052 + aa, abs(d));
        float dash = smoothstep(.42, .5, abs(fract((at.x - at.y) * 4.) - .5) * 2.);
        gl_FragColor = vec4(mix(vec3(1.), vec3(.03, .12, .78), dash), ring * opacity);
        #include <colorspace_fragment>
      }`,
  })
  const group = new T.Group()
  const tile = new T.PlaneGeometry(1, 1)
  for (let i = 0; i < 3; i++) {
    const mesh = new T.Mesh(tile, material)
    mesh.renderOrder = 1
    group.add(mesh)
  }
  group.visible = false
  return group
}

// Hold the cube first, then look at it from the requested view. Turns and
// their arrows stay in the original, canonical cube coordinates.
function held(orientation: string, view = 'F') {
  const { right, up, out } = basis(Object.hasOwn(normal, view) ? view : 'F')
  const rotation = new T.Matrix4().makeBasis(right, up, out).transpose()
  const top = normal[orientation[0]]
  const front = normal[orientation[1]]
  if (top && front && top.dot(front) === 0) {
    rotation.multiply(new T.Matrix4().makeBasis(top.clone().cross(front), top, front).transpose())
  }
  return new T.Quaternion().setFromRotationMatrix(rotation)
}

// The way the big cube turns over between two holds, halfway through.
export function halfway(from: string, to: string) {
  const start = held(from), end = held(to)
  const [turn, second] = wholeTurns(start, end)
  if (turn && !second) return new T.Quaternion().setFromAxisAngle(turn.axis, (turn.quarters * Math.PI) / 4)
  return start.clone().slerp(end, 0.5).multiply(start.invert())
}

// The turns of the whole cube from one hold to another, as we look at it: one
// around an axis of the cube, one that turns it over and brings a side to the
// front at once, or two, first the top and then the front.
function wholeTurns(from: T.Quaternion, to: T.Quaternion) {
  const turn = to.clone().multiply(from.clone().invert())
  const some = (axes: string) => [...axes].flatMap((f) => [1, 2].map((quarters) => ({ axis: normal[f], quarters })))
  const by = ({ axis, quarters }: { axis: T.Vector3; quarters: number }) =>
    new T.Quaternion().setFromAxisAngle(axis, (quarters * Math.PI) / 2)
  const same = (q: T.Quaternion) => q.angleTo(turn) < 0.01
  const one = some('RLUDFB').find((a) => same(by(a)))
  if (one) return [one]
  const over = [normal.R, normal.L].map(side => ({ axis: normal.F.clone().add(side).normalize(), quarters: 2 })).find(a => same(by(a)))
  if (over) return [over]
  return some('RLFB')
    .flatMap((a) => some('UD').map((b) => [a, b]))
    .filter(([a, b]) => same(by(b).multiply(by(a))))
    .sort((a, b) => a[0].quarters + a[1].quarters - b[0].quarters - b[1].quarters)[0] ?? []
}

// Keep a stationary set of pieces apart from the lesson's moving layers and
// annotations. Only the viewing angle changes between turns.
class CrossProgress {
  private yellowHold?: T.Quaternion
  private blocks = body('simplified', sized(3))
  private camera = new T.PerspectiveCamera(T.MathUtils.radToDeg(2 * Math.atan(5.34 / 26)), 1, 1, 30)
  private target = new T.WebGLRenderTarget(1, 1, { samples: 4, colorSpace: T.SRGBColorSpace })
  private image = new ImageData(1, 1)
  private motion = matchMedia('(prefers-reduced-motion: reduce)')
  private frame = 0
  private last = -Infinity
  private busy = false
  private visible = false
  private canvas?: HTMLCanvasElement
  private observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (entry.target === this.canvas) this.visible = entry.isIntersecting
    }
    this.request()
  })
  private resize = new ResizeObserver(() => this.request())

  constructor(private renderer: T.WebGLRenderer) {
    this.camera.position.z = 13
    // The canonical cube already has white on top and green in front.
    pieces.forEach(({ home, center }, i) => {
      this.blocks.geometry.attributes.home.setXYZ(i, home.x, home.y, home.z)
      this.blocks.setMatrixAt(i, new T.Matrix4().makeTranslation(center))
    })
    this.motion.addEventListener('change', this.request)
    document.addEventListener('visibilitychange', this.request)
  }

  show(canvas: HTMLCanvasElement | undefined, state: string, extra: string[] = [], yellowHold?: string, edges = false, corners = false, twisting = false) {
    this.yellowHold = yellowHold ? held(yellowHold) : undefined
    this.observer.disconnect()
    this.resize.disconnect()
    this.visible = false
    this.canvas = canvas
    if (!canvas) return
    const { paintX, paintY, paintZ } = this.blocks.geometry.attributes
    const paints = [paintX, paintY, paintZ]
    pieces.forEach(({ at, stickers }, i) => {
      const center = stickers.length === 1 && at.y !== -1
      const placed = (stickers.length === 2 && at.y === 1 ||
        extra.some(piece => piece.length === stickers.length && stickers.every(({ index }) => piece.includes(state[index])))) &&
        stickers.every(({ index }) => state[index] === faces[Math.floor(index / 9)])
      const cornerHome = corners && stickers.length === 3 && stickers.every(({ index }) =>
        stickers.some(s => faces[Math.floor(s.index / 9)] === state[index]))
      for (const { axis, index } of stickers) {
        const colored = twisting ? at.y === -1 && (stickers.length < 3 || stickers.some(s =>
          Math.floor(s.index / 9) === 3 && state[s.index] === 'D')) : yellowHold
          ? at.y !== -1 || cornerHome || (stickers.length < 3 && axis === 1 && state[index] === 'D') ||
            (edges && stickers.length === 2 && stickers.every(({ index }) => state[index] === faces[Math.floor(index / 9)]))
          : center || placed
        const color = new T.Color(COLORS[colored ? state[index] : '?'])
        paints[axis].setXYZ(i, color.r, color.g, color.b)
      }
    })
    for (const paint of paints) paint.needsUpdate = true
    this.observer.observe(canvas)
    this.resize.observe(canvas)
  }

  private request = () => {
    if (this.visible && !document.hidden && !this.frame) this.frame = requestAnimationFrame(this.draw)
  }

  private draw = async (now: number) => {
    this.frame = 0
    const canvas = this.canvas
    if (!canvas?.isConnected || !this.visible || document.hidden) return
    const size = Math.round(canvas.clientWidth * this.renderer.getPixelRatio())
    if (!size) return
    if (!this.yellowHold && !this.motion.matches) this.request()
    if (this.busy || now - this.last < 32) return this.request()
    this.last = now
    if (size !== this.image.width) {
      this.target.setSize(size, size)
      this.image = new ImageData(size, size)
    }
    const yaw = this.motion.matches ? -0.58 : now * Math.PI / 6000
    if (this.yellowHold) {
      this.blocks.rotation.set(0.74, -0.58, 0)
      this.blocks.quaternion.multiply(this.yellowHold)
    } else this.blocks.rotation.set(0.44, yaw, 0)
    this.renderer.setRenderTarget(this.target)
    this.renderer.render(this.blocks, this.camera)
    this.renderer.setRenderTarget(null)
    this.busy = true
    try {
      await this.renderer.readRenderTargetPixelsAsync(this.target, 0, 0, size, size, new Uint8Array(this.image.data.buffer))
      if (canvas !== this.canvas) return
      if (canvas.width !== size) canvas.width = canvas.height = size
      canvas.getContext('2d')!.putImageData(this.image, 0, 0)
    } finally {
      this.busy = false
    }
  }

  dispose() {
    cancelAnimationFrame(this.frame)
    this.motion.removeEventListener('change', this.request)
    document.removeEventListener('visibilitychange', this.request)
    this.observer.disconnect()
    this.resize.disconnect()
    this.target.dispose()
    this.blocks.dispose()
    this.blocks.geometry.dispose()
    this.blocks.material.dispose()
  }
}

export class Cube {
  private renderer = new T.WebGLRenderer({ antialias: true, alpha: true })
  private canvas = this.renderer.domElement
  private camera = new T.PerspectiveCamera(20, 1, 1, 30)
  private scene = new T.Scene()
  private pivot = new T.Group()
  private size = sized(3)
  private blocks: ReturnType<typeof body>
  private hub = mechanism()
  private core = core()
  private plain = arrow()
  private single = arrow(false, 1)
  private double = arrow(false, 2)
  private guide = this.plain
  private room = 1 // a canvas wider than its place, so that no arrow is cut off
  private wholes = [arrow(true, 1), arrow(true, 2), arrow(true, 2, true)] // a quarter turn, a half turn, one around our line of sight
  private whole = this.wholes[0]
  private air = new T.Group() // turns with the camera, not with the cube
  private carried?: { from: T.Quaternion; turns: ReturnType<typeof wholeTurns> } // how the whole cube turns
  private steady = false
  private progress?: CrossProgress
  private tilted?: HTMLCanvasElement
  private behind?: HTMLCanvasElement
  private outline = blockOutline()
  private block?: { min: T.Vector3; max: T.Vector3; open: Set<string> } // open: faces that show on the cube
  private rests: { canvas: HTMLCanvasElement; blocks: ReturnType<typeof body>; key: string }[] = []
  private place = placeMarker()
  private placeHome?: T.Vector3
  private placeRides = false // the spot travels with its layer instead of waiting for a piece
  private look: [number, number] = [0, 0]
  private observer: ResizeObserver
  private orientation = new T.Quaternion()
  private regrip?: T.Quaternion
  private start = 0
  private frame = 0
  private wake = 0
  private last = 0
  private turn?: { axis: T.Vector3; angle: number; layers?: number[]; duration?: number }
  private twice = false
  private interactive = false
  private picker?: {
    state: string
    ids: (string | undefined)[]
    onPick: CubeOptions['onPick']
    outlined: boolean
  }
  private drag?: { id: number; x: number; y: number; moved: boolean }
  private pitch = 0
  private yaw = 0
  private style: CubeStyle = 'simplified'

  constructor(container: HTMLElement, style: CubeStyle = 'simplified') {
    this.blocks = body(style, this.size)
    this.face()
    const el = this.canvas
    el.style.cssText = 'display:block;width:100%;height:100%'
    container.append(el)
    this.camera.position.z = 13
    this.configureHub(style)
    this.pivot.add(this.blocks, this.hub, this.core, this.plain, this.single, this.double, this.outline, this.place)
    this.air.add(...this.wholes)
    this.scene.add(this.pivot, this.air)
    this.observer = new ResizeObserver(() => this.resize())
    this.observer.observe(container)
    el.addEventListener('pointerdown', this.down)
    el.addEventListener('pointermove', this.move)
    el.addEventListener('pointerup', this.up)
    el.addEventListener('lostpointercapture', this.up)
    el.addEventListener('webglcontextrestored', this.request)
  }

  show(
    state: string,
    {
      move,
      duration,
      reverseHalf = false,
      twice = false,
      piece,
      view = 'F',
      orientation = 'UF',
      interactive = false,
      selectable,
      onPick,
      marks = [],
      markedTiles,
      spot,
      look = [0, 0],
      glide = false,
      onTap,
      carry,
      steady = false,
      only,
      tilted,
      behind,
      heads = false,
      after,
      progress,
      progressPieces,
      yellowCross, yellowEdges, yellowCorners, twisting,
    }: CubeOptions = {},
  ) {
    this.cancelDrag()
    const { n } = this.setSize(sizeOf(state))
    const { pieces } = this.size
    const picking = !!selectable || !!onTap
    const from = glide ? this.orientation.clone() : undefined
    if (from) {
      // Keep looking from where we were. The usual decay then swings the
      // camera over to its new resting place.
      this.pitch += this.look[0] - look[0]
      this.yaw += this.look[1] - look[1]
    } else if (!picking || this.picker?.state !== state) this.pitch = this.yaw = 0
    this.look = look
    this.blocks.material.uniforms.shine.value = glare(look[0])
    this.interactive = interactive || picking
    this.canvas.style.cursor = this.interactive ? 'grab' : ''
    this.canvas.style.touchAction = this.interactive ? 'none' : ''

    this.steady = steady
    this.tilted = tilted
    this.behind = behind
    if (progress) this.progress ??= new CrossProgress(this.renderer)
    this.progress?.show(progress, state, progressPieces, yellowCross ? 'D' + [orientation[1], orientation[0]].find(f => !'UD'.includes(f)) : undefined, yellowEdges || yellowCorners, yellowCorners, twisting)
    this.twice = twice
    this.orientation = held(orientation, view)
    const grip = carry ? held(carry, view) : undefined
    this.carried = grip && { from: grip, turns: wholeTurns(grip, this.orientation) }
    // A change of top color needs a whole-cube flip, not a yaw. Interpolate
    // the grip separately from the learner's camera angle and any face turn.
    this.regrip = from && from.angleTo(this.orientation) > 0.001 ? from : undefined
    const paints = ['paintX', 'paintY', 'paintZ'].map((k) => this.blocks.geometry.attributes[k])
    const ids = pieces.map(({ stickers }) =>
      stickers
        .map((s) => state[s.index])
        .sort()
        .join(''),
    )
    const key = (id: string) => [...id].sort().join('')
    this.picker = undefined
    if (selectable) {
      // Match by sticker colors, but return the caller's spelling of each piece.
      const choices = new Map(selectable.map((id) => [key(id), id]))
      this.picker = { state, ids: ids.map((id) => choices.get(id)), onPick, outlined: true }
    } else if (onTap) this.picker = { state, ids, onPick: onTap, outlined: false }
    const requested = piece && key(piece)
    const target = requested && ids.includes(requested) ? requested : undefined
    const tones = new Map(
      marks.map(({ piece, tone }) => [key(piece), tone === 'arm' ? 1 : tone === 'place' ? 2 : 0]),
    )
    const kept = only && new Set(only.map(key))
    const borders = this.blocks.geometry.attributes.border
    const inks = this.blocks.geometry.attributes.tone
    pieces.forEach(({ stickers }, i) => {
      // Mark pieces with outlines only. Every sticker must still match the physical cube.
      const tone = tones.get(ids[i])
      const marked = ids[i] === target || tone !== undefined || (this.picker?.outlined && this.picker.ids[i])
      const tile = markedTiles && stickers.some(s => markedTiles.includes(s.index))
      const matchingCenter = stickers.length === 1 && target?.includes(ids[i])
      borders.setX(i, tile ? 0.10 : marked ? 0.05 : matchingCenter ? 0.018 : 0)
      inks.setX(i, tile ? 1 : tone ?? 0)
      for (const { axis, index } of stickers) {
        const color = new T.Color((!kept || kept.has(ids[i]) ? COLORS[state[index]] : undefined) ?? COLORS['?'])
        paints[axis].setXYZ(i, color.r, color.g, color.b)
      }
    })
    borders.needsUpdate = true
    inks.needsUpdate = true
    for (const a of paints) a.needsUpdate = true
    // Places are named by the faces they touch, which only a 3x3 does uniquely.
    const outward = [...((n <= 3 && spot?.at) || '')].map((f) => normal[f]).filter(Boolean)
    const home = outward.reduce((sum, n) => sum.add(n), new T.Vector3())
    this.place.visible = outward.length > 0
    this.place.rotation.set(0, 0, 0)
    this.placeHome = outward.length ? home : undefined
    this.placeRides = !!spot?.ride
    this.place.children.forEach((tile, i) => {
      const out = outward[i]
      tile.visible = !!out
      if (!out) return
      tile.position.copy(home).addScaledVector(out, 0.525)
      tile.quaternion.setFromUnitVectors(normal.F, out)
    })
    this.plain.visible = this.single.visible = this.double.visible = false
    this.guide = !heads ? this.plain : move && /2'?$/.test(move) ? this.double : this.single
    this.room = heads ? 1.12 : 1
    this.canvas.style.width = this.canvas.style.height = `${100 * this.room}%`
    this.canvas.style.margin = `${50 * (1 - this.room)}%`
    this.turn = undefined
    this.block = undefined
    const fades = this.blocks.geometry.attributes.fade
    pieces.forEach((_, i) => fades.setX(i, 0))
    fades.needsUpdate = true
    const big = move && n > 3 ? parse(move, n) : undefined
    if (big) {
      const { face, depths, quarters } = big
      const sign = quarters === 3 ? 1 : -1
      this.aim(normal[face], sign)
      // The arrow runs along the middle of the layers that turn.
      const { extra, scale } = this.size
      const seam = (k: number) => n / 2 - k + (k === 0 ? 2 * extra : k === n ? -2 * extra : 0)
      const middle = (seam(depths[0]) + seam(depths.at(-1)! + 1)) / 2
      if (depths.length < n) this.guide.position.copy(normal[face]).multiplyScalar(middle * scale - 1)
      const layers = depths.length < n ? depths : undefined
      this.turn = { axis: normal[face], layers, duration, angle: (sign * Math.PI) / (quarters === 2 ? 1 : 2) }
      if (after && layers) {
        pieces.forEach(({ at }, i) => fades.setX(i, layers.includes(depthOf(at, normal[face], n)) ? 0 : 1))
        const top = seam(depths[0]) * scale, bottom = seam(depths.at(-1)! + 1) * scale
        const min = new T.Vector3(-1.5, -1.5, -1.5), max = new T.Vector3(1.5, 1.5, 1.5)
        const axis = normal[face].x ? 'x' : normal[face].y ? 'y' : 'z'
        const flip = normal[face][axis] < 0
        max[axis] = flip ? -bottom : top
        min[axis] = flip ? -top : bottom
        const open = new Set([...faces].filter((f) => {
          const k = normal[f].x ? 'x' : normal[f].y ? 'y' : 'z'
          return Math.abs((normal[f][k] > 0 ? max : min)[k]) > 1.49
        }))
        this.block = { min, max, open }
      }
    } else if (n <= 3 && move && /^[URFDLBurfdlbMESxyz]['2]?$/.test(move)) {
      // Slices turn like L, D and F. A small letter takes the slice next to
      // its face along, and x/y/z rotate all layers like R/U/F.
      const face = move[0]
      const whole = 'xyz'.indexOf(face)
      const slice = 'MES'.indexOf(face)
      const axis = normal[whole >= 0 ? 'RUF'[whole] : slice >= 0 ? 'LDF'[slice] : face.toUpperCase()]
      const inner = n === 3 ? [1] : [] // a 2x2 has no slice between its faces
      const layers = whole >= 0 ? undefined : slice >= 0 ? inner : face === face.toUpperCase() ? [0] : [0, ...inner]
      const sign = move.endsWith("'") || (reverseHalf && move.endsWith('2')) ? 1 : -1
      this.turn = { axis, layers, duration, angle: sign * (move.endsWith('2') ? Math.PI : Math.PI / 2) }
      this.aim(axis, sign)
    }
    this.showRests(state, after)
    this.start = performance.now()
    this.resize()
  }

  // The cube at rest, before and after the turn: more sets of pieces that share
  // the material and are only visible while their small picture is drawn.
  private showRests(state: string, after: CubeOptions['after']) {
    for (const { blocks } of this.rests) {
      this.pivot.remove(blocks)
      blocks.geometry.dispose()
      blocks.dispose()
    }
    this.rests = after ? [this.rest(after.canvas, after.state), this.rest(after.before, state)] : []
  }

  private rest(canvas: HTMLCanvasElement, state: string) {
    const blocks = body(this.style, this.size, this.blocks.material)
    const { paintX, paintY, paintZ, home: homes } = blocks.geometry.attributes
    const paints = [paintX, paintY, paintZ]
    this.size.pieces.forEach(({ home, center, stickers }, i) => {
      homes.setXYZ(i, home.x, home.y, home.z)
      blocks.setMatrixAt(i, new T.Matrix4().makeTranslation(center))
      for (const { axis, index } of stickers) {
        const color = new T.Color(COLORS[state[index]])
        paints[axis].setXYZ(i, color.r, color.g, color.b)
      }
    })
    blocks.geometry.attributes.fade.array.set(this.blocks.geometry.attributes.fade.array)
    blocks.scale.setScalar(this.size.scale)
    blocks.frustumCulled = false
    blocks.visible = false
    this.pivot.add(blocks)
    return { canvas, blocks, key: '' }
  }

  private drawRest(rest: Cube['rests'][number], grip: T.Quaternion) {
    const { canvas, blocks, key } = rest
    const now = [canvas.clientWidth, this.canvas.width, this.pitch, this.yaw, ...grip.toArray()].join()
    if (now === key) return
    rest.key = now
    this.blocks.visible = false
    this.outline.visible = !!this.block
    this.outline.rotation.set(0, 0, 0)
    blocks.visible = true
    this.drawSmall(canvas, grip, [this.look[0] + this.pitch, this.look[1] + this.yaw])
    blocks.visible = false
    this.blocks.visible = true
  }

  // Lay the bars along the edges of the block that outline it from here. An
  // edge between two sides we both see is inside the outline: leave it out.
  private trace(rotation: T.Matrix4) {
    this.outline.visible = !!this.block
    if (!this.block) return
    const { min, max, open } = this.block
    this.outline.setRotationFromMatrix(rotation)
    this.pivot.updateMatrixWorld()
    const eye = this.outline.worldToLocal(this.camera.position.clone())
    const sees = (f: string) => {
      const out = normal[f]
      return eye.dot(out) > (out.x + out.y + out.z > 0 ? max : min).dot(out)
    }
    const axes = ['x', 'y', 'z'] as const
    const sides = ['LR', 'DU', 'BF']
    let i = 0
    for (const [a, along] of axes.entries()) {
      const b = (a + 1) % 3, c = (a + 2) % 3
      for (const p of [0, 1]) for (const q of [0, 1]) {
        const one = sides[b][p], two = sides[c][q]
        const shown = sees(one) || sees(two)
        const inside = sees(one) && sees(two) && open.has(one) && open.has(two)
        for (const bar of [this.outline.children[i], this.outline.children[i + 12]]) {
          bar.visible = shown && !inside
          bar.position[along] = (min[along] + max[along]) / 2
          bar.position[axes[b]] = (p ? max : min)[axes[b]]
          bar.position[axes[c]] = (q ? max : min)[axes[c]]
          bar.quaternion.setFromUnitVectors(normal.U, normal['RUF'[a]])
        }
        const length = max[along] - min[along]
        for (const bar of [this.outline.children[i], this.outline.children[i + 12]] as T.Mesh[]) {
          if (bar.userData.length === length) continue
          bar.geometry.dispose()
          bar.geometry = new T.CapsuleGeometry(i + 12 === this.outline.children.indexOf(bar) ? 0.017 : 0.031, length, 6, 12)
          bar.userData.length = length
        }
        i++
      }
    }
  }

  // The arrow for turning the whole cube. It stays put while the cube turns.
  private aimWhole({ axis, quarters }: { axis: T.Vector3; quarters: number }) {
    const eye = normal.F.clone().applyQuaternion(this.air.quaternion.clone().invert())
    const flat = quarters === 2 && Math.abs(eye.dot(axis)) > 0.8
    this.whole = this.wholes[flat ? 2 : quarters - 1]
    // Around two sides at once, the cube's corners swing out past the arrow.
    const diagonal = Math.max(...axis.toArray().map(Math.abs)) < 0.9
    for (const part of this.whole.children as T.Mesh<T.BufferGeometry, T.Material>[]) part.material.depthTest = !diagonal
    const near = (flat ? normal.U.clone() : eye)
      .projectOnPlane(axis)
      .normalize()
    this.whole.setRotationFromMatrix(new T.Matrix4().makeBasis(axis.clone().cross(near), axis, near))
  }

  // Wrap the arrow around a turn axis, with its middle nearest the viewer.
  private aim(axis: T.Vector3, sign: number) {
    this.orient(0, 0)
    const near = normal.F.clone()
      .applyQuaternion(this.pivot.quaternion.clone().invert())
      .projectOnPlane(axis)
      .normalize()
    this.guide.setRotationFromMatrix(new T.Matrix4().makeBasis(axis.clone().cross(near), axis, near))
    this.guide.position.set(0, 0, 0)
    this.guide.scale.x = sign
  }

  // The 2x2 borrows eight of the 3x3's pieces. Big cubes get their own mesh,
  // painted by the same material.
  private setSize(n: number) {
    const before = this.size
    if (before.n === n) return before
    this.size = sized(n)
    if (n > 3 || before.n > 3) {
      const old = this.blocks
      this.blocks = body(this.style, n > 3 ? this.size : sized(3), old.material)
      this.pivot.remove(old).add(this.blocks)
      old.geometry.dispose()
      old.dispose()
    }
    this.face()
    this.configureHub(this.style)
    return this.size
  }

  // Tell each piece which way it faces.
  private face() {
    const { pieces, extra, scale } = this.size
    this.blocks.material.uniforms.extra.value = extra
    const homes = this.blocks.geometry.attributes.home
    pieces.forEach(({ home }, i) => homes.setXYZ(i, home.x, home.y, home.z))
    homes.needsUpdate = true
    this.blocks.count = pieces.length
    this.blocks.scale.setScalar(scale)
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas
    if (!w || !h) return
    const ratio = Math.min(window.devicePixelRatio, 2.5)
    for (const rest of this.rests) rest.key = ''
    if (this.canvas.width !== Math.floor(w * ratio) || this.canvas.height !== Math.floor(h * ratio)) {
      this.renderer.setDrawingBufferSize(w, h, ratio)
    }
    this.camera.aspect = w / h
    this.request()
  }

  private orient(pitch: number, yaw: number, grip = this.orientation) {
    this.air.rotation.set(0.44 + this.look[0] + pitch, -0.58 + this.look[1] + yaw, 0)
    this.pivot.quaternion.copy(this.air.quaternion).multiply(grip)
  }

  private request = () => {
    clearTimeout(this.wake)
    // Home and the libraries can leave a repeating lesson preview detached.
    if (this.canvas.isConnected && !this.frame) this.frame = requestAnimationFrame(this.draw)
  }

  // Throttle only animation continuations. A new screen, drag or resize
  // still draws immediately, and a resting cube schedules no frames.
  private animate() {
    const interval = this.size.n > 3 ? liveBudget.drawInterval : 0
    if (interval && !this.frame) this.wake = window.setTimeout(this.request, interval)
    else this.request()
  }

  private draw = (now: number) => {
    this.frame = 0
    if (!this.picker && !this.drag && (this.pitch || this.yaw)) {
      const decay = Math.exp(-(now - this.last) / 135)
      this.pitch *= decay
      this.yaw *= decay
      if (Math.abs(this.pitch) + Math.abs(this.yaw) < 0.001) this.pitch = this.yaw = 0
      else this.request()
    }
    this.last = now
    let grip = this.orientation, turning = false
    if (this.carried) {
      // Show the old grip for a moment, turn the cube over slowly, and leave
      // time to read the new grip before it starts again.
      const { from, turns } = this.carried
      const leg = 2900, moving = 2400
      const over = 900 + turns.length * leg - (leg - moving)
      const at = Math.max(0, now - this.start) % (over + 3000)
      grip = from.clone()
      let next = over + 3000 // when something moves again
      turns.forEach(({ axis, quarters }, i) => {
        const begin = 900 + i * leg
        const fraction = T.MathUtils.smoothstep(at, begin, begin + moving)
        grip.premultiply(new T.Quaternion().setFromAxisAngle(axis, (fraction * quarters * Math.PI) / 2))
        if (fraction === 1 || turning) return
        turning = true
        this.orient(0, 0)
        this.aimWhole({ axis, quarters })
        next = Math.max(at, begin)
      })
      if (next === at) this.animate()
      else if (!this.frame) this.wake = window.setTimeout(this.request, next - at)
    } else if (this.regrip) {
      const fraction = T.MathUtils.smoothstep(now - this.start, 0, 550)
      grip = this.regrip.clone().slerp(this.orientation, fraction)
      if (fraction < 1) this.animate()
      else this.regrip = undefined
    }
    this.orient(this.pitch, this.yaw, grip)
    // Recenter the perspective projection when at rest; leave room for corners
    // to swing out when dragging or showing a move.
    const away = Math.min(1, (Math.abs(this.pitch) + Math.abs(this.yaw)) * 2)
    const offset = this.steady ? 1 : away
    for (const arrow of this.wholes) arrow.visible = turning && away < 0.3 && arrow === this.whole
    this.guide.visible = !!this.turn && !this.turn.duration && away < 0.3
    const matrix = new T.Matrix4()
    const rotation = new T.Matrix4()
    let progress = 0
    if (this.turn) {
      const duration = this.turn.duration ?? (Math.abs(this.turn.angle) > 2 ? 1900 : 1250)
      const delay = this.turn.duration ? 0 : 900
      const elapsed = Math.max(0, now - this.start)
      const t = delay ? elapsed % (duration + 2 * delay) : elapsed
      const part = (from: number, to: number) =>
        T.MathUtils.smoothstep(t, delay + from * duration, delay + to * duration)
      const fraction = this.twice ? (part(0, 0.42) + part(0.58, 1)) / 2 : part(0, 1)
      rotation.makeRotationAxis(this.turn.axis, this.turn.angle * fraction)
      progress = fraction
      if (this.size.n > 3 && this.twice && t >= delay + duration * .42 && t < delay + duration * .58 && !this.frame)
        this.wake = window.setTimeout(this.request, delay + duration * .58 - t)
      else if (t >= delay && t < duration + delay) this.animate()
      else if (delay && !this.frame)
        this.wake = window.setTimeout(this.request, (t < 900 ? 900 : duration + 1800) - t)
    }
    const { n, pieces } = this.size
    pieces.forEach(({ at, center }, i) => {
      matrix.makeTranslation(center)
      if (this.turn && (!this.turn.layers || this.turn.layers.includes(depthOf(at, this.turn.axis, n))))
        matrix.premultiply(rotation)
      this.blocks.setMatrixAt(i, matrix)
    })
    this.blocks.instanceMatrix.needsUpdate = true
    // A place either travels with its layer, or waits while pieces pass
    // through it. A frame left hanging over a turning layer looks broken:
    // show it at rest, before the turn and again once a piece has arrived.
    const within =
      this.turn && this.placeHome && this.turn.layers?.includes(depthOf(this.placeHome, this.turn.axis, 3))
    if (within && this.placeRides) this.place.setRotationFromMatrix(rotation)
    else this.place.rotation.set(0, 0, 0)
    const fade = Math.min(1, Math.min(progress, 1 - progress) / 0.06)
    const tile = this.place.children[0] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>
    tile.material.uniforms.opacity.value = within && !this.placeRides ? 1 - fade : 1
    for (const rest of this.rests) this.drawRest(rest, grip)
    this.trace(rotation) // the view from behind turns it to its own angle
    if (this.behind) this.drawSmall(this.behind, grip, opposite)
    if (this.tilted) this.drawSmall(this.tilted, grip, [-0.88, 0])
    this.trace(rotation)
    this.zoom(this.camera.aspect, this.room * (this.turn ? 5.34 : 4.93 + 0.41 * offset), 0.195 * (1 - offset))
    this.renderer.render(this.scene, this.camera)
  }

  private zoom(aspect: number, width: number, lift: number) {
    const span = width / Math.min(1, aspect)
    this.camera.aspect = aspect
    this.camera.fov = T.MathUtils.radToDeg(2 * Math.atan(span / (2 * this.camera.position.z)))
    this.camera.setViewOffset(aspect, 1, 0, lift / span, aspect, 1)
  }

  // The same cube in the same frame, so the two can't get out of step. Draw it
  // in a corner of our own canvas and copy it over, without a second context.
  private drawSmall(canvas: HTMLCanvasElement, grip: T.Quaternion, [pitch, yaw]: [number, number]) {
    const ratio = this.renderer.getPixelRatio()
    const size = Math.min(Math.round(canvas.clientWidth * ratio), this.canvas.width, this.canvas.height)
    if (!size) return
    if (canvas.width !== size) canvas.width = canvas.height = size
    const { aspect } = this.camera
    const { shine } = this.blocks.material.uniforms
    const before = { shine: shine.value, guide: this.guide.visible, whole: this.whole.visible }
    const rotation = this.pivot.quaternion.clone()
    const viewport = this.renderer.getViewport(new T.Vector4())
    this.pivot.quaternion.setFromEuler(new T.Euler(0.44 + pitch, -0.58 + yaw, 0)).multiply(grip)
    shine.value = glare(pitch)
    this.guide.visible = this.whole.visible = false
    this.zoom(1, 5.34, 0)
    if (this.outline.visible) this.trace(new T.Matrix4().makeRotationFromEuler(this.outline.rotation))
    this.renderer.setViewport(0, 0, size / ratio, size / ratio)
    this.renderer.render(this.scene, this.camera)
    const pen = canvas.getContext('2d')!
    pen.clearRect(0, 0, size, size)
    pen.drawImage(this.canvas, 0, this.canvas.height - size, size, size, 0, 0, size, size)
    this.renderer.setViewport(viewport)
    this.pivot.quaternion.copy(rotation)
    this.guide.visible = before.guide
    this.whole.visible = before.whole
    shine.value = before.shine
    this.camera.aspect = aspect
  }

  private configureHub(style: CubeStyle) {
    this.style = style
    const { n, extra, scale } = this.size
    this.hub.visible = style !== 'simplified' && n === 3
    this.hub.material.color.set(style === 'classic' ? '#18181d' : '#a1977c')
    this.core.visible = n > 3
    this.core.scale.setScalar((n / 2 + 2 * extra - 0.1) * scale)
    this.core.material.color.set({ simplified: '#0b0d18', classic: '#18181d', speed: '#a1977c' }[style])
  }

  setStyle(style: CubeStyle) {
    this.configureHub(style)
    const { geometry, material } = this.blocks
    const next = cubieGeometry(style, this.size.n)
    // Keep the live palette and lesson outlines, even halfway through a turn.
    for (const [name, attribute] of Object.entries(geometry.attributes)) {
      if (attribute instanceof T.InstancedBufferAttribute) next.setAttribute(name, attribute)
    }
    this.blocks.geometry = next
    for (const rest of this.rests) {
      const own = cubieGeometry(style, this.size.n), old = rest.blocks.geometry
      for (const [name, attribute] of Object.entries(old.attributes))
        if (attribute instanceof T.InstancedBufferAttribute) own.setAttribute(name, attribute)
      rest.blocks.geometry = own
      rest.key = ''
      old.dispose()
    }
    this.blocks.boundingSphere = null
    geometry.dispose()
    material.defines = { [style.toUpperCase()]: 1 }
    material.needsUpdate = true
    this.request()
  }

  resetView() {
    this.cancelDrag()
    this.pitch = this.yaw = 0
    this.request()
  }

  private cancelDrag() {
    if (!this.drag) return
    if (this.canvas.hasPointerCapture(this.drag.id)) this.canvas.releasePointerCapture(this.drag.id)
    this.drag = undefined
    this.canvas.style.cursor = 'grab'
  }

  private down = (e: PointerEvent) => {
    if (!this.interactive || this.drag || e.button !== 0) return
    this.canvas.setPointerCapture(e.pointerId)
    this.canvas.style.cursor = 'grabbing'
    this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false }
  }
  private move = (e: PointerEvent) => {
    if (this.drag?.id !== e.pointerId) return
    const dx = e.clientX - this.drag.x
    const dy = e.clientY - this.drag.y
    if (this.picker && !this.drag.moved && Math.hypot(dx, dy) < tapDistance) return
    this.drag.moved = true
    const speed = 5 / Math.min(this.canvas.clientHeight, this.canvas.clientWidth)
    this.pitch = T.MathUtils.clamp(this.pitch + dy * speed, -2.02, 1.14)
    this.yaw += dx * speed
    if (!this.picker) this.yaw = T.MathUtils.clamp(this.yaw, -Math.PI, Math.PI)
    this.drag.x = e.clientX
    this.drag.y = e.clientY
    this.request()
  }
  private up = (e: PointerEvent) => {
    if (this.drag?.id !== e.pointerId) return
    const { moved, x, y } = this.drag
    this.cancelDrag()
    this.last = performance.now()
    this.request()
    if (!this.picker?.onPick || e.type !== 'pointerup' || moved) return
    if (Math.hypot(e.clientX - x, e.clientY - y) >= tapDistance) return

    const rect = this.canvas.getBoundingClientRect()
    const point = new T.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      1 - ((e.clientY - rect.top) / rect.height) * 2,
    )
    const ray = new T.Raycaster()
    ray.setFromCamera(point, this.camera)
    // The shader widens the outer pieces. Do the same for the ray; the next
    // frame, already requested, puts the pieces back.
    const { pieces, extra } = this.size
    if (extra) {
      const matrix = new T.Matrix4()
      pieces.forEach(({ home: { x, y, z } }, i) => {
        this.blocks.getMatrixAt(i, matrix)
        const width = (a: number) => 1 + 2 * extra * Math.abs(a)
        this.blocks.setMatrixAt(i, matrix.scale(new T.Vector3(width(x), width(y), width(z))))
      })
      this.blocks.boundingSphere = null
    }
    // Only the closest cubie counts. An ineligible piece blocks those behind it.
    const hit = ray.intersectObject(this.blocks, false)[0]?.instanceId
    const piece = hit !== undefined && this.picker.ids[hit]
    if (piece) this.picker.onPick(piece)
  }

  dispose() {
    clearTimeout(this.wake)
    cancelAnimationFrame(this.frame)
    this.observer.disconnect()
    this.canvas.removeEventListener('pointerdown', this.down)
    this.canvas.removeEventListener('pointermove', this.move)
    this.canvas.removeEventListener('pointerup', this.up)
    this.canvas.removeEventListener('lostpointercapture', this.up)
    this.canvas.removeEventListener('webglcontextrestored', this.request)
    this.canvas.remove()
    this.blocks.dispose()
    this.hub.dispose()
    this.scene.traverse((obj) => {
      if (obj instanceof T.Mesh) {
        obj.geometry.dispose()
        obj.material.dispose()
      }
    })
    this.progress?.dispose()
    this.renderer.dispose()
  }
}
