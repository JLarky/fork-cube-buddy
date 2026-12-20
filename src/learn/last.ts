import { byCenter, sides, type Places } from './method'

// Locations are in sticker order, so D first means yellow faces up.
export function yellowPlan(at: Places, from: string) {
  const placed = sides.map(c => 'D' + c).filter(piece => at[piece][0] === 'D')
  const up = placed.map(piece => at[piece][1])
  if (up.length === 4) return
  const side = (front: string, face: string) => byCenter('D' + front, face)
  const current = from[1]
  const shape = !up.length ? 'dot' : side(up[0], 'B') === up[1] ? 'line' : 'L'
  const front = shape === 'dot' ? current : shape === 'line'
    ? up.includes(current) ? side(current, 'R') : current
    : up.find(f => up.includes(side(f, 'R')))!
  const hold = 'D' + front
  // Moving both front layers is a change of grip plus a turn by the back center.
  const wide = shape === 'L'
  const during = wide ? side(front, 'L') + front : hold
  const letters = wide ? "f R U R' U' f'" : "F R U R' U' F'"
  const steps = letters.split(' ').map(letter => ({
    letter,
    move: letter.startsWith('f') ? side(front, 'B') + letter.slice(1) : byCenter(during, letter),
  }))
  return { part: 'last' as const, center: 'yellow-cross', shape, placed, from, hold, during, steps }
}
