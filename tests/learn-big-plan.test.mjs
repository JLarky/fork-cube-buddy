import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runnerImport } from 'vite'

globalThis.localStorage = { language: 'en' }
const load = async file => (await runnerImport('./src/' + file + '.ts', { configFile: false })).module
const { centers, PLAN, whole } = await load('learn/centers')
const { centerWords, findWords, holdWords } = await load('learn/center-words')
const { address, cubeOf, stepIn, stepName } = await load('learn/big-address')
const { randomTurns } = await load('shuffle')
const { turnBig } = await load('big-moves')

const solved = n => [...'URFDLB'].map(f => f.repeat(n * n)).join('')
const cube = (n, moves) => turnBig(solved(n), ...moves.split(' '))
const layerTurns = moves => moves.filter(m => m && !/^[xyz]/.test(m))
const generator = seed => () => (seed = (seed * 48271) % 2147483647) / 2147483647

// How many lines of this color lie side by side on its side.
function lines(state, n, color) {
  const at = [...'URFDLB'].findIndex((_, f) => state[f * n * n + (n * n >> 1)] === color) * n * n
  const inner = Array.from({ length: n - 2 }, (_, i) => i + 1)
  return Math.max(...[(r, c) => r * n + c, (r, c) => c * n + r].map(slot =>
    inner.filter(c => inner.every(r => state[at + slot(r, c)] === color)).length))
}
// Between tricks and slides, when all layers are where they belong.
function closed(steps, i) {
  const next = steps.slice(i + 1).find(s => s.goal !== 'find')
  return !next || next.goal === 'grip' || next.first
}
function broken({ states, steps }, n) {
  let color, most, count = 0
  steps.forEach((step, i) => {
    if (step.partner || step.goal === 'direct') return
    const now = step.center
    if (now !== color) [color, most] = [now, lines(states[i], n, now)]
    if (!closed(steps, i)) return
    const made = lines(states[i + 1], n, color)
    if (made < most) count++
    if (step.finished) most = made
  })
  return count
}

test('finished lines stay whole', t => {
  // One side line of white is there, without the one through the middle.
  const five = centers(cube(5, "Dw2 Uw2 Lw2 Fw2 Lw' F2 B Dw'"), 5)
  assert.equal(lines(five.states[0], 5, 'U'), 1)
  assert.equal(broken(five, 5), 0)
  // The middle one and others.
  for (const [n, moves, made] of [[7, "Rw' Uw Fw2", 4], [7, "3Rw' U Rw2 Uw2 Fw", 3]]) {
    const start = cube(n, moves), plan = centers(start, n)
    if (lines(start, n, 'U') >= made) assert.equal(broken(plan, n), 0, moves)
  }
  // Credit a line at the end of its lesson, not when another turn
  // accidentally forms a line that belongs to a later bar.
  for (const n of [5, 7]) {
    const random = generator(73)
    for (let k = 0; k < 12; k++) {
      const plan = centers(turnBig(solved(n), ...randomTurns(n, 60, random)), n)
      assert.equal(broken(plan, n), 0)
    }
  }
})

test('a nearly solved cube takes only the turns it needs', () => {
  for (const [n, moves, most] of [[5, "Uw2 Lw U2", 3], [7, "Rw' U Rw", 3], [7, "Rw U Rw'", 3], [5, "Rw' U Rw", 3]]) {
    const start = cube(n, moves), { moves: way, result, states, steps } = centers(start, n)
    assert.ok(layerTurns(way).length <= most, moves + ': ' + way)
    assert.ok(way.every(m => !/[DB]|Fw/.test(m)), 'only easy turns')
    assert.equal(whole(result).includes('U'), true)
    assert.equal(whole(result).length, 6)
    way.forEach((move, i) => move && assert.equal(states[i + 1], turnBig(states[i], move)))
    steps.forEach((s, i) => assert.ok(s.focus.length && s.focus.every(slot => states[i][slot] === (s.color ?? s.center))))
  }
  // Any few easy turns can be taken back.
  for (const n of [5, 7]) {
    const random = generator(11), easy = ['R', 'L', 'Rw', 'Lw', 'U', 'Uw', 'F', '3Uw'].flatMap(b => ['', "'", '2'].map(t => b + t))
    for (let k = 0; k < 12; k++) {
      const mix = Array.from({ length: 1 + k % 4 }, () => easy[Math.floor(random() * easy.length)])
      const { moves } = centers(turnBig(solved(n), ...mix), n)
      assert.ok(layerTurns(moves).length <= mix.length + 1, `${n}: ${mix} takes ${moves}`)
    }
  }
})

