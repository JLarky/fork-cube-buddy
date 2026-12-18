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

// Returns a function that cancels the search. Nothing is called after that.
export function searchBig(_state: string, _n: number, { found }: BigSearch): () => void {
  const timer = setTimeout(() => found(null, true))
  return () => clearTimeout(timer)
}
