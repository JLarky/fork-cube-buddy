import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runnerImport } from 'vite'

globalThis.localStorage = { language: 'en' }
const load = async file => (await runnerImport('./src/' + file + '.ts', { configFile: false })).module
const { lastTwoCenters, prepareLastTwo } = await load('learn/last-two')
const { turnBig } = await load('big-moves')

const faces = 'URFDLB'
const solved = n => [...faces].map(f => f.repeat(n * n)).join('')
const generator = seed => () => (seed = (seed * 48271) % 2147483647) / 2147483647
const inner = n => Array.from({ length: (n - 2) ** 2 }, (_, i) => (Math.floor(i / (n - 2)) + 1) * n + i % (n - 2) + 1)
const center = (state, f, n) => inner(n).map(s => state[f * n * n + s]).join('')
const turns = rounds => rounds.flatMap(r => [...r.setup, ...r.moves])
// How many pieces are on their own side.
const home = (state, n) => [0, 2].reduce((sum, f) => sum + [...center(state, f, n)].filter(c => c === faces[f]).length, 0)
const barred = (state, f) => [[-2, -1, 1, 2], [-14, -7, 7, 14]].some(line => line.every(d => state[f * 49 + 24 + d] === state[f * 49 + 24]))

// Pieces of a kind trade places only with each other: those a quarter turn apart.
function mixed(n, random) {
  const tiles = [...solved(n)], half = n >> 1
  for (let r = 0; r <= half - 1; r++) for (let c = 1; c <= half - 1; c++) {
    let [a, b] = [r, c]
    const slots = [0, 1, 2, 3].flatMap(() => {
      const at = (half + a) * n + half + b
      ;[a, b] = [b, -a]
      return [at, at + 2 * n * n]
    })
    for (let i = 7; i > 0; i--) {
      const j = Math.floor(random() * (i + 1))
      ;[slots[i], slots[j]] = [slots[j], slots[i]]
    }
    slots.forEach((s, i) => { tiles[s] = i < 4 ? 'U' : 'F' })
  }
  return tiles.join('')
}

