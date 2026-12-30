import type { Detection, RGB } from '../engine'
import type { Look } from '../locate'
import { defaultPalette } from '../palette'
import { Boxes, brightness, facing, Lens, tiles } from './box'
import { neighbors } from './neighbors'
import { project, rows, sides, type Pixel } from './geometry'

// What Live sees of a big cube: the edges of its visible sides and each tile
// that lies free, in pixels of the whole 480 picture.
export type BoxView = {
  score: number
  facing: number[]
  sides: Pixel[][]
  tiles: { i: number; x: number; y: number; rgb: RGB; stable: number }[]
  ms: number
}

export class BoxReader {
  private boxes = new Boxes()
  readonly lens: Lens

  constructor(readonly n: number) {
    this.lens = new Lens(n)
  }

  // `full` are the sides the scanner found in this picture. `look` is the part
  // of the camera picture that `image` shows.
  read(image: ImageData, full: Detection[], { area }: Look, at: number, time = 30, palette = defaultPalette): BoxView | undefined {
    const start = performance.now(), w = image.width, { x, y, side } = area ?? { x: .5, y: .5, side: 1 }
    const left = (x - side / 2) * w, top = (y - side / 2) * w
    const frame = (focal: number, outer: number) =>
      ({ n: this.n, outer, camera: { cx: (w / 2 - left) / side, cy: (w / 2 - top) / side, focal: focal * w / side } })
    const now = frame(this.lens.focal, this.lens.outer), light = brightness(image)
    const near = area ? full.map(d => ({ ...d, points: d.points.map(([u, v]) => [(u - left) / side, (v - top) / side] as Pixel) })) : full
    const box = this.boxes.update(image, now, near, at, light, start + time, neighbors(image, light, now, palette))
    if (!box) return
    const whole = ([u, v]: Pixel): Pixel => [left + u * side, top + v * side]
    const angles = sides.map(s => facing(box, s.face))
    const view = {
      score: box.score,
      facing: angles,
      sides: rows(now).filter(s => angles[s.face] > .05).map(s =>
        [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => whole(project(box, sides[s.face].at(u, v), now.camera)))),
      tiles: tiles(image, now, box).map(({ i, rgb, stable, x, y }) => {
        const [u, v] = whole([x, y])
        return { i, rgb, stable, x: u, y: v }
      }),
      ms: 0,
    }
    if (performance.now() < start + time) this.lens.learn(image, light, frame, box)
    view.ms = performance.now() - start
    return view
  }
}
