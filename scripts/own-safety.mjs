import { runnerImport } from 'vite'
const load = async (path) => (await runnerImport('./src/' + path + '.ts', { configFile: false })).module
const { OwnTurns } = await load('learn/own-turns')
const { grids, steady } = await load('learn/big-visibility')
const { turnBig } = await load('big-moves')
const faces = 'URFDLB'
// One side per axis, a second apart. Each has three independently
// rolled views with 0%, 5% or 10% sticker corruption, middles included.
let total = 0,
  returned = 0,
  errors = 0
let seed = 341929
const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32
const pick = (a) => a[Math.floor(random() * a.length)]
for (const n of [5, 7]) {
  const move = () => {
    const w = pick(n === 5 ? [1, 2] : [1, 2, 3, 4])
    return (w > 2 ? w : '') + pick(faces) + (w > 1 ? 'w' : '') + pick(['', "'", '2'])
  }
  const count = n * n,
    solved = [...faces].map((c) => c.repeat(count)).join('')
  for (let length = 1; length <= 6; length++) {
    let accepted = 0,
      wrong = 0
    for (let trial = 0; trial < 168; trial++) {
      const state = turnBig(solved, ...Array.from({ length: 50 }, move))
      const path = Array.from({ length }, move)
      const target = steady(turnBig(state, ...path), state)
      const noise = [0, 0.05, 0.1][trial % 3]
      const visible = [pick('UD'), pick('RL'), pick('FB')]
      const readings = visible.flatMap((f, j) => {
        const start = faces.indexOf(f) * count
        return [0, 100, 200].map((t) => ({
          at: t + j * 1000,
          colors: pick(grids([...target.slice(start, start + count)])).map((c) =>
            random() < noise ? pick(faces.replace(c, '')) : c,
          ),
        }))
      })
      const recovery = new OwnTurns(state)
      for (const r of readings) recovery.observe(r.at, [r.colors])
      let result
      do result = recovery.ask()
      while (recovery.busy)
      if (result?.own?.state === target) accepted++
      else if (result?.own) {
        wrong++
        console.log('wrong', n, path, visible, result.own.moves)
      }
    }
    total += 168
    returned += accepted + wrong
    errors += wrong
    console.log({ n, length, accepted, wrong, undecided: 168 - accepted - wrong })
  }
}

// Exact one-sided binomial upper bound for zero errors at 95%.
if (errors) process.exitCode = 1
else console.log({ total, returned, perTrial: 1 - 0.05 ** (1 / total), perReturn: 1 - 0.05 ** (1 / returned) })
