import { solved, solved2 } from './engine'

// The cube we're helping with: the classic 3x3 or the 2x2. The 2x2 only
// gets solving, patterns and Live mode, and is never taught.
export type Size = 2 | 3
let current: Size = localStorage.size === '2' ? 2 : 3

export const size = () => current
export const small = () => current === 2
export function setSize(next: Size) {
  current = next
  localStorage.size = String(next)
}
export const solvedCube = () => (current === 2 ? solved2 : solved)