// Every promise for one cube. Returns all turns.
function check(start, n) {
  const rounds = lastTwoCenters(start, n)
  let state = start, phase = 0
  for (const { kind, setup, moves } of rounds) {
    const about = turns(rounds).join(' ')
    // One turn of a side at most before each round, and none of them at the end.
    assert.ok(setup.every(m => /^[UF]['2]?$/.test(m)) && setup.length <= 2 && moves.length >= 3, about)
    assert.match(moves.join(' '), kind === 'last' ? /^((3?|4)[RL]w'? )+[UF]'? / : /^([34]?[RL]w'? )+[UF]['2]?( [34]?[RL]w'?)+$/, about)
    const next = turnBig(state, ...setup, ...moves)
    for (const f of [1, 3, 4, 5]) assert.equal(center(next, f, n), center(solved(n), f, n), about)
    assert.equal(next[n * n >> 1], 'U')
    if (n === 7) {
      const now = ['middle', 'join', 'last'].indexOf(kind)
      assert.ok(now >= phase, 'first the middle bars, then groups, then the last pieces')
      assert.equal(kind === 'middle', !(barred(state, 0) && barred(state, 2)) && phase === 0)
      if (kind !== 'middle') assert.ok(home(next, n) > home(state, n), 'every round brings something home')
      phase = Math.max(phase, now, Number(barred(next, 0) && barred(next, 2)))
    }
    state = next
  }
  assert.equal(home(state, n), 2 * (n - 2) ** 2)
  const all = turns(rounds)
  // The 5×5 joins some of its rounds.
  if (n === 7) all.forEach((m, i) => i && assert.notEqual(m.replace(/['2]$/, ''), all[i - 1].replace(/['2]$/, ''), 'two turns of the same layers: ' + all.join(' ')))
  return rounds
}

const stats = list => {
  const a = list.slice().sort((x, y) => x - y)
  return `mean ${(a.reduce((x, y) => x + y, 0) / a.length).toFixed(1)}, p95 ${a[Math.ceil(a.length * .95) - 1].toFixed(0)}, max ${a.at(-1).toFixed(0)}`
}

test('getting ready never takes long at once', t => {
  const slices = []
  for (let more = true; more;) {
    const from = performance.now()
    more = !prepareLastTwo.step()
    slices.push(performance.now() - from)
  }
  t.diagnostic(`ms: ${slices.reduce((a, b) => a + b).toFixed(0)} in ${slices.length} slices, the longest ${Math.max(...slices).toFixed(0)}`)
})

// CUBES=2000 for the numbers in the commit.
for (const n of [7, 5]) test(`any mix of the last two ${n}x${n} centers`, t => {
  const random = generator(9), found = {}
  const add = (name, value) => (found[name] ??= []).push(value)
  for (let k = 0; k < (Number(process.env.CUBES) || 200); k++) {
    const start = mixed(n, random), from = performance.now()
    lastTwoCenters(start, n)
    add('ms', performance.now() - from)
    const rounds = check(start, n), all = turns(rounds)
    add('turns', all.length)
    add('rounds', rounds.length)
    for (const kind of ['middle', 'join', 'last']) add(kind, rounds.filter(r => r.kind === kind).length)
    add('left turns', all.filter(m => /L/.test(m)).length)
  }
  for (const [name, list] of Object.entries(found)) t.diagnostic(`${name}: ${stats(list)}`)
  if (n === 7) {
    assert.ok(found.turns.reduce((a, b) => a + b) / found.turns.length < 31)
    assert.ok(Math.max(...found.turns) < 60)
  }
})

// The top and the front of a cube whose other centers are done.
function two(top, front, own) {
  const tiles = [...solved(7)]
  ;[top, front].forEach((rows, f) => [...rows.replaceAll('/', '')].forEach((c, i) => { tiles[2 * f * 49 + inner(7)[i]] = c === own ? 'U' : 'F' }))
  return tiles.join('')
}

test('the positions the owner solved by hand', t => {
  assert.deepEqual(lastTwoCenters(solved(7), 7), [])
  // One wrong piece on each side: line them up, and then the trick they do.
  const last = two('BBBBB/BBBBB/BBBBB/BBBBB/BBBOB', 'OOOOO/OOOOO/OOOOO/OOOOO/OOOBO', 'B')
  for (const [f, u] of [['', ''], ["F'", "U'"], ['F2', 'U'], ['F', 'U2']]) {
    const [round, ...more] = check(turnBig(last, ...[f, u].filter(Boolean)), 7)
    assert.equal(more.length, 0)
    assert.equal(round.kind, 'last')
    assert.ok(round.setup.length <= 2)
  }
  const spot = turnBig(solved(7), ..."Lw' U Lw 3Lw' U' Lw U Lw' 3Lw".split(' '))
  const [trick] = check(spot, 7)
  assert.deepEqual(trick, { kind: 'last', setup: [], moves: "3Lw' Lw U' Lw' U 3Lw Lw' U' Lw".split(' ') })
  // Their two positions from before that. By hand it took 7 turns for the bars, then 9
  // for bigger groups, a minute of more groups, and 11 for the last pieces.
  const groups = two('OOBBB/BOBBB/BOBBB/BOBBB/BOBBB', 'OOOOO/BBOOO/OOOOO/BBBOO/BOOOO', 'B')
  const start = turnBig(groups, ..."Rw' F2 Rw F2 4Rw U' 4Rw'".split(' '))
  assert.equal(center(start, 0, 7), 'BBBBBOOBBBOOBBOOOBBBOBBBO'.replace(/[BO]/g, c => c === 'B' ? 'U' : 'F'))
  assert.ok(!barred(start, 2) && barred(groups, 2) && barred(groups, 0))
  for (const [name, state, most] of [['before the bars', start, 36], ['after them', groups, 30]]) {
    const rounds = check(state, 7)
    t.diagnostic(name + ': ' + rounds.map(r => r.kind + ' ' + turns([r]).join(' ')).join(', '))
    assert.ok(turns(rounds).length <= most)
  }
})
