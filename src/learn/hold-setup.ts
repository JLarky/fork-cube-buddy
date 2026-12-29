import type { Live } from './live'
import { Euler, Quaternion, Vector3 } from 'three'
import type { BoxView } from '../pose/box-reader'
import { camera, normal, project, sides, visible } from '../pose/geometry'
import { faces } from '../engine'
import { turnBig } from '../big-moves'
import type { Big } from '../size'
import { colorName, t } from '../ui'

const limits = {
  score: .35,
  steep: 43, // degrees above the horizontal sides
  topOnFront: .27, // the outline's D is visible below the learner's top (F)
  corner: { 3: 20, 5: 27, 7: 34 }, // minimum yaw from the nearest side, at most 45°
  size: { 3: .23, 5: .28, 7: .34 }, // fraction of the 480px camera square
  center: .19,
  steady: 1000,
  gap: 750,
  slowGap: 2500, // a slow phone reads few pictures
  slowTurn: 4000,
  slowTurns: 3,
  lowerFor: 4200,
}

type Help = 'missing' | 'lower' | 'corner' | 'closer' | 'middle' | 'good'

export function readHold(box: BoxView | undefined, n: 3 | Big) {
  if (!box || box.score < limits.score || !box.sides.length) return
  const f = box.facing
  // Opposite faces cancel the perspective offset in facing(). In this fit U
  // is above F in the picture. Once the learner's top fills F, D shows below it.
  const axis = (face: number) => (f[face] - f[face + 3]) / 2
  const u = axis(0), right = axis(1), fwd = axis(2)
  const [up, front] = u < -limits.topOnFront ? [fwd, -u] : [u, fwd]
  const degrees = 180 / Math.PI
  const steep = Math.atan2(up, Math.hypot(right, front)) * degrees > limits.steep
  const yaw = Math.atan2(Math.min(Math.abs(front), Math.abs(right)), Math.max(Math.abs(front), Math.abs(right))) * degrees
  const points = box.sides.flat(), xs = points.map(p => p[0]), ys = points.map(p => p[1])
  const left = Math.min(...xs), rightEdge = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys)
  const size = Math.max(rightEdge - left, bottom - top) / 480
  const offset = Math.max(Math.abs((left + rightEdge) / 2 - 240), Math.abs((top + bottom) / 2 - 240)) / 480
  const help: Help = steep ? 'lower' : yaw < limits.corner[n] ? 'corner'
    : size < limits.size[n] ? 'closer' : offset > limits.center ? 'middle' : 'good'
  return { help, steep, right: right >= 0 }
}

// Near 45° two sides face the camera alike, and the outline may call either
// one the front. Name the clearly nearer one, and tell when neither is: `corner`
// is the whole-cube turn that gives the other name.
export function nameFront(letters: string, { facing: f }: BoxView): { box: string; corner?: string } {
  const axis = (face: number) => (f[face] - f[face + 3]) / 2
  // The top is U with the front below it, or F with the front on D.
  const tilted = f[0] <= .05, right = axis(1), front = tilted ? -axis(0) : axis(2)
  if (front <= 0) return { box: letters }
  const yaw = Math.atan2(Math.abs(right), front) * 180 / Math.PI
  const turn = (tilted ? 'z' : 'y') + (right > 0 ? '' : "'")
  if (yaw > 48) return { box: turnBig(letters, turn) }
  return { box: letters, ...yaw > 42 && { corner: turn } }
}

export function holdTitle(hold: string) {
  const [top, front] = [...hold].map(colorName)
  return t(`${top} on top, ${front.toLowerCase()} in front`, `${top} oben, ${front} vorne`)
}

// A pose may show the cube well while two grips still fit. Only use the
// measured grip for an undo when both axes are clear from the learner's side.
export function visibleHold(near: Quaternion) {
  const axes = normal.map((v, i) => ({ face: faces[i], axis: v.clone().applyQuaternion(near) }))
  const [top, nextTop] = axes.sort((a, b) => b.axis.y - a.axis.y)
  const [front, nextFront] = axes.filter(axis => Math.abs(axis.axis.dot(top.axis)) < .1)
    .sort((a, b) => b.axis.z - a.axis.z)
  if (top.axis.y >= .78 && top.axis.y - nextTop.axis.y >= .18 && front.axis.z >= .60 && front.axis.z - nextFront.axis.z >= .16)
    return top.face + front.face
}
const lower = () => t('Lower the camera or tilt the screen, so it sees more of the front.', 'Stell die Kamera tiefer oder neige den Bildschirm, damit die Kamera mehr von der Vorderseite sieht.')
const words = (help: Help) => ({
  missing: () => t('Bring the cube into view.', 'Halte den Würfel ins Bild.'),
  lower,
  corner: () => t('Turn a corner toward the camera.', 'Dreh eine Ecke zur Kamera.'),
  closer: () => t('Come closer.', 'Komm näher.'),
  middle: () => t('Move to the middle.', 'Beweg den Würfel zur Bildmitte.'),
  good: () => t('Looks good!', 'Sieht gut aus!'),
})[help]()