test('two sides left are solved as a pair, and every turn has something marked to do', () => {
  const pairs = ["z' Rw U Rw' z", "z' Rw U2 Rw' z"], slices = ['Uw', 'Rw', 'Uw2 Rw2', "Rw U Rw'", 'Lw2', "Uw F Uw'"]
  for (const n of [5, 7]) for (const moves of [...pairs, ...slices]) {
    const { steps, states } = centers(cube(n, moves), n)
    if (pairs.includes(moves)) {
      assert.ok(steps.every(s => s.partner), 'the last two')
      assert.ok(states.every(s => /^(UD|DU)$/.test(['R', 'L'].map(f => s['URFDLB'.indexOf(f) * n * n + (n * n >> 1)]).join(''))), 'white and yellow stay on the ends')
    }
    for (const [i, s] of steps.entries()) if (s.goal !== 'grip') {
      assert.ok(s.target.length, `${n} ${moves}: step ${i} has a place to go`)
      const side = Math.floor(s.focus[0] / n / n)
      assert.ok(s.focus.length < (n - 2) ** 2 - 1 || s.focus.some(slot => Math.floor(slot / n / n) !== side), 'not a whole side that is done')
    }
  }
})

test('a round that finishes no middle line does not promise one', () => {
  const start = cube(7, "z' Rw U Rw' 4Rw U' 4Rw' Rw' F2 Rw 4Rw' F 4Rw F 3Rw' F' 3Rw 3Rw U2 3Rw' 3Rw' F' 3Rw z")
  const full = (state, color) => { // sides of this color with a line through the middle
    const side = [...'URFDLB'].findIndex((_, f) => state[f * 49 + 24] === color) * 49 + 24
    return [1, 7].some(d => [-2, -1, 1, 2].every(k => state[side + k * d] === color))
  }
  let ready = 0, middle = 0
  for (const start7 of [start, ...Array.from({ length: 12 }, (_, k) => turnBig(solved(7), ...randomTurns(7, 60, generator(90 + k))))]) {
    const plan = centers(start7, 7)
    plan.steps.forEach((s, i) => {
      if (s.goal !== 'find' || !['middle', 'ready'].includes(s.kind) || s.lastRound) return
      const { title, text } = findWords(plan, i, s), color = s.color ?? s.center
      if (s.kind === 'ready') {
        ready++
        assert.doesNotMatch(title, /middle/)
        assert.match(text, /only gets both sides ready/)
        return
      }
      middle++
      assert.match(title, /middle line/)
      const end = plan.steps.findIndex((next, j) => j > i && next.lined)
      assert.ok(full(plan.states[end + 1], color), 'that line is there now')
    })
  }
  assert.equal(centers(start, 7).steps[0].kind, 'ready')
  assert.ok(ready && middle > 10)
})

test('the last trick speaks of a group when more than one layer is open', () => {
  const start = turnBig(readFileSync(new URL('./fixtures/big/7/state.txt', import.meta.url), 'utf8').trim(), ...randomTurns(7, 50, generator(777)))
  let groups = 0, singles = 0
  for (const cube7 of [start, ...Array.from({ length: 12 }, (_, k) => turnBig(solved(7), ...randomTurns(7, 60, generator(90 + k))))]) {
    const plan = centers(cube7, 7)
    plan.steps.forEach((s, i) => {
      if (s.trick !== 2) return
      // Which layers are over while the side turns.
      let from = i
      while (plan.steps[from - 1].trick === 1) from--
      const open = plan.moves.slice(from, i), words = centerWords(plan, i, s)
      open.length > 1 ? singles++ : groups++
      assert.match(words, open.length > 1 ? /while the layer is over/ : /while the layers are over/, open.join(' '))
      const back = plan.steps.findIndex((next, j) => j > i && next.trick === 5)
      assert.match(centerWords(plan, back, plan.steps[back]), open.length > 1 ? /first layer back/ : /first (two|three|four) layers back together/)
    })
  }
  assert.ok(groups && singles, `${groups} groups, ${singles} single layers`)
})

