import type { Quaternion } from 'three'
import { isRear } from '../camera'
import { faces, type RGB } from '../engine'
import { defaultPalette } from '../palette'
import type { Name } from '../pose/pipeline'
import { display, pairMarkup, View, watch } from '../pose/view'
import type { Reading } from '../pose/pipeline'
import { liveBudget } from './live-budget'
import { drawArrow, Guide } from './guide'
import { visibleHold } from './hold-setup'

const tracker: Name = 'Combined'

// The cube in someone's hands, with an arrow if they hold it differently from
// the big one. Says when they hold it right.
export class Hands {
  private shownAt = -Infinity
  private captured?: number
  private samples: number[] = []
  get trackerHz() {
    return this.samples.filter(t => performance.now() - t < 2000).length / 2
  }
  scanning = false
  centersOnly = false
  wide = false
  private figure = document.createElement('figure')
  private pair: HTMLElement
  private setup?: HTMLElement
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
  private accepted?: number // a timer
  private aligned = true // as far as we know

  constructor(
    private video: HTMLVideoElement,
    private palette = defaultPalette,
    private held: () => void,
    private sample: (at: number, stickers: [number, RGB][]) => void = () => {},
    private n = 3,
    [caption, ...sides] = ['In your hands', 'Your side', 'Far side'],
    private pose?: (row: Reading | undefined, at: number) => void,
  ) {
    this.figure.className = 'hands'
    this.figure.innerHTML = `<figcaption>${caption}</figcaption>` + pairMarkup
    this.pair = this.figure.querySelector('.pose-pair')!
    this.pair.querySelectorAll('span').forEach((span, i) => (span.firstChild!.textContent = sides[i]))
    const near = this.pair.querySelector('canvas')!
    near.width = near.height = 640
    video.addEventListener('playing', this.start)
  }

  private start = () => {
    if (this.stop) return
    const track = (this.video.srcObject as MediaStream | null)?.getVideoTracks()[0]
    this.view = new View(isRear(track))
    this.stop = watch(
      this.video,
      this.n,
      ([row], at) => {
        if (this.n > 3 && at !== undefined) {
          if (at < this.shownAt) return
          this.captured = at
          this.samples = this.samples.filter(t => performance.now() - t < 2000)
          this.samples.push(performance.now())
        }
        if (!row?.q || row.dim) {
          if (this.n === 3 || !this.learned || performance.now() - this.seen > (liveBudget.slow ? 600 : 300)) this.unsure()
        }
        display(this.pair, this.n, row, this.view, this.colors, this.around)
        if (at !== undefined) this.pose?.(row, at)
        if (row?.stickers && at !== undefined) this.sample(at, row.stickers)
      },
      [tracker],
      this.palette,
      () => this.centersOnly ? undefined : { state: this.state, wide: this.wide },
      // Another reader follows the turns of a big cube, and needs its time.
      () => this.n > 3 && !this.asked,
      this.n > 3 ? () => liveBudget.trackerInterval(this.asked) : undefined,
    )
  }

  // Does the hold fit the big cube? Undefined if we can't tell.
  get right() {
    return this.guide && this.aligned && performance.now() - this.seen < 400 ? this.guide.right : undefined
  }

  get otherHold() {
    return this.right === false && this.near && this.steady && this.seen - this.steady.at >= 500
      ? visibleHold(this.near) : undefined
  }

  private unsure() {
    this.seen = -Infinity
    this.since = this.steady = undefined
    this.shown = false
    if (!this.accepted && !this.setup) this.figure.classList.remove('right')
  }

  private around = (near: Quaternion) => {
    const { guide } = this
    if (!guide || this.scanning) return
    const now = this.captured ?? performance.now()
    const arrow = guide.update(near)
    if (this.n > 3 && this.learned && now - this.seen > (liveBudget.slow ? 1200 : 300)) this.since = undefined
    this.seen = now
    this.near = near.clone()
    if (!this.aligned) return
    if (!this.setup) this.figure.classList.toggle('right', guide.right || !!this.accepted)
    if (!arrow) {
      this.steady = undefined
      this.shown = false
      this.since ??= now
      if (this.asked && now - this.since > (this.n > 3 && this.learned ? 500 : 1000)) {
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
  show(container: Element, state: string, hold?: string, asked = false, half?: Quaternion, setup?: HTMLElement) {
    this.state = state
    this.colors = [...state].map((c) => defaultPalette[faces.indexOf(c)])
    if (hold !== this.hold || asked !== this.asked || !this.guide) {
      if (this.n > 3) this.shownAt = performance.now()
      this.hold = hold ?? ''
      this.asked = asked
      this.guide = hold ? new Guide(hold, half) : undefined
      this.unsure()
    }
    if (asked) this.since = undefined // each such screen takes its own look
    if (setup !== this.setup) {
      this.setup?.remove()
      this.setup = setup
      if (setup) this.figure.append(setup)
      else this.figure.classList.toggle('right', !!this.right || !!this.accepted)
      this.pair.hidden = !!setup
    }
    container.classList.toggle('holding', asked || !!setup)
    container.classList.toggle('getting-set-up', !!setup)
    container.append(this.figure)
    if (!this.stop) {
      display(this.pair, this.n, undefined, this.view, this.colors, this.around)
      if (!this.video.paused && this.video.readyState >= this.video.HAVE_CURRENT_DATA) this.start()
    }
  }

  setupRight(good: boolean) {
    this.figure.classList.toggle('right', good)
  }

  // Another reader has seen that the hold is right: show it for a moment. It
  // may have looked at the front from the camera's side. We know where their
  // eyes are only if we saw the cube then, too. Until then say nothing.
  accept(hold: string) {
    this.aligned = performance.now() - this.seen < 400
    if (this.aligned) this.lineUp(hold)
    clearTimeout(this.accepted)
    this.figure.classList.add('right')
    this.accepted = window.setTimeout(() => {
      this.accepted = undefined
      if (!this.right) this.figure.classList.remove('right')
    }, 1200)
  }

  lineUp(hold: string) {
    const { right } = this
    // A button says less than a hold we have seen to be right. After a turn
    // it says nothing about the hold at all.
    if (this.learned && !right && (right === undefined || !this.asked)) return
    // Straight on is as good as corner-on: only settle how high we look from.
    const fits = right && this.hold === hold
    this.learned ||= !!fits || this.n > 3 && !!this.near
    this.view.lineUp(hold, fits ? this.guide!.lined(this.near!) : undefined)
  }
  reset() {
    this.stop?.()
    this.stop = undefined
    this.learned = false
    this.samples = []
    this.captured = undefined
    this.aligned = true
    this.unsure()
    display(this.pair, this.n, undefined, this.view, this.colors, this.around)
  }
  dispose() {
    clearTimeout(this.accepted)
    this.video.removeEventListener('playing', this.start)
    this.reset()
    this.figure.remove()
  }
}
