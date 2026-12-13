import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { COLORS } from './palette'

type Options = {
  move?: string
  piece?: string
  view?: string
  orientation?: string
  interactive?: boolean
  selectable?: string[]
  onPick?: (piece: string) => void
}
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

function facelets(p: T.Vector3) {
  return [...faces].flatMap((f, i) => {
    const { out, up, right } = basis(f)
    if (p.dot(out) !== 1) return []
    const axis = out.x ? 0 : out.y ? 1 : 2
    return [{ axis, index: 9 * i + 4 - 3 * p.dot(up) + p.dot(right) }]
  })
}

const pieces = [] as { home: T.Vector3; stickers: ReturnType<typeof facelets> }[]
for (let i = 0; i < 27; i++) {
  const home = new T.Vector3((i % 3) - 1, (Math.floor(i / 3) % 3) - 1, Math.floor(i / 9) - 1)
  if (home.lengthSq()) pieces.push({ home, stickers: facelets(home) })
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

// One draw call. Each piece carries a paint colour per axis; split the colour
// exactly at the middle of the bevel, as on a moulded stickerless cube.
function body() {
  const geometry = new RoundedBoxGeometry(0.989, 0.989, 0.989, 5, 0.108)
  const side = new T.BufferAttribute(new Float32Array(geometry.attributes.position.count * 3), 3)
  for (const { start, count, materialIndex } of geometry.groups) {
    const n = normal['RLUDFB'[materialIndex!]]
    for (let i = start; i < start + count; i++) side.setXYZ(i, n.x, n.y, n.z)
  }
  geometry.setAttribute('side', side)
  geometry.setAttribute(
    'home',
    new T.InstancedBufferAttribute(new Float32Array(pieces.flatMap((p) => p.home.toArray())), 3),
  )
  geometry.setAttribute('border', new T.InstancedBufferAttribute(new Float32Array(pieces.length), 1))
  for (const name of ['paintX', 'paintY', 'paintZ']) {
    geometry.setAttribute(name, new T.InstancedBufferAttribute(new Float32Array(pieces.length * 3), 3))
  }

  // Analytic softboxes in camera space. Occlusion increases as normals turn
  // into a seam, but the exposed outside corners still catch the lights.
  const material = new T.ShaderMaterial({
    vertexShader: `
      attribute vec3 side, home, paintX, paintY, paintZ;
      attribute float border;
      varying vec3 paint, N, eye, sticker;
      varying float ao;
      void main() {
        paint = abs(side.x) * paintX + abs(side.y) * paintY + abs(side.z) * paintZ;
        float exposure = dot(home, normal);
        sticker = vec3(uv - .5, border);
        if (dot(home, side) < .5) {
          sticker.z = 0.;
          paint = vec3(.018, .024, .053) + .36 * (paintX + paintY + paintZ) * smoothstep(.27, .7, exposure);
        }
        ao = smoothstep(.48, 1., exposure);
        N = normalMatrix * mat3(instanceMatrix) * (normal + .145 * position);
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.);
        eye = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying vec3 paint, N, eye, sticker;
      varying float ao;
      void main() {
        vec3 n = normalize(N), v = normalize(eye);
        vec3 r = reflect(-v, n);
        float key = dot(n, normalize(vec3(-.53, .78, .45)));
        vec3 light = vec3(.70, .72, .79) + .28 * key + .046 * (eye.x - eye.y) + .13 * max(0., n.z - .4);
        float panel = pow(max(0., dot(r, normalize(vec3(-.75, .7, .28)))), 14.);
        float rim = pow(max(0., dot(r, normalize(vec3(.8, .59, -.3)))), 22.);
        float fresnel = pow(1. - clamp(dot(n, v), 0., 1.), 4.);
        // Diffuse bounce keeps the shadow side readable. White caps reflect
        // more of the environment, but the seams still get full occlusion.
        float white = smoothstep(.70, .93, min(paint.r, min(paint.g, paint.b)));
        vec3 color = paint * mix(light, vec3(1.), .20 + .56 * white);
        color -= (.68 - .5 * white) * max(color - vec3(.77, .8, .86), 0.);
        color += .43 * panel + .34 * rim + (.065 - .21 * paint) * fresnel;
        color *= mix(.21, 1., ao);
        // Each sticker has its own UV square. Trace a rounded rectangle in
        // that space so the ink stays on the plastic throughout a turn.
        float width = sticker.z;
        if (width > 0.) {
          float d = length(max(abs(sticker.xy) - .27, 0.)) - .11;
          float aa = clamp(.5 * fwidth(d), .001, .05);
          vec3 ink = mix(vec3(1.), vec3(.009, .015, .045), smoothstep(-aa, aa, d));
          color = mix(ink, color, smoothstep(width - aa, width + aa, abs(d)));
        }
        gl_FragColor = vec4(color, 1.);
        #include <colorspace_fragment>
      }`,
  })
  return new T.InstancedMesh(geometry, material, pieces.length)
}

// A ribbon around the moving layer with a contrasting keyline. Local +Y
// follows the turn axis, +Z is the point on the arc nearest the viewer.
function arrow() {
  const group = new T.Group()
  for (const outline of [true, false]) {
    const geometry = new T.BufferGeometry()
    const vertices: number[] = [],
      indices: number[] = []
    function strip(t: number, width: number) {
      const x = Math.sin(t) * 2.19,
        z = Math.cos(t) * 2.19
      const i = vertices.length / 3
      vertices.push(x, 1 - width, z, x, 1 + width, z)
      if (i) indices.push(i - 2, i, i + 1, i - 2, i + 1, i - 1)
    }
    const pad = outline ? 0.04 : 0
    for (let i = 0; i <= 24; i++) strip(-0.5 - pad / 2 + (i * 0.79) / 24, 0.074 + pad)
    strip(0.29 - pad / 2, 0.22 + 1.5 * pad)
    strip(0.51 + pad, 0)
    geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
    geometry.setIndex(indices)
    const mesh = new T.Mesh(
      geometry,
      new T.MeshBasicMaterial({
        color: outline ? '#ffffff' : '#17213c',
        side: T.DoubleSide,
        depthWrite: false,
      }),
    )
    mesh.renderOrder = outline ? 1 : 2
    group.add(mesh)
  }
  return group
}

export class Cube {
  private renderer = new T.WebGLRenderer({ antialias: true, alpha: true })
  private canvas = this.renderer.domElement
  private camera = new T.PerspectiveCamera(20, 1, 1, 30)
  private scene = new T.Scene()
  private pivot = new T.Group()
  private blocks = body()
  private guide = arrow()
  private observer: ResizeObserver
  private orientation = new T.Quaternion()
  private start = 0
  private frame = 0
  private wake = 0
  private last = 0
  private turn?: { axis: T.Vector3; angle: number }
  private interactive = false
  private picker?: { state: string; ids: (string | undefined)[]; onPick: Options['onPick'] }
  private drag?: { id: number; x: number; y: number; moved: boolean }
  private pitch = 0
  private yaw = 0

  constructor(container: HTMLElement) {
    const el = this.canvas
    el.style.cssText = 'display:block;width:100%;height:100%'
    container.append(el)
    this.camera.position.z = 13
    this.pivot.add(this.blocks, this.guide)
    this.scene.add(this.pivot)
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
    { move, piece, view = 'F', orientation = 'UF', interactive = false, selectable, onPick }: Options = {},
  ) {
    this.cancelDrag()
    if (!selectable || this.picker?.state !== state) this.pitch = this.yaw = 0
    this.interactive = interactive || !!selectable
    this.canvas.style.cursor = this.interactive ? 'grab' : ''
    this.canvas.style.touchAction = this.interactive ? 'none' : ''

    // Hold the cube first, then look at it from the requested view. Turns
    // and their arrows stay in the original, canonical cube coordinates.
    const { right, up, out } = basis(Object.hasOwn(normal, view) ? view : 'F')
    const rotation = new T.Matrix4().makeBasis(right, up, out).transpose()
    const top = normal[orientation[0]]
    const front = normal[orientation[1]]
    if (top && front && top.dot(front) === 0) {
      rotation.multiply(new T.Matrix4().makeBasis(top.clone().cross(front), top, front).transpose())
    }
    this.orientation.setFromRotationMatrix(rotation)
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
      this.picker = { state, ids: ids.map((id) => choices.get(id)), onPick }
    }
    const requested = piece && key(piece)
    const target = requested && ids.includes(requested) ? requested : undefined
    const borders = this.blocks.geometry.attributes.border
    const muted = new T.Color(COLORS['?'])
    pieces.forEach(({ stickers }, i) => {
      // Thinner outlines mark the centers where the piece belongs.
      const matchingCenter = stickers.length === 1 && target?.includes(ids[i])
      const width = ids[i] === target ? 0.045 : matchingCenter ? 0.018 : this.picker?.ids[i] ? 0.024 : 0
      borders.setX(i, width)
      for (const { axis, index } of stickers) {
        const color = new T.Color(COLORS[state[index]] ?? COLORS['?'])
        if (this.picker && !width) color.lerp(muted, 0.68)
        paints[axis].setXYZ(i, color.r, color.g, color.b)
      }
    })
    borders.needsUpdate = true
    for (const a of paints) a.needsUpdate = true
    this.turn = undefined
    if (move && /^[URFDLB](['2])?$/.test(move)) {
      const axis = normal[move[0]]
      const sign = move.endsWith("'") ? 1 : -1
      this.turn = { axis, angle: sign * (move.endsWith('2') ? Math.PI : Math.PI / 2) }
      this.orient(0, 0)
      const near = normal.F.clone()
        .applyQuaternion(this.pivot.quaternion.clone().invert())
        .projectOnPlane(axis)
        .normalize()
      this.guide.setRotationFromMatrix(new T.Matrix4().makeBasis(axis.clone().cross(near), axis, near))
      this.guide.scale.x = sign
    }
    this.start = performance.now()
    this.resize()
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas
    if (!w || !h) return
    const ratio = Math.min(window.devicePixelRatio, 2.5)
    if (this.canvas.width !== Math.floor(w * ratio) || this.canvas.height !== Math.floor(h * ratio)) {
      this.renderer.setDrawingBufferSize(w, h, ratio)
    }
    this.camera.aspect = w / h
    this.request()
  }

  private orient(pitch: number, yaw: number) {
    this.pivot.rotation.set(0.44 + pitch, -0.58 + yaw, 0)
    this.pivot.quaternion.multiply(this.orientation)
  }

  private request = () => {
    clearTimeout(this.wake)
    if (!this.frame) this.frame = requestAnimationFrame(this.draw)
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
    this.orient(this.pitch, this.yaw)
    // Recenter the perspective projection when at rest; leave room for corners
    // to swing out when dragging or showing a move.
    const offset = Math.min(1, (Math.abs(this.pitch) + Math.abs(this.yaw)) * 2)
    this.guide.visible = !!this.turn && offset < 0.3
    const aspect = this.camera.aspect
    const span = (this.turn ? 5.34 : 4.93 + 0.41 * offset) / Math.min(1, aspect)
    this.camera.fov = T.MathUtils.radToDeg(2 * Math.atan(span / (2 * this.camera.position.z)))
    this.camera.setViewOffset(aspect, 1, 0, (0.195 * (1 - offset)) / span, aspect, 1)
    const matrix = new T.Matrix4()
    const rotation = new T.Matrix4()
    if (this.turn) {
      const duration = Math.abs(this.turn.angle) > 2 ? 1900 : 1250
      const t = Math.max(0, now - this.start) % (duration + 1800)
      const fraction = T.MathUtils.smoothstep(t, 900, duration + 900)
      rotation.makeRotationAxis(this.turn.axis, this.turn.angle * fraction)
      if (t >= 900 && t < duration + 900) this.request()
      else if (!this.frame) this.wake = window.setTimeout(this.request, (t < 900 ? 900 : duration + 1800) - t)
    }
    pieces.forEach(({ home }, i) => {
      matrix.makeTranslation(home)
      if (this.turn && home.dot(this.turn.axis) === 1) matrix.premultiply(rotation)
      this.blocks.setMatrixAt(i, matrix)
    })
    this.blocks.instanceMatrix.needsUpdate = true
    this.renderer.render(this.scene, this.camera)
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
    this.scene.traverse((obj) => {
      if (obj instanceof T.Mesh) {
        obj.geometry.dispose()
        obj.material.dispose()
      }
    })
    this.renderer.dispose()
  }
}
