import { faces } from './engine'
import { holds } from './learn/box-turns'
import { preview } from './preview'
import { t } from './ui'

// A few cubes fit, and the camera can't tell which. The person can: show them
// side by side, all held the same way.

export const MOST = 4
const FORWARD = [' ', 'ArrowRight']

const turned = (cube: string, h: number) => holds(cube).subarray(h * cube.length, (h + 1) * cube.length)
// The three sides that a drawing shows: top, right, front.
const shown = (cube: string, h: number) => turned(cube, h).subarray(0, cube.length / 2)
export const drawing = (cube: string, h: number) => preview([...turned(cube, h)].map((c) => faces[c]).join(''))

// How clearly the two drawings differ that are hardest to tell apart. Red is
// close to orange and white to yellow: those count half.
function telling(cubes: string[], views: number[]) {
  let least = Infinity
  for (let i = 0; i < cubes.length; i++) for (let j = 0; j < i; j++) {
    let sum = 0
    for (const h of views) {
      const a = shown(cubes[i], h), b = shown(cubes[j], h)
      a.forEach((c, k) => { if (c !== b[k]) sum += c % 3 === b[k] % 3 && c % 3 < 2 ? 0.5 : 1 })
    }
    least = Math.min(least, sum)
  }
  return least
}

// Holds that show the two sides asked for, white or yellow on top. Rarely no
// single drawing tells all cubes apart: then a second one shows the back.
export function views(cubes: string[], pair: string): number[] {
  const count = cubes[0].length / 6, middle = (count - 1) / 2
  const centers = Array.from({ length: 24 }, (_, h) => [0, 1, 2].map((s) => faces[shown(cubes[0], h)[s * count + middle]]).join(''))
  const upright = centers.map((_, h) => h).filter((h) => 'UD'.includes(centers[h][0]))
  const best = (all: number[][]) => all.map((v) => ({ v, told: telling(cubes, v) })).sort((a, b) => b.told - a.told)[0]
  const front = upright.filter((h) => [...pair].every((f) => centers[h].includes(f)))
  const one = best(front.map((h) => [h]))
  if (one.told > 0) return one.v
  const opposite = (h: number) => upright.filter((k) => ![...centers[k]].some((f) => centers[h].includes(f)))
  return best(front.flatMap((h) => opposite(h).map((k) => [h, k]))).v
}

// `wait` before showing anything: the camera may well find out by itself.
export class Which {
  private cubes: string[] = []
  private held: number[] = []
  private left: string[] = []
  private pair = ''
  private timer?: number
  private due = false
  private movedAt = -Infinity

  constructor(private place: HTMLElement, private wait = 5000) {
    // The press that steps in, or a second one right after it, picks nothing.
    place.addEventListener('focusin', () => (this.movedAt = performance.now()))
    place.addEventListener('keydown', (e) => this.key(e))
    // Firefox clicks when Space is let go, even if we took the press.
    place.addEventListener('keyup', (e) => e.key === ' ' && e.preventDefault())
  }
  dispose() {
    clearTimeout(this.timer)
  }
  update(cubes: string[], pair: string) {
    this.left = cubes
    this.pair = pair
    if (pair) this.timer ??= window.setTimeout(() => {
      this.due = true
      this.draw()
    }, this.wait)
    this.draw()
  }
  private get buttons() {
    return [...this.place.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
  }
  // Redrawing would drop the focus, or slip another cube under a finger: a cube
  // that is ruled out stays in its place, but pale.
  private draw() {
    const { left, place } = this
    const show = this.due && !!this.pair && left.length > 1 && left.length <= MOST
    place.closest('.scan')!.classList.toggle('choosing', show)
    if (!show) {
      this.cubes = []
      place.innerHTML = ''
      return
    }
    if (!this.cubes.length || left.some((cube) => !this.cubes.includes(cube))) {
      this.cubes = left
      this.held = views(left, this.pair)
      place.innerHTML = `<h3 id="which-title">${t('Which one is yours?', 'Welcher ist deiner?')}</h3>
        <div class="which-cubes${this.held.length > 1 ? ' twice' : ''}" role="group" aria-labelledby="which-title">${left
          .map((cube, i) => `<button data-action="which-${cube}" aria-label="${t('Cube', 'Würfel')} ${i + 1}">${this.held.map((h) => drawing(cube, h)).join('')}</button>`)
          .join('')}</div>`
    }
    place.querySelectorAll('button').forEach((b, i) => {
      b.disabled = !left.includes(this.cubes[i])
      if (b.disabled) b.blur()
    })
  }
  private key(e: KeyboardEvent) {
    if (![...FORWARD, 'ArrowLeft'].includes(e.key)) return
    const all = this.buttons, at = all.indexOf(e.target as HTMLButtonElement)
    if (at < 0) return
    e.preventDefault()
    e.stopPropagation()
    if (e.repeat) return
    if (e.key === ' ') {
      if (performance.now() - this.movedAt > 500) all[at].click()
      return
    }
    // Left of the first cube is the way back to the page.
    const next = at + (e.key === 'ArrowLeft' ? -1 : 1)
    if (next < 0) return all[at].blur()
    all[next]?.focus()
  }
}
