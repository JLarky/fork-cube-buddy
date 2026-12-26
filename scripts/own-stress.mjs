// How many sides does Live need to know the cube after the learner's own turns,
// and how often is it wrong? The cube here is made of pieces in space, on
// purpose apart from the app's own turns and tables.
//   node scripts/own-stress.mjs [trials per kind and size] [only these kinds: "A B|A B A'"]
import { runnerImport } from 'vite'
import { axes, faces, rotate } from '../tests/cube-view.mjs'
const { OwnTurns } = (await runnerImport('./src/learn/own-turns.ts', { configFile: false })).module

const trials = Number(process.argv[2] ?? 300), only = process.argv[3]
let seed = Number(process.env.SEED ?? 719391)
const random = () => { // mulberry32
  let t = seed += 0x6d2b79f5
  t = Math.imul(t ^ t >>> 15, t | 1)
  t ^= t + Math.imul(t ^ t >>> 7, t | 61)
  return ((t ^ t >>> 14) >>> 0) / 2 ** 32
}
const pick = list => list[Math.floor(random() * list.length)]
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0)
const spin = (p, a) => a.map((x, i) => x * dot(p, a) + p[(i + 1) % 3] * a[(i + 2) % 3] - p[(i + 2) % 3] * a[(i + 1) % 3])
const opposite = f => faces[(faces.indexOf(f) + 3) % 6]

function cube(n) {
  const h = n >> 1, k = n * n
  const tiles = [...faces].flatMap(f => {
    const { out, right, down } = axes(f)
    return Array.from({ length: k }, (_, i) => [out, out.map((v, j) => v * h + right[j] * (i % n - h) + down[j] * (Math.floor(i / n) - h))])
  })
  const index = new Map(tiles.map((t, i) => [String(t), i])), cache = new Map()
  // face, first layer, last layer, clockwise quarters
  function turn(s, m) {
    const key = m.join()
    if (!cache.has(key)) {
      const [f, from, to, q] = m, a = axes(f).out
      cache.set(key, tiles.map(t => {
        const depth = h - dot(t[1], a)
        if (depth >= from && depth <= to) for (let j = q; j < 4; j++) t = t.map(p => spin(p, a))
        return index.get(String(t))
      }))
    }
    return cache.get(key).map(i => s[i]).join('')
  }
  // Turn the whole cube until every middle is back.
  const tips = [[], ['R', 1], ['R', 2], ['R', 3], ['F', 1], ['F', 3]]
  const upright = s => {
    for (const tip of tips) for (const q of [0, 1, 2, 3]) {
      let t = s
      if (tip.length) t = turn(t, [tip[0], 0, n - 1, tip[1]])
      if (q) t = turn(t, ['U', 0, n - 1, q])
      if ([...faces].every((f, i) => t[i * k + (k >> 1)] === f)) return t
    }
  }
  return { turn, upright, k, h, solved: [...faces].map(c => c.repeat(k)).join('') }
}

