// Run with no arguments for the seeded simulation, --unrelated 3 or
// --unrelated 4 for arbitrary turns, or pass recording paths for replay.
// Replay treats the last screen as the deviation and checks all earlier
// turn screens against the immediate planned state, including partial views.
import { readFileSync } from 'node:fs'
import { runnerImport } from 'vite'

const load = async (path) => (await runnerImport('./src/' + path + '.ts', { configFile: false })).module
const { recognize } = await load('learn/own-turns')
const { grids, steady } = await load('learn/big-visibility')
const { turnBig, inverseOf } = await load('big-moves')
const { daylight, difference } = await load('palette')
const faces = 'URFDLB'

function decide(state, readings) {
  const search = recognize(state, readings)
  let result
  do result = search.next()
  while (!result.done)
  return result.value
}

function replay(path) {
  const {
    log: { n, frames, palette, began },
  } = JSON.parse(readFileSync(path))
  const final = frames.at(-1).id
  let previous,
    readings = [],
    calls = 0,
    accepted = 0,
    wrong = 0
  const seen = new Set()
  for (const { id, screen, full, at } of frames) {
    if (!screen.move || !full.length) continue
    if (id !== previous) readings = []
    previous = id
    readings = readings.filter((r) => at - r.at <= 450)
    for (const d of full) {
      const colors = daylight(d.colors).map((rgb) => {
        const costs = palette.map((ref) => difference(rgb, ref))
        const best = Math.min(...costs)
        return best < 29 && costs.filter((v) => v < best + 4).length === 1 ? faces[costs.indexOf(best)] : ''
      })
      readings.push({ at, colors })
    }
    const result = decide(screen.state, readings)
    if (id !== final) calls++
    if (!result) continue
    const correct = result.state === steady(turnBig(screen.state, screen.move), screen.state)
    if (id !== final) {
      accepted++
      if (!correct) wrong++
    }
    const key = id + result.state
    if (!seen.has(key)) console.log(n, id, ((at - began) / 1000).toFixed(3), result.moves.join(' '), correct)
    seen.add(key)
  }
  console.log({ n, calls, accepted, wrong })
}

let seed = 1234567
const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32
const pick = (array) => array[Math.floor(random() * array.length)]
function simulate(n, trials, unrelated) {
  const k = n * n

  const move = () => {
    const width = pick(n === 7 ? [1, 2, 3, 4] : [1, 2])
    return (width > 2 ? width : '') + pick(faces) + (width > 1 ? 'w' : '') + pick(['', "'", '2'])
  }
  const solved = [...faces].map((f) => f.repeat(k)).join('')
  const times = []
  for (const views of [1, 2])
    for (const noise of unrelated ? [0] : [0, 0.05, 0.1]) {
      let recognized = 0,
        wrong = 0
      for (let i = 0; i < trials; i++) {
        const state = turnBig(solved, ...Array.from({ length: 60 }, move))
        const a = move(),
          b = move()
        const path = unrelated
          ? [a, b, move(), ...(unrelated === 4 ? [move()] : [])]
          : i % 3 === 0
            ? [a]
            : [...(i % 3 === 2 ? [move()] : []), a, b, inverseOf(a)]
        const target = steady(turnBig(state, ...path), state)
        const first = pick([...faces])
        const visible = [first, pick([...faces].filter((f) => faces.indexOf(f) % 3 !== faces.indexOf(first) % 3))]
        const readings = [0, 100, 200].flatMap((at) =>
          visible.slice(0, views).map((f) => {
            const offset = faces.indexOf(f) * k
            const colors = pick(grids([...target.slice(offset, offset + k)])).map((c) =>
              random() < noise ? pick(faces.replace(c, '')) : c,
            )
            return { at, colors }
          }),
        )
        const start = performance.now()
        const result = decide(state, readings)
        times.push(performance.now() - start)
        if (result?.state === target) recognized++
        else if (result) wrong++
      }
      console.log({ n, views, noise, recognized, wrong, undecided: trials - recognized - wrong })
    }
  const cold = times.shift()
  times.sort((a, b) => a - b)
  console.log({
    n,
    cold,
    median: times[times.length >> 1],
    p95: times[Math.floor(0.95 * times.length)],
    max: times.at(-1),
  })
}

// Measure the generator batches separately from scheduling delays on
// shared machines. Requires Node with process.threadCpuUsage().
function benchmark() {
  const state = readFileSync('tests/fixtures/big/7/state.txt', 'utf8').trim()
  const target = turnBig(state, '4Rw', 'U2', "4Rw'")
  const readings = [0, 100].flatMap((at) => [0, 2].map((f) => ({ at, colors: target.slice(f * 49, (f + 1) * 49) })))
  const batches = [],
    elapsed = [],
    decisions = []
  for (let i = 0; i < 20; i++) {
    const search = recognize(state, readings)
    let total = 0
    for (;;) {
      const start = process.threadCpuUsage()
      const t = performance.now()
      const result = search.next()
      elapsed.push(performance.now() - t)
      const { user, system } = process.threadCpuUsage(start)
      const ms = (user + system) / 1000
      total += ms
      batches.push(ms)
      if (result.done) {
        if (result.value?.state !== target) throw Error('Benchmark target did not match')
        break
      }
    }
    decisions.push(total)
  }
  for (const [name, values] of Object.entries({ batches, elapsed, decisions })) {
    values.sort((a, b) => a - b)
    console.log(name, {
      count: values.length,
      median: values[values.length >> 1],
      p99: values[Math.floor(0.99 * values.length)],
      max: values.at(-1),
    })
  }
}

if (process.argv[2] === '--bench') benchmark()
else if (process.argv[2] === '--unrelated')
  for (const n of [5, 7]) simulate(n, Number(process.argv[4] ?? 99), process.argv[3] === '4' ? 4 : 3)
else if (process.argv.length > 2) process.argv.slice(2).forEach(replay)
else for (const n of [5, 7]) simulate(n, 99)
