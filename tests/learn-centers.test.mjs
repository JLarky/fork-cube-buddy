import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runnerImport } from 'vite'

globalThis.localStorage = { language: 'en' }
const load = async file => (await runnerImport('./src/' + file + '.ts', { configFile: false })).module
const { centers, lastTwo } = await load('learn/centers')
const { randomTurns } = await load('shuffle')
const { turnBig } = await load('big-moves')

const faces = 'URFDLB'
const solved = [...faces].map(f => f.repeat(25)).join('')
const inner = [6, 7, 8, 11, 12, 13, 16, 17, 18]
const center = (state, f) => inner.map(s => state[f * 25 + s]).join('')
// Colors of the finished centers.
const whole = state => [...faces].map((_, f) => center(state, f)).filter(c => new Set(c).size === 1).map(c => c[0])
const rows = [[6, 7, 8], [11, 12, 13], [16, 17, 18], [6, 11, 16], [7, 12, 17], [8, 13, 18]]
const lines = (state, color) => Math.max(...[rows.slice(0, 3), rows.slice(3)].map(set =>
  set.filter(row => row.every(s => state[s] === color)).length))
const generator = seed => () => (seed = (seed * 48271) % 2147483647) / 2147483647

// Every promise the lesson makes, for one cube.
// On a nearly solved cube, a turn may finish another center by chance: only the
// ones that were done before this center (`strict`: ever) have to stay whole.
function check(start, name, strict = false) {
  const plan = centers(start, 5)
  const { moves, states, steps, white, result } = plan
  assert.equal(steps.length, moves.length)
  assert.equal(states.length, moves.length + 1)
  let done = whole(states[0])
  const order = []
  let turned = true // the first screen turns the whole cube
  for (let i = 0; i < moves.length; i++) {
    const at = `${name}, step ${i} ${moves[i]}`, step = steps[i]
    const before = states[i], after = states[i + 1]
    if (step.goal === 'find') {
      // Look before every line: all of its pieces, and nothing else.
      assert.equal(moves[i], '')
      assert.equal(after, before)
      assert.ok(step.focus.length && step.focus.every(s => before[s] === step.center), at)
      if (!step.partner) assert.equal(step.focus.length, step.part === 1 ? 2 : 3, at)
      assert.notEqual(steps[i + 1].goal, 'find')
      continue
    }
    assert.equal(after, turnBig(before, ...moves[i].split(' ')), at)
    if (step.goal === 'grip') {
      assert.ok(!turned, at + ' two whole-cube turns in a row')
      turned = true
      assert.ok(moves[i].split(' ').every(m => 'xyz'.includes(m[0])))
      assert.equal(after[12], step.center)
      if (step.turn) assert.match(moves[i], /^y/)
      else order.push(step.center + (step.partner ?? ''))
      if (strict || !step.turn) done = whole(after)
      continue
    }
    turned = false
    if (!order.length) order.push(step.center)
    assert.match(moves[i], /^([RL]w|[RLUFD])['2]?$/, at)
    assert.ok(step.focus.length && step.focus.every(s => before[s] === step.center), at)
    assert.equal(before[12], step.center)
    // Whenever nothing is in the air, everything finished is whole again.
    const last = i + 1 === moves.length || steps[i + 1].first || steps[i + 1].goal === 'grip'
    if (last) {
      const now = whole(after)
      assert.ok(done.every(c => now.includes(c)), at)
      if (!step.partner) {
        // The lines of this center made so far, too.
        assert.ok(lines(after, step.center) >= step.part - (step.finished ? 0 : 1), at + ' broke a line')
      }
      if (strict) done = now
    } else if (step.goal === 'back') assert.equal(steps[i + 1].goal, 'back', at)
    if (step.goal === 'over') assert.ok(['over', 'turn'].includes(steps[i + 1].goal), at)
    if (step.goal === 'turn') assert.equal(steps[i + 1].goal, 'back', at)
    if (step.goal === 'turn' && (step.story === 'stay' || step.story === 'go')) {
      const labels = Array.from({ length: 150 }, (_, j) => String.fromCharCode(j)).join('')
      const inverse = m => m.endsWith('2') ? m : m.endsWith("'") ? m.slice(0, -1) : m + "'"
      const destination = (...ms) => [...turnBig(labels, ...ms.slice().reverse().map(inverse))].map(c => c.charCodeAt(0))
      const current = destination(moves[i])
      const back = []
      for (let j = i + 1; j < moves.length && steps[j].goal === 'back'; j++) back.push(moves[j])
      const returning = destination(...back)
      assert.ok(step.focus.every(s => (returning[current[s]] === current[s]) === (step.story === 'stay')), at + ' incorrect story')
    }
  }
  assert.equal(whole(result).length, 6, name)
  assert.deepEqual([...faces].map((_, f) => result[f * 25 + 12]).join(''), faces)
  return { ...plan, order }
}

const stats = list => {
  const a = list.slice().sort((x, y) => x - y)
  return `mean ${(a.reduce((x, y) => x + y, 0) / a.length).toFixed(1)}, p95 ${a[Math.ceil(a.length * .95) - 1]}, max ${a.at(-1)}`
}

test('all six centers on 1,000 random cubes', t => {
  const random = generator(73)
  const found = {}
  const add = (name, value) => (found[name] ??= []).push(value)
  for (let k = 0; k < 1000; k++) {
    const { moves, steps, white, order } = check(turnBig(solved, ...randomTurns(5, 60, random)), 'cube ' + k, true)
    // White and yellow, two sides, and then two neighbors.
    assert.deepEqual(order.slice(0, 2), ['U', 'D'])
    assert.equal(order.length, 5)
    assert.equal(order[4].length, 2)
    assert.notEqual(Math.abs(faces.indexOf(order[4][0]) - faces.indexOf(order[4][1])), 3)
    assert.equal(white, steps.findIndex(s => s.center === 'D'))
    const grips = steps.filter(s => s.goal === 'grip').length, finds = steps.filter(s => s.goal === 'find').length
    add('all turns', moves.length - grips - finds)
    add('front turns', moves.filter(m => m[0] === 'F').length)
    add('kinds of turns', new Set(moves.filter((m, i) => !['grip', 'find'].includes(steps[i].goal)).map(m => m.replace(/['2]+$/, ''))).size)
    add('screens', moves.length + 2)
    add('whole-cube turns after the first hold', grips)
    add('rounds for the last two', steps.at(-1).parts)
  }
  for (const [name, list] of Object.entries(found)) t.diagnostic(`${name}: ${stats(list)}`)
})

test('cubes with some centers already done', () => {
  const random = generator(5)
  assert.deepEqual(centers(solved, 5).moves, [])
  for (let k = 0; k < 300; k++) check(turnBig(solved, ...randomTurns(5, 1 + k % 8, random)), 'near ' + k)
  // Only two opposite sides are left, or three with two of them opposite.
  for (const mix of [['Rw2', 'U', 'Rw2'], ['Rw2', 'U', 'Rw2', 'Fw2', 'U', 'Fw2'], ['Rw2', 'F', 'Rw2'], ['Uw2', 'R', 'Uw2', 'Fw2', 'R', 'Fw2'], ['Rw', 'U', "Rw'", 'Lw2', 'U', 'Lw2']])
    for (const grip of [[], ['x'], ['y'], ['z']]) check(turnBig(solved, ...grip, ...mix, ...grip.map(m => m + "'")), mix + grip)
})

test('all 4,900 cases of the last two centers', t => {
  const edges = [7, 11, 13, 17, 57, 61, 63, 67], corners = [6, 8, 16, 18, 56, 58, 66, 68]
  const four = list => {
    const sets = []
    for (let bits = 0; bits < 256; bits++) {
      const set = list.filter((_, i) => bits >> i & 1)
      if (set.length === 4) sets.push(set)
    }
    return sets
  }
  const rounds = [], turns = [], twoAndOne = []
  for (const a of four(edges)) for (const b of four(corners)) {
    const tiles = [...solved]
    for (const s of [...edges, ...corners]) tiles[s] = 'F'
    for (const s of [...a, ...b]) tiles[s] = 'U'
    let state = tiles.join('')
    const path = lastTwo(state)
    for (const { moves } of path) {
      state = turnBig(state, ...moves)
      assert.equal(whole(state).filter(c => !'UF'.includes(c)).length, 4)
    }
    assert.equal(whole(state).length, 6)
    const count = path.filter(r => r.moves.length > 1).length
    rounds.push(count)
    turns.push(path.flatMap(r => r.moves).length)
    if (a.filter(s => s > 24).length === 1 && b.filter(s => s > 24).length === 1) twoAndOne.push(count)
  }
  assert.equal(rounds.length, 4900)
  assert.ok(Math.max(...rounds) <= 4)
  t.diagnostic(`rounds: ${stats(rounds)}; turns: ${stats(turns)}; one edge and one corner piece wrong: ${stats(twoAndOne)}`)

  // The owner's way for two and one, held with the second side in front.
  const wrong = turnBig(solved, 'Lw\'', 'U2', 'Lw', 'U', 'Lw\'', 'U2', 'Lw')
  assert.equal(lastTwo(wrong).filter(r => r.moves.length > 1).length, 2)
})
