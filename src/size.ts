import { faces, solved, solved2 } from './engine'

// The cube we're helping with: the classic 3x3, the 2x2, or a big one. The
// 2x2 only gets solving, patterns and Live mode, and is never taught. A 5x5
// can be scanned and solved, a 7x7 only scanned.
export type Big = 5 | 7
export type Size = 2 | 3 | Big
export const sizes: Size[] = [3, 2, 5, 7]
let current: Size = sizes.find((n) => localStorage.size === String(n)) ?? 3

export const size = () => current
export const small = () => current === 2
export const bigSize = () => (current === 5 || current === 7 ? current : undefined)
export function setSize(next: Size) {
  current = next
  localStorage.size = String(next)
}
export const solvedCube = () =>
  current === 2 ? solved2 : current === 3 ? solved : [...faces].map((f) => f.repeat(current * current)).join('')
