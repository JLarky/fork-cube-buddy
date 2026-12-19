import { Edges } from './edges'
import { Flow } from './flow'
import type { Engine, RGB } from '../engine'
import { camera, project, sides, Smooth, visible, type Estimate, type Frame, type Tracker } from './geometry'
import { detect, Grid } from './grid'

export const names = ['Grid', 'Flow', 'Edges'] as const
export type Name = (typeof names)[number]
export type Reading = { name: Name; ms: number; confidence: number; q?: number[]; t?: number[]; colors?: RGB[] }

export class Pipeline {
  private grid = new Grid()
  private trackers: Partial<Record<Name, Tracker>> = { Flow: new Flow(), Edges: new Edges() }
  private smooth = new Map<Name, Smooth>()
  private tiles = new Map<Name, RGB[]>()
  constructor(
    private engine: Engine,
    private selected: readonly Name[] = names,
  ) {
    for (const name of selected) this.smooth.set(name, new Smooth())
  }

  run(image: ImageData, n: number, at: number, palette?: RGB[]) {
    const frame: Frame = { image, n, at, palette, camera: camera(image.width) }
    const start = performance.now()
    let anchor: Estimate | undefined
    try {
      anchor = this.grid.update(frame, detect(this.engine, image, n))
    } catch (error) {
      console.warn('Grid', error)
    }
    const detection = performance.now() - start
    return this.selected.map((name): Reading => {
      const before = performance.now()
      const elapsed = () => detection + performance.now() - before
      try {
        const pose = this.trackers[name] ? this.trackers[name].update(frame, anchor) : anchor
        if (pose) {
          const colors = this.tiles.get(name) ?? Array(6 * n * n).fill(null)
          this.tiles.set(name, colors)
          for (const s of sides) {
            if (!visible(pose, s) || -s.out.clone().applyQuaternion(pose.q).dot(pose.t) < 1 - 0.2 * pose.t.z) continue
            for (let i = 0; i < n * n; i++) {
              const p = s.at((2 * (i % n) + 1) / n - 1, (2 * Math.floor(i / n) + 1) / n - 1)
              const [x, y] = project(pose, p, frame.camera).map(Math.round)
              const j = 4 * (y * image.width + x)
              if (x >= 0 && y >= 0 && x < image.width && y < image.height && image.data[j + 3])
                colors[s.face * n * n + i] = [image.data[j], image.data[j + 1], image.data[j + 2]]
            }
          }
          const { q, t } = this.smooth.get(name)!.update(pose, at)
          return { name, q: q.toArray(), t: t.toArray(), colors, confidence: pose.confidence, ms: elapsed() }
        }
      } catch (error) {
        console.warn(name, error)
      }
      return { name, ms: elapsed(), confidence: 0 }
    })
  }
}
