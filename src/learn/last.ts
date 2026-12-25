import { byCenter, local, sides, turn, type Places } from './method'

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

export function yellowEdges(at: Places, from: string) {
  const side = (front: string, face: string) => byCenter('D' + front, face)
  const front = from[1]
  const matching = (move: string) => sides.filter(c => turn(at['D' + c], move) === 'D' + c)
  const pair = matching('')
  if (pair.length === 4) return
  let hold = from
  let shape: 'align' | 'next' | 'opposite'
  let moves: string[]
  if (pair.length < 2) {
    shape = 'align'
    const options = ['D', "D'", 'D2'].filter(m => matching(m).length >= 2)
    // With two opposite pairs to choose from, put the matches left and right.
    moves = [options.find(m => !matching(m).includes(front)) ?? options[0]]
  } else {
    const trick = (x: string) => [x, 'D', x + "'", 'D', x, 'D2', x + "'"]
    const x = pair.find(c => pair.includes(side(c, 'R')))
    if (x) {
      shape = 'next'
      if (x !== side(front, 'L') && x !== side(front, 'R')) hold = 'D' + side(x, 'R')
      moves = [...trick(x), 'D']
    } else {
      shape = 'opposite'
      if (pair.includes(front)) hold = 'D' + side(front, 'R')
      const left = trick(byCenter(hold, 'L'))
      moves = [...left, "D'", ...left]
    }
  }
  const steps = moves.map(move => ({ move, letter: local(hold, move) }))
  const placed = pair.flatMap(c => ['D' + c, c])
  return { part: 'last' as const, center: 'yellow-edges', shape, placed, from, hold, during: hold, steps }
}

// A twist changes sticker order but not the corner's three colors.
const key = (s: string) => [...s].sort().join('')
export const corners = sides.map(f => 'D' + f + byCenter('D' + f, 'R'))

export function frontCorners(at: Places, hold: string) {
  return ['L', 'R'].map(side => {
    const place = key(hold + byCenter(hold, side))
    const piece = corners.find(c => key(at[c]) === place)!
    return { piece, home: key(piece) === place }
  })
}

export function yellowCorners(at: Places, from: string) {
  const front = frontCorners(at, from)
  if (front.every(c => c.home)) return
  let hold = from
  let shape: 'none' | 'right' | 'left' = 'none'
  for (const face of ['F', 'R', 'L', 'B']) {
    const candidate = 'D' + byCenter(from, face)
    const [left, right] = frontCorners(at, candidate)
    if (right.home && left.piece.includes(byCenter(candidate, 'R'))) shape = 'right'
    else if (left.home && right.piece.includes(byCenter(candidate, 'L'))) shape = 'left'
    else continue
    hold = candidate
    break
  }
  const letters = shape === 'left' ? "U' L' U R U' L U R'" : "U R U' L' U R' U' L"
  const steps = letters.split(' ').map(letter => ({ letter, move: byCenter(hold, letter) }))
  const placed = frontCorners(at, hold).map(c => c.piece)
  return { part: 'last' as const, center: 'yellow-corners', shape, placed, from, hold, during: hold, steps }
}

// White on top. Pick the working corner once, then move only the bottom
// layer between tricks, even while the rest of the cube looks scrambled.
export function twistPlan(at: Places, from: string) {
  if (corners.every(piece => piece === at[piece])) return
  const first = from[0] === 'D'
  const over = 'U' + from[1]
  const working = (hold: string) => {
    const place = key('D' + hold[1] + byCenter(hold, 'R'))
    return corners.find(c => key(at[c]) === place)!
  }
  const hold = first ? ['F', 'R', 'L', 'B'].map(face => 'U' + byCenter(over, face))
    .find(h => at[working(h)][0] !== 'D')! : from
  const piece = working(hold)
  const yellow = at[piece][0]
  const shape = yellow === 'D' ? 'bottom' : yellow === hold[1] ? 'front' : 'right'
  const last = corners.every(c => at[c][0] === 'D')
  const steps = []
  if (shape === 'bottom') {
    // One turn brings the next twisted corner, or the finished layer, into
    // place. Count the quarters the way D' goes.
    const target = key(at[piece])
    let positions = last ? [at[piece]] : corners.filter(c => at[c][0] !== 'D').map(c => at[c])
    let quarters = 0
    do {
      quarters++
      positions = positions.map(p => turn(p, "D'"))
    } while (quarters < 4 && (last ? positions[0] !== piece : !positions.some(p => key(p) === target)))
    const move = ["D'", 'D2', 'D'][quarters - 1]
    steps.push({ letter: move, move })
  } else {
    const trick = shape === 'front' ? "U R U' R'" : "R U R' U'"
    for (const letter of (trick + ' ' + trick).split(' ')) steps.push({ letter, move: byCenter(hold, letter) })
  }
  return { part: 'last' as const, center: 'twist-corners', shape, first, last, from, hold, during: hold, placed: [piece], steps }
}