test('white is only called done when it is', () => {
  for (const moves of ["Rw' U Rw", "Uw2 Lw U2", "Rw U2 Rw'"]) for (const grip of ['', 'x', 'z', 'y']) {
    const start = turnBig(cube(5, moves), ...grip ? [grip] : [])
    const plan = centers(start, 5)
    assert.equal(/white center is done/.test(holdWords(plan).text), whole(plan.states[0]).includes('U') && plan.hold[0] !== 'U')
    assert.ok(whole(plan.states[plan.white]).includes('U'), 'the address of the end of white')
  }
  // The two centers of the review, with the last one of them on top.
  const text = holdWords({ states: [turnBig(cube(5, "Rw' U Rw"), 'x')] }).text
  assert.doesNotMatch(text, /white center is done/)
  const random = generator(5)
  for (let k = 0; k < 12; k++) {
    const { states, white } = centers(turnBig(solved(5), ...randomTurns(5, 3 + k % 40, random)), 5)
    assert.ok(whole(states[white]).includes('U'), 'cube ' + k)
  }
})

test('a Find screen never comes before turning the whole cube', () => {
  const list = [cube(7, "3Bw 3Dw2 3Lw' 3Uw2 3Lw")], random = generator(73)
  for (let k = 0; k < 12; k++) list.push(turnBig(solved(7), ...randomTurns(7, 60, random)), turnBig(solved(5), ...randomTurns(5, 60, random)))
  let turned = 0
  for (const start of list) {
    const { steps, states } = centers(start, Math.sqrt(start.length / 6))
    steps.forEach((step, i) => {
      if (step.goal !== 'find') return
      assert.notEqual(steps[i + 1].goal, 'grip')
      if (steps[i - 1]?.goal === 'grip') turned++
      assert.ok(step.focus.every(s => states[i][s] === (step.color ?? step.center)), 'marks its pieces in the new hold')
    })
  }
  assert.ok(turned > 5)
})

test('an address from another version opens the first step', () => {
  for (const n of [5, 7]) {
    const start = turnBig(solved(n), ...randomTurns(n, 40, generator(3))), plan = centers(start, n), { hold } = plan
    const open = path => cubeOf(path.split('/'), n) === start ? stepIn(path.split('/'), plan) : undefined
    for (const index of [-1, 0, 7, plan.moves.length]) assert.equal(open(address(plan, stepName(plan, index))), index)
    assert.equal(open(address(plan, 'done')), plan.white)
    // Also if the cube was held in another way then.
    for (const old of [`${hold}/${start}/7`, `RB/${start}/7`, `${hold}/${start}/done`, `${hold}/${start}/900`, `${hold}/${start}/v1/7`, `RB/${start}/v99/7`])
      assert.equal(open(old), -1, old)
    for (const wrong of [`${hold}/${start}`, `${hold}/${start}/nonsense`, `${hold}/${start}/${PLAN}/900`, `${hold}/${start}/${PLAN}/07`, `RB/${start}/x/7`, `${hold}/${start.slice(1)}/7`])
      assert.equal(open(wrong), undefined, wrong)
  }
})

test('the same address gives the same instructions after another cube', () => {
  for (const n of [5, 7]) {
    const start = turnBig(solved(n), ...randomTurns(n, 60, generator(42)))
    const plan = centers(start, n)
    centers(turnBig(start, 'Rw', 'F'), n)
    assert.deepEqual(centers(start, n), plan)
  }
})

test('replan after a turn in the middle of a lesson, even with opposite sides left', () => {
  for (const n of [5, 7]) {
    const state = turnBig(solved(n), ...randomTurns(n, 60, generator(81)))
    const { states, steps, white } = centers(state, n)
    const own = [states[white], turnBig(states[steps.findIndex(s => s.front && s.goal === 'turn')], 'F'),
      turnBig(solved(n), 'Rw2', 'U', 'Rw2', 'Fw2', 'U', 'Fw2'),
      turnBig(solved(n), 'Uw2', 'R', 'Uw2', 'Fw2', 'R', 'Fw2')]
    for (const start of own) {
      const plan = centers(start, n)
      const done = whole(plan.result)
      assert.ok(done.length >= (n === 5 ? 6 : 4))
      assert.ok(done.includes('U') && done.includes('D'))
      if (whole(start).includes('U')) assert.equal(plan.white, 0)
    }
  }
})