export class HoldSetup {
  private since?: number
  private last?: number
  private heldSince?: number
  ready = false

  read(at: number, help: Help, held = false, slow = false) {
    const gap = at - (this.last ?? at) > (slow ? limits.slowGap : limits.gap)
    if (!held || gap) this.heldSince = undefined
    if (!held || help !== 'good' || gap) this.since = undefined
    this.last = at
    if (held) this.heldSince ??= at
    if (held && help === 'good') this.since ??= at
    this.ready = at - (this.since ?? Infinity) >= limits.steady || at - (this.heldSince ?? Infinity) >= 4000
  }
}

// Is the start screen still to come? It asks for the hold once for each cube, with Live on.
export class StartScreen {
  constructor(private passed: boolean | string = false) {}
  pass(cube?: string) { this.passed = cube ?? true }
  copy() { return new StartScreen(this.passed) }
  waits(live?: Live, cube?: string) { return !!live?.canSetUp && this.passed !== true && (!cube || cube !== this.passed) }
}

// Give placement advice once, based on the hold across several slow turns.
export class HoldTrouble {
  private steepSince?: number
  private last?: number
  private slow = 0
  private until = -Infinity
  private said = false

  interrupt() {
    this.last = this.steepSince = undefined
    this.slow = 0
  }

  read(at: number, steep: boolean | undefined) {
    if (steep === undefined) return
    if (!steep || at - (this.last ?? at) > limits.slowTurn) this.interrupt()
    if (steep) this.steepSince ??= at
    this.last = at
  }

  turned(at: number, since: number) {
    if (this.said || this.steepSince === undefined || at - this.steepSince < limits.steady ||
      at - (this.last ?? -Infinity) > limits.gap || at - since < limits.slowTurn) return
    if (++this.slow >= limits.slowTurns) {
      this.said = true
      this.until = performance.now() + limits.lowerFor
    }
  }

  get words() {
    return performance.now() < this.until ? lower() : undefined
  }
}

export class HoldPicture {
  private canvas = document.createElement('canvas')
  private label = document.createElement('p')
  readonly element = document.createElement('div')

  constructor() {
    this.element.className = 'setup-hold'
    this.canvas.width = this.canvas.height = 480
    this.canvas.setAttribute('aria-hidden', 'true')
    this.label.role = 'status'
    this.element.append(this.canvas, this.label)
  }

  show(box: BoxView | undefined, help: Help, right = true, mirrored = false, instruction?: string) {
    this.canvas.classList.toggle('mirrored', mirrored)
    const ctx = this.canvas.getContext('2d')!
    ctx.clearRect(0, 0, 480, 480)
    const polygon = (points: number[][]) => {
      ctx.beginPath()
      points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
    }
    const target = { q: new Quaternion().setFromEuler(new Euler(.53, right ? -.73 : .73, 0, 'YXZ')), t: new Vector3(0, 0, -5.8) }
    ctx.lineWidth = 4
    ctx.strokeStyle = '#b9c4cf66'
    for (const side of sides.filter(s => visible(target, s))) {
      ctx.fillStyle = ['#b9c4cf44', '#b9c4cf26', '#b9c4cf33'][side.face % 3]
      polygon([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => project(target, side.at(x, y), camera(480))))
    }
    if (box) {
      ctx.lineWidth = 2
      ctx.strokeStyle = '#cdd9e899'
      ctx.fillStyle = '#252624dc'
      box.sides.forEach(polygon)
      for (const { x, y, rgb } of box.tiles) {
        ctx.fillStyle = `rgb(${rgb.join(' ')})`
        ctx.beginPath()
        ctx.arc(x, y, 6, 0, Math.PI * 2)
        ctx.fill()
      }
    }
    const text = instruction ?? words(help)
    if (this.label.textContent !== text) this.label.textContent = text
  }
}
