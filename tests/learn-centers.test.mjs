import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runnerImport } from 'vite'

globalThis.localStorage = { language: 'en' }
const load = async file => (await runnerImport('./src/' + file + '.ts', { configFile: false })).module
const { centers, whole } = await load('learn/centers')
const { randomTurns } = await load('shuffle')
const { turnBig, parse } = await load('big-moves')
const { goes, regrip } = await load('learn/grips')
const faces = 'URFDLB'
const plain = n => [...faces].map(f => f.repeat(n * n)).join('')
const generator = seed => () => (seed = (seed * 48271) % 2147483647) / 2147483647
const adjacent = (n, a, b) => [1, n].includes(Math.abs(a - b))

// Follow the stickers the learner was asked to find, including the inside
// turns of a trick. A join must be visible before and after the move.
function check(start, n) {
  const plan = centers(start, n)
  const { steps, states, moves, result, white } = plan
  const count = n * n, face = s => Math.floor(s / count)
  const at = (state, f) => state[f * count + (count >> 1)]
  assert.equal(steps.length, moves.length)
  assert.equal(states.length, moves.length + 1)
  assert.equal(states[0], turnBig(start, ...regrip(start, ...plan.hold)))
  assert.equal(result, turnBig(states.at(-1), ...regrip(states.at(-1), 'U', 'F')))
  assert.equal(whole(result).length, 6)
  assert.ok(whole(states[white]).includes('U'))
  let done, last, pieces, inserted, ends = false
  const order = []
  for (const [i, step] of steps.entries()) {
    const before = states[i], after = states[i + 1], move = moves[i]
    const { center, partner, front, focus, goal } = step
    const why = n + 'x' + n + ' step ' + i + ' ' + move + ' on ' + start
    assert.ok(focus.length && focus.every(s => before[s] === (step.color ?? center)), why)
    if (center !== order.at(-1)) {
      done = [...whole(before)]
      order.push(center)
    }
    if (!move) {
      assert.equal(goal, 'find')
      assert.equal(before, after)
      assert.ok(steps[i + 1].first)
      assert.notEqual(steps[i + 1].goal, 'grip')
      if (!partner) {
        assert.equal(step.parts, n - 2)
        assert.equal(focus.length, n - 2 - Number(step.middle))
      }
      continue
    }
    assert.equal(turnBig(before, ...move.split(' ')), after, why)
    if (goal === 'grip') {
      assert.notEqual(steps[i - 1]?.goal, 'grip')
      assert.match(move, /^[xyz]['2]?( [xyz]['2]?)?$/)
      if (ends) assert.match(move, /^x['2]?$/)
      if (!step.turn) assert.equal(at(after, front ? 2 : 0), center)
    } else {
      assert.match(move, /^(?:[RLFU]|[3-6]?[RLU]w)['2]?$/)
      assert.ok(parse(move, n).depths.length < n)
      assert.notEqual(move.replace(/['2]$/, ''), last, why)
    }
    last = move.replace(/['2]$/, '')
    if (front || partner) ends = true
    if (ends) {
      assert.ok('UD'.includes(at(after, 1)))
      assert.ok('UD'.includes(at(after, 4)))
    }
    if (partner) {
      assert.ok(step.parts <= (n === 5 ? 4 : 10))
      if (step.trick) assert.equal(step.kind, 'last')
      // Four layers carry the middles along, until they go back.
      if (!steps[i + 1] || steps[i + 1].first) {
        assert.equal(at(after, 0), center)
        assert.equal(at(after, 2), partner)
      }
    } else if (step.pieces) {
      pieces = step.pieces
      assert.equal(pieces.length, n - 2)
      assert.equal(at(before, front ? 2 : 0), center)
      inserted = false
    }
    if (pieces) {
      const map = goes(n, move), next = pieces.map(s => map[s])
      for (let j = 1; j < pieces.length; j++) for (let k = 0; k < j; k++) {
        if (!adjacent(n, next[j], next[k]) || adjacent(n, pieces[j], pieces[k])) continue
        assert.ok([pieces[j], pieces[k], next[j], next[k]].every(s => face(s) < 3), why)
      }
      const home = front ? 2 : 0
      if (pieces.every((s, j) => face(s) === 2 - home && (!j || Math.abs(s - pieces[j - 1]) === n))
          && next.every(s => face(s) === home)) inserted = true
      pieces = next
      if (step.finished) {
        assert.ok(step.middle || inserted, why)
        assert.ok(next.every(s => face(s) === home && after[s] === center))
        assert.deepEqual(next, step.target)
        pieces = undefined
      }
    }
    if (!steps[i + 1] || steps[i + 1].first) assert.ok(done.every(c => whole(after).includes(c)), why)
  }
  assert.ok(!pieces)
  return order
}

for (const n of [5, 7]) {
  test(n + 'x' + n + ' builds visible lines with the two opposite centers on the ends after yellow', () => {
    const random = generator(73)
    const start = turnBig(plain(n), ...randomTurns(n, n === 5 ? 60 : 100, random))
    const order = check(start, n)
    assert.deepEqual(order.slice(0, 2), ['U', 'D'])
    assert.equal(order.length, 5)
    assert.notEqual(Math.abs(faces.indexOf(order[2]) - faces.indexOf(order[3])), 3)
  })
}

// Saved cubes from the lesson. White is complete, and some lines of
// yellow are already there. No particular move sequence is required.
test('continue with yellow from a partly finished center', () => {
  for (const start of [
    'RDBLUFDDDLBDDLFBDDFDLLURBUBUUFRLFRDFBLFDFRFRFBRLFRFDBBLFDDBDRLFLRBLRLUUBDFDBURLLUUUUUDUUUFLUUURFDLBDDLLLDDFRBRLLRFUFBBLRUBFRRRURFFBRBBRBRBBDUFRFDBUULL',
    'DLRLBLDLFRBDDDUBLLDLUBFDURDBBLRLFRDLBLFDFRFRFBRLFRBUUFFUDDBDRLFDBBDRLUDFDFDLRRLLUUUUUDUUUFLUUURFDLBDFURRRDFRBLLLRFFFBBLDUBFRFUBUFRBRBBRBRBBDUFRFDBUULL',
    'BFBFBFDDDLUDDDLBLLBUUBLRRDFFBDFRFBUBLLRRLBBFBLRRBUBDDUFDDFDDRRFBDFFBLDFLBDDLUURFDUUUUUUUUBBUUUULLRUFDLLLRLBFFBFLRRULLLFDURFRULRLRRFLBRDFRBFDRRDRURBDFB',
  ]) {
    const order = check(start, 5)
    assert.equal(order[0], 'D')
    const { white, hold } = centers(start, 5)
    assert.equal(white, 0)
    assert.equal(hold[0], 'D')
  }
})
