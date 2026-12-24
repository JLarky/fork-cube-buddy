import type { Detection } from '../engine'

// How well one camera picture shows the cube: is it there, is it large
// enough, and are enough of its sides readable?
export type Look = { found: boolean; near: boolean; sides: boolean }
export const parts = ['found', 'near', 'sides'] as const

// The longer edge of a 3x3 side, in pixels of the detector's picture.
function edge({ points: p }: Detection) {
  const between = (a: number, b: number) => Math.hypot(p[a][0] - p[b][0], p[a][1] - p[b][1])
  return 1.5 * Math.max(between(0, 2), between(0, 6)) // points are sticker middles
}

// `shape` is the short side of the camera picture divided by the long one.
// The detector's picture is 480 wide and holds the long side, `detail` half.
export function lookAt(full: Detection[], detail: Detection[], shape: number): Look {
  const size = Math.max(0, ...full.map(edge), ...detail.map((d) => edge(d) / 2)) / (480 * shape)
  return {
    found: size > 0,
    near: size > 1 / 6, // a fifth is plenty
    sides: Math.max(full.length, detail.length) >= 2,
  }
}

// One clear side of a big cube will do. `cube` is what Zoom says of it.
export const lookAtBig = (full: Detection[], cube?: 'far' | 'near'): Look => ({
  found: !!full.length || !!cube,
  near: !!full.length || cube === 'near',
  sides: !!full.length,
})

// Even in a good place, turning hands hide sides now and then. In our
// recordings two sides were readable in 46-79% of the pictures there, but
// only in 8-33% with the cube in front of the face.
const enough = 0.4
const recent = 1500

export class Recent {
  private looks: (Look & { at: number })[] = []

  see(at: number, look: Look) {
    this.looks.push({ ...look, at })
    // A slow phone reads only a few pictures in that time.
    this.looks = this.looks.filter((l, i, all) => at - l.at <= recent || i >= all.length - 5)
  }
  has(part: keyof Look) {
    return this.looks.filter((l) => l[part]).length >= Math.max(2, enough * this.looks.length)
  }
  // Nothing is said about the first moments.
  get ready() {
    return this.looks.length >= 5 && this.looks.at(-1)!.at - this.looks[0].at >= 1000
  }
  // The first thing to do better.
  get missing() {
    return parts.find((part) => !this.has(part))
  }
}
