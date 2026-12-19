import { faces, type RGB } from '../engine'
import { defaultPalette } from '../palette'
import type { Name } from '../pose/pipeline'
import { display, pairMarkup, View, watch } from '../pose/view'

const tracker: Name = 'Combined'

export class Hands {
  private figure = document.createElement('figure')
  private pair: HTMLElement
  private view = new View(false)
  private stop?: () => void
  private state?: string
  private colors: RGB[] = []

  constructor(
    private video: HTMLVideoElement,
    private palette = defaultPalette,
  ) {
    this.figure.className = 'hands'
    this.figure.innerHTML = '<figcaption>In your hands</figcaption>' + pairMarkup
    this.pair = this.figure.querySelector('.pose-pair')!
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
      ([row]) => display(this.pair, 3, row, this.view, this.colors),
      [tracker],
      this.palette,
      () => this.state,
    )
  }

  show(container: Element, state: string) {
    this.state = state
    this.colors = [...state].map((c) => this.palette[faces.indexOf(c)])
    container.append(this.figure)
    if (!this.stop) display(this.pair, 3, undefined, this.view, this.colors)
  }

  lineUp(hold: string) {
    this.view.lineUp(hold)
  }
  reset() {
    this.stop?.()
    this.stop = undefined
    display(this.pair, 3, undefined, this.view, this.colors)
  }
  dispose() {
    this.video.removeEventListener('playing', this.start)
    this.reset()
    this.figure.remove()
  }
}
