import type { BigAnswer } from './big-search-worker'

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
  worker = new Worker(new URL('./big-search-worker.ts', import.meta.url), { type: 'module' })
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
