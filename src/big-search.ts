import type { BigAnswer } from './big-search-worker'
import { faces, side } from './engine'

// Find a short solution for a scanned big cube, in the background.

// Moves are face turns and two-layer turns in WCA notation (R, R', R2, Rw,
// Rw', Rw2), so the fixed centres never move. A solution comes in stages:
// the last one solves the reduced cube like a 3x3, the ones before reduce it.
export type BigRoute = { stages: { kind: 'reduce' | 'finish'; moves: string[] }[] }

export type BigSearch = {
  // 0..1 while tables are built and stages are searched
  progress?: (fraction: number) => void
  // A better route may follow a first one. `final` ends the search.
  // A null route means no solution was found or this size has no solver.
  found: (route: BigRoute | null, final: boolean) => void
}

// Sizes the solver can handle so far.
export const solvable = (n: number) => n === 5

// Each step of the search has a bound of its own, except for the very rare 3x3
// that resists a short ending. Long before that there is a route to settle for.
const settle = 60_000
const giveUp = 240_000

const turns = ({ stages }: BigRoute) => stages.reduce((sum, { moves }) => sum + moves.length, 0)

const newWorker = () => new Worker(new URL('./big-search-worker.ts', import.meta.url), { type: 'module' })

// Returns a function that cancels the search. Nothing is called after that.
export function searchBig(state: string, n: number, { progress, found }: BigSearch): () => void {
  let worker: Worker | undefined
  let best: BigRoute | null = null
  let stopped = false
  let timer: ReturnType<typeof setTimeout>
  function cancel() {
    stopped = true
    clearTimeout(timer)
    worker?.terminate()
  }
  function finish() {
    if (stopped) return
    cancel()
    found(best, true)
  }
  // Even without a search, answer only after the caller has our result.
  if (!solvable(n) || state.length !== 6 * n * n) {
    timer = setTimeout(finish)
    return cancel
  }
  timer = setTimeout(finish, giveUp)
  worker = newWorker()
  worker.onerror = finish
  worker.onmessage = ({ data: step }: MessageEvent<BigAnswer>) => {
    if (stopped) return
    if (!step) return finish()
    progress?.(step.progress)
    const route = step.stages && { stages: step.stages }
    // `progress` may have cancelled the search.
    if (route && !stopped && (!best || turns(route) < turns(best))) {
      if (!best) {
        clearTimeout(timer)
        timer = setTimeout(finish, settle)
      }
      best = route
      if (step.more) found(best, false)
    }
    if (!step.more) finish()
  }
  worker.postMessage(state)
  return cancel
}

// Two 5x5s inside a 7x7: without two layers on each side of the middle one, it
// still turns like a cube.
const inside = [[0, 1, 3, 5, 6], [0, 2, 3, 4, 6]]
const cut = (state: string, layers: number[]) =>
  [...faces].flatMap((f) => layers.flatMap((y) => layers.map((x) => side(state, f)[7 * y + x]))).join('')

// A slow phone needs several times as long as the seconds of a computer.
const patience = 60_000

// How many turns solve the centers and pair the edges, in the background: those
// of the first route we find for a 5x5, which comes along. A 7x7 has two 5x5s,
// and the one closer to solved counts. Null means we couldn't find out.
// Returns a function that cancels the search. Nothing is called after that.
export function countBig(state: string, n: 5 | 7, found: (turns: number | null, route?: BigRoute) => void): () => void {
  const cubes = n === 5 ? [state] : inside.map((layers) => cut(state, layers))
  const counts: number[] = []
  let workers: Worker[] = []
  function cancel() {
    clearTimeout(timer)
    workers.forEach((worker) => worker.terminate())
    workers = []
  }
  function finish(turns: number | null, route?: BigRoute) {
    if (!workers.length) return
    cancel()
    found(turns, route)
  }
  const timer = setTimeout(() => finish(null), patience)
  workers = cubes.map((cube) => {
    const worker = newWorker()
    worker.onerror = () => finish(null)
    worker.onmessage = ({ data: step }: MessageEvent<BigAnswer>) => {
      if (!workers.includes(worker)) return
      if (step?.stages) {
        worker.terminate()
        counts.push(turns({ stages: step.stages.filter((stage) => stage.kind === 'reduce') }))
        if (counts.length === cubes.length) finish(Math.min(...counts), n === 5 ? { stages: step.stages } : undefined)
      } else if (!step?.more) finish(null)
    }
    worker.postMessage(cube)
    return worker
  })
  return cancel
}
