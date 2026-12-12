type Route = { moves: string; optimal: boolean }
const count = (moves: string) => (moves ? moves.split(' ').length : 0)

// A deep exact search must never block the two-phase solver from producing
// a usable answer. Stop both workers as soon as we have a proof, otherwise
// allow the same short improvement window as before the exact solver.
export function search(start: string, goal: string, done: (route: Route | null) => void, known?: string) {
  const workers = new Set<Worker>()
  let best: Route | null = known === undefined ? null : { moves: known, optimal: false }
  let timer = window.setTimeout(finish, best ? 350 : 8000)
  let stopped = false
  function cancel() {
    stopped = true
    clearTimeout(timer)
    for (const worker of workers) worker.terminate()
    workers.clear()
  }
  function finish() {
    if (stopped) return
    cancel()
    done(best)
  }
  function launch(optimal: boolean, limit: number) {
    const worker = new Worker(new URL('./search-worker.ts', import.meta.url), { type: 'module' })
    workers.add(worker)
    function retire() {
      worker.terminate()
      workers.delete(worker)
      if (!workers.size) finish()
    }
    worker.onerror = retire
    worker.onmessage = ({ data: moves }: MessageEvent<string | null>) => {
      if (stopped || !workers.has(worker)) return
      if (moves === null) return retire()
      if (!best) {
        clearTimeout(timer)
        timer = window.setTimeout(finish, 350)
      }
      if (!best || optimal || count(moves) < count(best.moves)) {
        best = { moves, optimal }
      }
      if (optimal) finish()
    }
    worker.postMessage({ start, goal, optimal, limit })
  }
  launch(true, best ? count(best.moves) : 20)
  if (!best || count(best.moves) > 8) launch(false, best ? count(best.moves) - 1 : 22)
  return cancel
}
