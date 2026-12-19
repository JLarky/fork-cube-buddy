import { faces, type RGB } from '../engine'
import { defaultPalette } from '../palette'
import type { Name } from '../pose/pipeline'
import { display, View, watch } from '../pose/view'

const tracker: Name = 'Edges'

export class Hands {
  private figure = document.createElement('figure')
  private canvas = document.createElement('canvas')
  private view = new View(false)
  private stop?: () => void
  private colors: RGB[] = []

  constructor(
    private video: HTMLVideoElement,
    private palette = defaultPalette,
  ) {
    this.figure.className = 'hands'
    this.canvas.width = this.canvas.height = 360
    const label = document.createElement('figcaption')
    label.textContent = 'In your hands'
    this.figure.append(this.canvas, label)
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
      ([row]) => display(this.canvas, 3, row, this.view, false, this.colors),
      [tracker],
      this.palette,
    )
  }

  show(container: Element, state: string) {
    this.colors = [...state].map((c) => this.palette[faces.indexOf(c)])
    container.append(this.figure)
    if (!this.stop) display(this.canvas, 3, undefined, this.view, false, this.colors)
  }

  lineUp(hold: string) {
    this.view.lineUp(hold)
  }
  reset() {
    this.stop?.()
    this.stop = undefined
    this.canvas.style.opacity = '.35'
  }
  dispose() {
    this.video.removeEventListener('playing', this.start)
    this.reset()
    this.figure.remove()
  }
}
