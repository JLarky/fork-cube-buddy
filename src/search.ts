export function search(start: string, goal: string, done: (moves: string | null) => void) {
  const worker = new Worker(new URL('./search-worker.ts', import.meta.url), { type: 'module' })
  let best: string | null = null
  let timer = window.setTimeout(finish, 8000)
  function cancel() {
    clearTimeout(timer)
    worker.terminate()
  }
  function finish() {
    cancel()
    done(best)
  }
  worker.onerror = finish
  worker.onmessage = ({ data }: MessageEvent<string | null>) => {
    if (data === null) return finish()
    if (best === null) {
      clearTimeout(timer)
      timer = window.setTimeout(finish, 350)
    }
    best = data
  }
  worker.postMessage({ start, goal })
  return cancel
}
