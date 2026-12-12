import { createEngine } from './engine'

// Give the UI a verified answer first. Then try tighter move budgets until
// the UI terminates this worker. Proving that a shorter path doesn't exist
// could take much longer than a child should wait.
self.onmessage = async ({ data: { start, goal } }) => {
  const engine = await createEngine()
  let limit = 22
  for (;;) {
    const moves = engine.fast(start, goal, limit)
    self.postMessage(moves)
    if (moves === null) return
    const count = moves.split(' ').length
    if (count <= 8) {
      self.postMessage(null)
      return
    }
    limit = Math.min(20, count - 1)
  }
}
