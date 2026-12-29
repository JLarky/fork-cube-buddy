import { faces, type Detection, type RGB } from './engine'
import { clearColor, defaultPalette, difference } from './palette'
import { t } from './ui'

export const filledHint = () =>
  t(
    'Five sides were solved, so I filled in the last one.',
    'Fünf Seiten waren gelöst. Deshalb habe ich die letzte ergänzt.',
  )

function solid(colors: RGB[]) {
  const center = colors[colors.length >> 1]
  const label = clearColor(center)
  if (label && colors.every((c) => clearColor(c) === label && difference(c, center) <= (label === 'U' ? 4 : 9)))
    return label
}

// The tracker deliberately smooths outliers. Check the original readings
// before white balance, merging or medians can erase a single wrong tile.
export class SolidSides {
  private counts = new Map<string, number>()
  private seen = new WeakSet<Detection>()
  private blocked = false

  observe(views: Detection[]) {
    if (this.blocked) return
    const frame = new Set<string>()
    for (const view of views) {
      if (this.seen.has(view)) continue // Capture reuses the last frame.
      this.seen.add(view)
      const f = solid(view.colors)
      if (!f || view.confidence < 0.7 || frame.has(f)) {
        this.blocked = true
        return
      }
      frame.add(f)
      this.counts.set(f, (this.counts.get(f) ?? 0) + 1)
    }
  }

  // Five different uniform faces exhaust five colors on a physical cube.
  // Require the tracker's five identities to agree independently.
  complete(samples: Record<string, RGB[]>, n: number) {
    if (this.blocked || this.counts.size !== 5 || Object.keys(samples).length !== 5) return
    for (const [f, count] of this.counts)
      if (count < 2 || samples[f]?.length !== n * n || solid(samples[f]) !== f) return
    const i = [...faces].findIndex((f) => !samples[f])
    return { ...samples, [faces[i]]: Array<RGB>(n * n).fill(defaultPalette[i]) }
  }
}
