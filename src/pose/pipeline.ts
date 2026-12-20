import { stickers } from './stickers'
import { Combined } from './combined'
import { Locate } from './locate'
import { evidence, supported, pigment } from './evidence'
import { Edges } from './edges'
import { Flow } from './flow'
import type { Engine, RGB } from '../engine'
import { camera, project, rows, Smooth, visible, type Estimate, type Frame, type Tracker } from './geometry'
import { Grid } from './grid'
import { balance } from './light'
import { Orientation } from './orientation'
import { Outer } from './outer'

export const names = ['Grid', 'Flow', 'Edges', 'Combined'] as const
export type Name = (typeof names)[number]
export type Reading = {
  name: Name
  ms: number
  confidence: number
  dim?: boolean // tracking, but not sure which side is which
  outer?: number // width of the outer rows, in inner ones
  q?: number[]
  t?: number[]
  colors?: RGB[]
  stickers?: ReturnType<typeof stickers>
}

export class Pipeline {
  private locate = new Locate()
  private flowStart = new Locate()
  private lesson: boolean
  private previous = camera(480)
  private grid: Grid
  private orientation: Orientation
  private choice?: number
  private lastOriented?: number
  private combined = new Combined()
  private trackingEdges = false
  private lastAt = -Infinity
  private outer?: Outer
  private trackers: Partial<Record<Name, Tracker>> = { Flow: new Flow(), Edges: new Edges() }
  private smooth = new Map<Name, Smooth>()
  private labels = new Map<Name, number[]>()
  private tiles = new Map<Name, RGB[]>()
  constructor(
    private engine: Engine,
    private selected: readonly Name[] = names,
  ) {
    this.orientation = new Orientation(engine)
    this.lesson = selected.length === 1 && selected[0] === 'Edges'
    this.grid = new Grid(engine, this.lesson)
    for (const name of selected) this.smooth.set(name, new Smooth())
  }

  run(
    image: ImageData,
    n: number,
    at: number,
    palette?: RGB[],
    model = camera(image.width),
    full?: ImageData,
    state?: string,
    wide = false,
  ) {
    this.outer ??= new Outer(n)
    const input: Frame = { image, n, at, outer: this.outer?.width, palette, camera: model }
    if (model.focal !== this.previous.focal || model.cx !== this.previous.cx || model.cy !== this.previous.cy) {
      this.trackers.Flow = new Flow()
      this.labels.delete('Flow')
    }
    this.previous = model
    const start = performance.now()
    let grid: Estimate | undefined, lessonSeed: Estimate | undefined
    try {
      if (this.lesson) {
        // Keep Learn's fast path, including recovery after a camera stall.
        if (!this.trackingEdges || at - this.lastAt > 500)
          lessonSeed = this.locate.update(input, this.grid.update(input))
      } else if (this.selected.some((name) => name !== 'Combined')) {
        const detected = this.grid.update(input)
        if (detected && supported(evidence(input, detected), this.labels.get('Grid'))) grid = detected
      }
    } catch (error) {
      console.warn('Grid', error)
    }
    const detection = performance.now() - start
    this.lastAt = at
    return this.selected.map((name): Reading => {
      let frame = name === 'Combined' && full ? { ...input, image: full, camera: camera(full.width) } : input
      const source = frame.image
      const before = performance.now()
      const running = this.labels.has(name)
      const elapsed = () =>
        ((name === 'Combined' && full) || (name === 'Edges' && running && !this.lesson) ? 0 : detection) +
        performance.now() -
        before
      try {
        const locator = name === 'Flow' ? this.flowStart : this.locate
        // Only a fresh tracker may take a model-based initialization.
        // During tracking, Flow sees sticker PnP and Edges sees no anchor.
        let dim = false
        let pose: Estimate | undefined
        if (name === 'Combined') {
          // Use current detections without Grid's historical orientation veto.
          frame = balance(frame)
          const grid = new Grid(this.engine)
          const seed = grid.update(frame, frame === input ? this.grid.detections : undefined)
          if (this.outer!.detected(grid.detections)) frame.outer = this.outer!.width
          pose = this.combined.update(frame, seed)
          this.outer!.tracked(frame, pose, (frame, pose) => {
            const { border, score } = this.combined.sample(frame, pose)
            return border + score
          })
          if (pose) {
            const result = this.orientation.update(frame, pose, state)
            pose = { ...pose, q: result.q }
            dim = result.dim
            if (result.choice !== this.choice) this.tiles.delete(name)
            this.choice = result.choice
            if (result.astray) this.combined = new Combined()
          }
          // A wide turn changes the grip and can leave the tracker following one layer.
          // Even a missing pose (no orientation score) must eventually reseed.
          if (!wide) this.lastOriented = undefined
          else if ((pose && !dim) || this.lastOriented === undefined) this.lastOriented = at
          else if (at - this.lastOriented > 900) {
            this.combined = new Combined()
            this.lastOriented = at
          }
        } else if (name === 'Grid') pose = grid
        else {
          let seed = this.lesson ? lessonSeed : name === 'Flow' ? grid : undefined
          if (!this.lesson && !running && !seed) seed = locator.update(frame, grid)
          pose = this.trackers[name]!.update(frame, seed)
        }
        if (name !== 'Combined') {
          let check = pose && evidence(frame, pose)
          if (check && name !== 'Grid' && pose !== lessonSeed && !supported(check, this.labels.get(name))) {
            pose = lessonSeed
            check = pose && evidence(frame, pose)
            this.trackers[name] = name === 'Flow' ? new Flow() : new Edges()
          }
          if (pose && check) {
            this.labels.set(name, check.tiles)
            if (name !== 'Grid') locator.remember(pose, check.tiles)
          } else {
            this.labels.delete(name)
            if (!this.lesson && running && name !== 'Grid')
              this.trackers[name] = name === 'Flow' ? new Flow() : new Edges()
          }
          this.trackingEdges = this.lesson && !!pose
        }
        if (pose) {
          const image = frame.image
          const colors = this.tiles.get(name) ?? Array(6 * n * n).fill(null)
          this.tiles.set(name, colors)
          for (const s of rows(frame)) {
            if (!visible(pose, s) || -s.out.clone().applyQuaternion(pose.q).dot(pose.t) < 1 - 0.2 * pose.t.z) continue
            for (let i = 0; i < n * n; i++) {
              const p = s.at((2 * (i % n) + 1) / n - 1, (2 * Math.floor(i / n) + 1) / n - 1)
              const [x, y] = project(pose, p, frame.camera).map(Math.round)
              const j = 4 * (y * image.width + x)
              if (
                x >= 0 &&
                y >= 0 &&
                x < image.width &&
                y < image.height &&
                image.data[j + 3] &&
                (name === 'Combined'
                  ? this.combined.paint.get(x, y) < 6
                  : pigment([image.data[j], image.data[j + 1], image.data[j + 2]], palette) >= 0)
              )
                colors[s.face * n * n + i] = [image.data[j], image.data[j + 1], image.data[j + 2]]
            }
          }
          const fresh = name === 'Combined' && !dim && n === 3
            ? stickers(source, frame.camera, pose) : undefined
          const { q, t } = this.smooth.get(name)!.update(pose, at)
          return {
            name,
            dim,
            q: q.toArray(),
            t: t.toArray(),
            colors,
            stickers: fresh,
            outer: frame.outer,
            confidence: pose.confidence,
            ms: elapsed(),
          }
        }
      } catch (error) {
        console.warn(name, error)
      }
      return { name, ms: elapsed(), confidence: 0 }
    })
  }
}
