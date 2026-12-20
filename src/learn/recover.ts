import { faces, startOf, type Engine } from '../engine'
import type { View } from '../live-match'
import { rotate } from '../tracker'

// Simulate the turns on sticker indices. At the leaves of the search we
// usually need to look at only one or two stickers to disqualify a route.
const labels = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz01'
const moves = [...faces].flatMap((f) => [f, f + "'", f + '2'])
let turns: number[][]

type Reading = { face: string; grids: string[][]; at: number }
function reading(view: View, at: number): Reading {
  const rolls = view.turns === undefined ? [0, 1, 2, 3] : [view.turns]
  return { face: view.face, grids: rolls.map((r) => rotate(view.colors, r)), at }
}

function shortest(engine: Engine, state: string, readings: Reading[]) {
  turns ??= moves.map((m) => [...engine.apply(labels, m)].map((x) => labels.indexOf(x)))
  const tests = readings.map(({ face, grids }) => ({ offset: startOf(face), grids }))
  const stack = Array.from({ length: 4 }, () => [...state])
  const path: string[] = []
  let found: string[] | undefined

  function fits(current: string[], perm: number[]) {
    for (const { offset, grids } of tests) {
      let match = false
      for (const grid of grids) {
        let i = 0
        while (i < 9 && (!grid[i] || grid[i] === current[perm[offset + i]])) i++
        if (i === 9) {
          match = true
          break
        }
      }
      if (!match) return false
    }
    return true
  }

  // Return false on a tie, even when the same two turns commute. The
  // resulting stickers can't tell us which turn the learner made first.
  function search(depth: number, left: number): boolean {
    const current = stack[depth]
    for (let i = 0; i < moves.length; i++) {
      if (depth && path[depth - 1][0] === moves[i][0]) continue
      path[depth] = moves[i]
      const perm = turns[i]
      if (left === 1) {
        if (!fits(current, perm)) continue
        if (found) return false
        found = path.slice()
      } else {
        const next = stack[depth + 1]
        for (let j = 0; j < 54; j++) next[j] = current[perm[j]]
        if (!search(depth + 1, left - 1)) return false
      }
    }
    return true
  }
  // One misclassified sticker alone should never manufacture a move.
  const changes = tests.reduce((n, { offset, grids }) => n + Math.min(...grids.map((grid) =>
    grid.filter((c, i) => c && c !== state[offset + i]).length)), 0)
  if (changes < 2) return
  for (let depth = 1; depth <= 4; depth++) {
    if (!search(0, depth)) return
    if (found) return found
  }
}

// A slow look around can show the sides one at a time. Require repeat
// readings and expire stale sides; never pool two scales of the same frame.
export class Recovery {
  private latest = new Map<string, Reading>()
  private stable = new Map<string, Reading>()
  private key = ''
  private answer?: string[]

  read(engine: Engine, state: string, views: View[], at: number) {
    let fresh = false
    for (const view of views) {
      if (view.colors.filter(Boolean).length < 8) continue
      const sample = reading(view, at)
      const prev = this.latest.get(view.face)
      this.latest.set(view.face, sample)
      if (!prev || at - prev.at > 450 || !sample.grids.some((g) => prev.grids.some((p) => g.join() === p.join()))) {
        this.stable.delete(view.face)
        continue
      }
      this.stable.set(view.face, sample)
      fresh = true
    }
    const samples = [...this.stable.values()].filter((s) => at - s.at < 3500)
    if (!fresh || samples.length < 2) return
    const key = samples.map((s) => s.face + s.grids.map((g) => g.join()).join('/')).join('|')
    if (key !== this.key) {
      this.key = key
      this.answer = shortest(engine, state, samples)
    }
    return this.answer
  }
}
