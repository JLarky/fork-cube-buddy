import { createEngine } from './engine'

self.onmessage = async ({ data: { start, goal, optimal, limit } }) => {
  const engine = await createEngine()
  if (optimal) {
    self.postMessage(engine.optimal(start, goal, limit))
    return
  }
  // Publish each verified improvement immediately. The exact worker is
  // much better at small depths, so leave the last few moves to it.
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