const inverse = ([f, a, b, q]) => [f, a, b, 4 - q]
const sorted = list => list.slice().sort((a, b) => a - b)
for (const n of [5, 7]) {
  const { turn, upright, k, h, solved } = cube(n)
  const outer = most => [pick([...faces]), 0, Math.floor(random() * most), pick([1, 2, 3])]
  const slice = () => { const d = 1 + Math.floor(random() * (h - 1)); return [pick([...faces]), d, d, pick([1, 2, 3])] }
  const across = (a, make) => { let b; do b = make(); while (b[0] === a[0] || b[0] === opposite(a[0])); return b }
  const trick = () => { const a = outer(n === 7 ? h + 1 : h), b = across(a, () => outer(n === 7 ? h + 1 : h)); return [a, b, inverse(a)] }
  const one = () => outer(h)
  const paths = {
    'one turn': () => [one()],
    'A B': () => { const a = one(); return [a, across(a, one)] },
    "A B A'": trick,
    "X A B A'": () => [one(), ...trick()],
    "A B A' X": () => [...trick(), one()],
  }
  const people = () => pick([paths['one turn'], paths["A B A'"], paths["A B A'"], paths["X A B A'"]])()
  const kinds = {
    ...paths,
    'inner slice': () => [slice()],
    'inner commutator': () => { const a = slice(), b = across(a, slice); return [a, b, inverse(a), inverse(b)] },
    'turn, commutator': () => { const a = slice(), b = across(a, slice); return [one(), a, b, inverse(a), inverse(b)] },
    '3 turns': () => { const a = one(), b = across(a, one); return [a, b, across(b, one)] },
    '4 turns': () => Array.from({ length: 4 }, one),
    '6 turns': () => Array.from({ length: 6 }, one),
    'bad stickers stay': people,
    'turned between, 1 s': people,
    'turned between, 2 s': people,
    'red is orange': people, 'orange is red': people, 'red, orange swapped': people,
    'white is yellow': people, 'yellow is white': people, 'white, yellow swapped': people, mirrored: people,
  }
  for (const [kind, path] of Object.entries(kinds)) {
    if (only && !only.split('|').includes(kind)) continue
    const count = { right: 0, wrong: 0, original: 0, unknown: 0, none: 0 }, needed = [], pictures = [], examples = []
    for (let i = 0; i < trials; i++) {
      const before = Array.from({ length: 40 }, () => outer(h)).reduce(turn, solved)
      const moves = path()
      let now = upright(moves.reduce(turn, before))
      if (now === before) { i--; continue }
      const noise = random() * .05
      const stay = kind === 'bad stickers stay' ? new Map() : undefined
      const live = new OwnTurns([before])
      let at = 0, own, unknown = false, done = false
      const read = f => {
        const j = faces.indexOf(f) * k
        let g = [...now.slice(j, j + k)]
        if (kind === 'mirrored') g = g.map((_, t) => g[t + n - 1 - 2 * (t % n)])
        const spoil = c => random() < noise ? pick([...faces, ''].filter(x => x !== c)) : c
        if (stay) {
          if (!stay.has(f)) stay.set(f, g.map(spoil))
          return stay.get(f)
        }
        const swap = { red: 'RL', orange: 'LR', white: 'UD', yellow: 'DU' }[kind.split(/[ ,]/)[0]]
        if (swap && / is |swapped/.test(kind)) g = g.map(c => c === swap[0] ? swap[1] : c === swap[1] && kind.endsWith('swapped') ? swap[0] : c)
        return g.map(spoil)
      }
      // Hold these sides up. Half the time the camera reads both, else only one of them.
      const seen = new Set()
      function show(sides, time) {
        let asked
        for (let t = 0; t < time && !done; t += 100) {
          at += 100
          const both = sides.length === 2 && random() < .5
          const visible = both ? sides : [t && random() < .5 ? sides[0] : sides.at(-1)]
          const grids = visible.map(read)
          for (const f of visible) seen.add(f)
          live.observe(at, grids.map(g => rotate(g, pick([0, 1, 2, 3]))), both ? grids : [])
          let answer
          do answer = live.ask(1e9); while (live.busy)
          if (answer?.own) { own = answer.own; done = true }
          if (answer?.unknown) { unknown = true; done = true }
          if (answer?.show) asked = answer
        }
        return asked
      }
      const beside = f => pick([...faces].filter(g => g !== f && g !== opposite(f)))
      const single = random() < .5
      let held = pick([...'UFRL']), asked = show(single ? [held] : [held, beside(held)], 1200)
      const between = kind.startsWith('turned')
      for (let round = 0; round < 8 && !done; round++) {
        // Asked for two sides at once, they show both.
        const f = asked?.show ?? beside(held)
        if (asked?.beside) held = asked.beside
        if (between && round === 0) {
          at += kind.endsWith('1 s') ? 900 : 1900
          now = turn(now, one())
        } else at += pick([100, 300, 500, 900])
        // Asked for a side, people keep the one before in the picture if they can.
        asked = show((asked?.beside || random() < .5) && held !== f && held !== opposite(f) ? [held, f] : [f], 1200)
        held = f
      }
      if (own) {
        const right = own.state === now
        count[right ? 'right' : own.state === before ? 'original' : 'wrong']++
        if (right) { needed.push(seen.size); pictures.push(at) }
        else if (own.state !== before && examples.length < 3) examples.push(moves.map(m => m.join('')).join(' ') + ' => ' + own.moves.join(' '))
      } else count[unknown ? 'unknown' : 'none']++
    }
    const s = sorted(needed), t = sorted(pictures), q = (l, x) => l[Math.floor(l.length * x)]
    console.log(`${n}x${n}`, kind.padEnd(22), JSON.stringify(count), 'sides', q(s, .5), q(s, .9), 'ms', q(t, .5), q(t, .9), ...examples)
  }
}
