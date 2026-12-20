import type { Quaternion } from 'three'
import { faces, type RGB } from '../engine'
import { defaultPalette } from '../palette'
import type { Name } from '../pose/pipeline'
import { display, pairMarkup, View, watch } from '../pose/view'
import { drawArrow, Guide } from './guide'

const tracker: Name = 'Combined'

// The cube in someone's hands, with an arrow if they hold it differently from
// the big one. Says when they hold it right.
export class Hands {
  scanning = false
  centersOnly = false
  wide = false
  private figure = document.createElement('figure')
  private pair: HTMLElement
  private view = new View(false)
  private stop?: () => void
  private state?: string
  private colors: RGB[] = []
  private guide?: Guide
  private hold = ''
  private asked = false // this screen is about the hold
  private seen = -Infinity
  private near?: Quaternion
  private steady?: { near: Quaternion; at: number }
  private shown = false
  private since?: number
  private learned = false // where their eyes are

  constructor(
    private video: HTMLVideoElement,
    private palette = defaultPalette,
    private held: () => void,
    private sample: (at: number, stickers: [number, RGB][]) => void,
  ) {
    this.figure.className = 'hands'
    this.figure.innerHTML = '<figcaption>In your hands</figcaption>' + pairMarkup
    this.pair = this.figure.querySelector('.pose-pair')!
    const near = this.pair.querySelector('canvas')!
    near.width = near.height = 640
    video.addEventListener('playing', this.start)
  }

  private start = () => {
    if (this.stop) return
    const track = (this.video.srcObject as MediaStream | null)?.getVideoTracks()[0]
    const mode = track?.getSettings().facingMode
    const rear = mode
      ? mode === 'environment'
      : /rear|back|environment/i.test(track?.label ?? '') ||
        (/Android|iPhone|iPad/.test(navigator.userAgent) && localStorage.facing === 'environment')
    this.view = new View(rear)
    this.stop = watch(
      this.video,
      3,
      ([row], at) => {
        if (!row?.q || row.dim) this.unsure()
        display(this.pair, 3, row, this.view, this.colors, this.around)
        if (row?.stickers && at !== undefined) this.sample(at, row.stickers)
      },
      [tracker],
      this.palette,
      () => this.centersOnly ? undefined : { state: this.state, wide: this.wide },
    )
  }

  // Does the hold fit the big cube? Undefined if we can't tell.
  get right() {
    return this.guide && performance.now() - this.seen < 400 ? this.guide.right : undefined
  }

  private unsure() {
    this.seen = -Infinity
    this.since = this.steady = undefined
    this.shown = false
    this.figure.classList.remove('right')
  }

  private around = (near: Quaternion) => {
    const { guide } = this
    if (!guide || this.scanning) return
    const now = performance.now()
    const arrow = guide.update(near)
    this.seen = now
    this.near = near.clone()
    this.figure.classList.toggle('right', guide.right)
    if (!arrow) {
      this.steady = undefined
      this.shown = false
      this.since ??= now
      if (this.asked && now - this.since > 1000) {
        this.since = Infinity
        // This comes from inside a frame: let it finish before a new screen.
        queueMicrotask(this.held)
      }
      return
    }
    this.since = undefined
    // Turning a layer moves the cube, too. Elsewhere wait for a lasting hold.
    if (!this.steady || this.steady.near.angleTo(near) > 0.35) this.steady = { near: near.clone(), at: now }
    this.shown ||= this.asked || now - this.steady.at > 500
    if (!this.shown) return
    return (ctx: CanvasRenderingContext2D, distance: number, front: boolean) => drawArrow(ctx, arrow, distance, front)
  }

  // `hold` is how the big cube is held, `half` how it gets there.
  show(container: Element, state: string, hold?: string, asked = false, half?: Quaternion) {
    this.state = state
    this.colors = [...state].map((c) => defaultPalette[faces.indexOf(c)])
    if (hold !== this.hold || asked !== this.asked || !this.guide) {
      this.hold = hold ?? ''
      this.asked = asked
      this.guide = hold ? new Guide(hold, half) : undefined
      this.unsure()
    }
    if (asked) this.since = undefined // each such screen takes its own look
    container.classList.toggle('holding', asked)
    container.append(this.figure)
    if (!this.stop) display(this.pair, 3, undefined, this.view, this.colors, this.around)
  }

  lineUp(hold: string) {
    const { right } = this
    // A button says less than a hold we have seen to be right. After a turn
    // it says nothing about the hold at all.
    if (this.learned && !right && (right === undefined || !this.asked)) return
    // Straight on is as good as corner-on: only settle how high we look from.
    const fits = right && this.hold === hold
    this.learned ||= !!fits
    this.view.lineUp(hold, fits ? this.guide!.lined(this.near!) : undefined)
  }
  reset() {
    this.stop?.()
    this.stop = undefined
    this.learned = false
    this.unsure()
    display(this.pair, 3, undefined, this.view, this.colors, this.around)
  }
  dispose() {
    this.video.removeEventListener('playing', this.start)
    this.reset()
    this.figure.remove()
  }
}
