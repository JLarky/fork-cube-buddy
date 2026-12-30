import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runnerImport } from 'vite'
import { camera, see, striped } from './cube-view.mjs'

// Mixing a cube: the turns, where they lead, and what they are called.
globalThis.localStorage = { language: 'en' }
globalThis.document = { createElementNS: () => ({ setAttribute() {}, append() {}, appendChild() {} }) }
const load = async (file) => (await runnerImport(file, { configFile: false })).module
const { easyTurns, shuffleBig, layersOnly, randomTurns, grade3, limits3 } = await load('./src/shuffle.ts')
const { gradeBig, shortfall } = await load('./src/big-grade.ts')
const { traceBig, turnBig, inverseOf } = await load('./src/big-moves.ts')
const { phrase } = await load('./src/lines.ts')
const { afterHold, complementary, fixed, rotated, rotation, rotations, turnFixed, wide } = await load('./src/shuffle-hold.ts')
const { byCenter, local } = await load('./src/learn/method.ts')
const { inHold } = await load('./src/learn/in-hold.ts')
const { holdOf } = await load('./src/learn/big-visibility.ts')

const faces = 'URFDLB'

let seed = 7
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
const face = (move) => move.match(/[URFDLB]/)[0]
const axis = (move) => faces.indexOf(face(move)) % 3

for (const [n, count] of [[5, 30], [7, 50]])
  test(`a ${n}x${n} shuffle leads from the scanned cube to a well-mixed one`, async () => {
    const solved = [...faces].map((f) => f.repeat(n * n)).join('')
    const fixture = (await readFile(new URL(`./fixtures/big/${n}/state.txt`, import.meta.url), 'utf8')).trim()
    for (const start of [solved, traceBig(solved, ['R', 'Uw']).at(-1), fixture])
      for (let i = 0; i < 5; i++) {
        const { moves, target } = shuffleBig(start, n, random)
        const turns = layersOnly(moves.split(' '))
        assert.equal(turns.length, count)
        assert.equal(traceBig(start, turns.map(m => fixed(n, m))).at(-1), target)
        assert.equal(gradeBig(target, n).grade, 'well')
      }
  })

test('a shuffle is as mixed as a typical random cube, not just within the limit', () => {
  for (const [n, neighbors] of [[5, 41], [7, 85]]) {
    const solved = [...faces].map((f) => f.repeat(n * n)).join('')
    const stripes = n === 7 ? striped : traceBig(solved, ['Rw2', 'R2', 'Lw2', 'L2']).at(-1)
    for (const start of [solved, stripes]) {
      const all = Array.from({ length: 30 }, () => shuffleBig(start, n, random, 'UF', Infinity).target) // however slow this machine is
      assert.ok(all.filter((s) => shortfall(s, n) === 0).length >= 27)
      assert.ok(all.reduce((sum, s) => sum + gradeBig(s, n).neighbors, 0) / all.length <= neighbors)
    }
  }
})

test('no turn is wasted, and each size has its layers', () => {
  for (const [n, kinds] of [[3, ['']], [5, ['', 'w']], [7, ['', '3w', 'w']]]) {
    const turns = randomTurns(n, 3000, random)
    turns.forEach((move, i) => {
      if (i) assert.notEqual(face(move), face(turns[i - 1]))
      if (i > 1 && face(move) === face(turns[i - 2])) assert.notEqual(axis(move), axis(turns[i - 1]))
    })
    assert.deepEqual([...new Set(turns.map((m) => m.replace(/[URFDLB'2]/g, '')))].sort(), kinds)
  }
})

test('3x3 Learn shuffles turn every axis and at least five faces, ending yellow up', () => {
  for (const holdStart of ['DF', 'DR', 'DB', 'DL']) {
    for (let sample = 0; sample < 60; sample++) {
      let hold = holdStart
      const turns = easyTurns(3, 24, hold, random)
      const axes = [0, 0, 0]
      const turned = new Set()
      let rotationsSeen = 0
      let blockLength = 0
      for (const move of turns) {
        if (rotation(move)) {
          assert.equal(blockLength, 8)
          rotationsSeen++
          blockLength = 0
          hold = rotated(hold, move)
          continue
        }
        assert.match(move, /^[URL]['2]?$/)
        const canonical = byCenter(hold, move)
        const f = face(canonical)
        axes[axis(canonical)]++
        turned.add(f)
        hold = afterHold(3, hold, move)
        blockLength++
      }
      assert.equal(blockLength, 8)
      assert.equal(rotationsSeen, 2)
      assert.ok(axes.every(count => count >= 4), `axis turns: ${axes}`)
      assert.ok(turned.size >= 5, `turned faces: ${[...turned]}`)
      assert.equal(hold[0], 'D')
    }
  }
})

test('the 3x3 grades', () => {
  assert.equal(grade3(0), 'solved')
  assert.equal(grade3(1), 'barely')
  assert.equal(grade3(limits3.barely), 'barely')
  assert.equal(grade3(limits3.barely + 1), 'partly')
  assert.equal(grade3(limits3.well - 1), 'partly')
  assert.equal(grade3(limits3.well), 'well')
})

test('three-layer turns say so', () => {
  assert.deepEqual(phrase("3Rw'"), ['Turn the right three layers down.', 'Dreh die rechten drei Ebenen nach unten.'])
  assert.deepEqual(phrase('3Uw2'), ['Slide the top three rows to the left, twice.', 'Dreh die oberen drei Reihen zweimal nach links.'])
  assert.deepEqual(phrase('Bw'), ['Move the top of the back two layers to the left.', 'Dreh die hinteren zwei Ebenen oben nach links.'])
  for (const f of faces)
    for (const tail of ['', "'", '2']) {
      const [en, de] = phrase(`3${f}w${tail}`)
      assert.match(en, /three (rows|layers)/)
      assert.match(de, /drei (Reihen|Ebenen)/)
    }
})

test('whole turns agree with the physical cube from every hold', () => {
  const state = [...faces].map(f => f.repeat(9)).join('')
  for (const up of faces) for (const front of faces) {
    if (axis(up) === axis(front)) continue
    const hold = up + front
    for (const move of rotations)
      assert.equal(inHold(state, rotated(hold, move)), turnBig(inHold(state, hold), move))
  }
})

for (const [n, count, grips] of [[3, 24, 2], [5, 30, 0], [7, 50, 0]])
  test(`${n}x${n} turns fit the hands in every block and regrips stay evenly spaced`, () => {
    const seen = new Set()
    for (let i = 0; i < 40; i++) {
      let hold = 'RB', last = '', length = 0
      const blocks = []
      for (const move of easyTurns(n, count, hold, random)) {
        if (rotation(move)) {
          hold = rotated(hold, move)
          blocks.push(length)
          length = 0
          continue
        }
        const shown = move.replace(/['2]$/, '')
        seen.add(shown)
        const canonical = byCenter(hold, move)
        assert.notEqual(axis(canonical), last)
        last = axis(canonical)
        hold = afterHold(n, hold, move)
        length++
      }
      blocks.push(length)
      assert.equal(blocks.length, grips + 1)
      assert.ok(blocks.every(k => k > 0 && Math.abs(k - count / blocks.length) < 1))
      if (n === 3) assert.equal(hold[0], 'D')
    }
    assert.deepEqual(seen, new Set(['U', 'R', 'L', ...(n > 3 ? ['Uw', 'Rw', 'Lw', '3Uw', '3Rw', '4Uw', '4Rw'] : []), ...(n === 7 ? ['5Uw', '5Rw', '6Uw', '6Rw'] : [])]))
  })

test('planning from solved fits the phone budget on average', () => {
  for (const n of [5, 7]) {
    const solved = [...faces].map(f => f.repeat(n * n)).join('')
    const start = performance.now()
    for (let i = 0; i < 10; i++) shuffleBig(solved, n, random)
    assert.ok((performance.now() - start) / 10 < 200)
  }
})

const { BigFollow } = await load('./src/learn/big-follow.ts')
const { defaultPalette } = await load('./src/palette.ts')
const paints = Object.fromEntries([...faces].map((f, i) => [f, defaultPalette[i]]))

// The camera is across the table. A forward tilt puts the learner's top
// in front of its outline and the learner's back underneath it.
const boxAcross = (held, tilted = false) => turnBig(held, 'y2', ...tilted ? ["x'"] : [])

for (const n of [5, 7]) {
  test(`Live names the wide extra turn in the ${n}x${n} hold it sees`, async () => {
    const state = (await readFile(new URL(`./fixtures/big/${n}/state.txt`, import.meta.url), 'utf8')).trim()
    let wideSeen = 0, narrowSeen = 0, undecided = 0
    for (const [axis, sides] of ['RL', 'UD', 'FB'].entries()) {
      const move = ['U2', 'F2', 'R2'][axis], after = turnBig(state, move)
      for (const face of sides) for (let width = 1; width < n; width++) for (const suffix of ['', "'", '2']) {
        const extra = wide(face, width) + suffix
        const other = complementary(n, extra), held = turnBig(after, extra)
        for (const tilted of [false, true]) {
          const coach = new BigFollow({ state, hold: 'UF', move, phase: 'turn', shuffle: true })
          const box = boxAcross(held, tilted)
          const possible = [holdOf(held), rotated(holdOf(held), tilted ? 'x' : "x'")]
          const ambiguous = possible.includes(holdOf(turnBig(after, other)))
          const wanted = ambiguous ? fixed(n, extra) : extra
          let decision
          for (let at = 0; at <= 2700; at += 100) {
            decision = coach.read({ at, box, opposite: true, full: [] })
            if (decision.slip) break
            assert.equal(decision.advance, undefined, extra)
          }
          assert.deepEqual(decision.slip, { kind: 'after', move: wanted }, `${extra}, tilted: ${tilted}`)
          if (ambiguous) undecided++
          else if (width > n / 2) wideSeen++
          else narrowSeen++
        }
      }
    }
    assert.equal(wideSeen, n === 5 ? 64 : 96)
    assert.equal(narrowSeen, wideSeen)
    assert.equal(undecided, n === 5 ? 16 : 24)
  })
}

for (const n of [5, 7]) {
  test(`${n}x${n} middle-slice corrections follow the physical hold`, () => {
    const state = turnBig([...faces].map(f => f.repeat(n * n)).join(''), 'U', 'Rw', "F'")
    for (const hold of ['UF', 'RB']) for (const face of faces) for (const tail of ['', "'", '2']) {
      const shown = (n + 1) / 2 + face + tail
      const physical = turnBig(inHold(state, hold), shown)
      const nextHold = afterHold(n, hold, shown)
      assert.equal(nextHold, holdOf(physical), `${hold} ${shown}`)
      const canonical = turnFixed(state, byCenter(hold, shown))
      assert.equal(holdOf(canonical), 'UF')
      assert.equal(inHold(canonical, nextHold), physical)
      const undo = inverseOf(shown)
      assert.equal(afterHold(n, nextHold, undo), hold)
      assert.equal(turnFixed(canonical, byCenter(nextHold, undo)), state)
    }
  })

  test(`Live distinguishes neighboring widths and names both slips on ${n}x${n}`, async () => {
    const state = (await readFile(new URL(`./fixtures/big/${n}/state.txt`, import.meta.url), 'utf8')).trim()
    const cam = camera({ U: 1, B: 2 }, Math.PI)
    for (const side of 'UR') for (let k = 2; k < n; k++) {
      const wide = w => (w > 2 ? w : '') + side + (w > 1 ? 'w' : '')
      const move = wide(k)
      for (const width of [k - 1, k, k + 1].filter(w => w < n)) {
        const coach = new BigFollow({ state, hold: 'UF', move, phase: 'turn' })
        const after = turnBig(state, wide(width))
        const full = ['B', 'U'].map(f => see(cam, after, f, paints, { outer: n === 7 ? 1.5 : 1 }))
        let decision
        for (let at = 0; at <= 1200; at += 100) {
          decision = coach.read({ at, full })
          if (decision.advance || decision.slip) break
        }
        if (width === k) assert.equal(decision.advance, 1, move)
        else assert.deepEqual(decision.slip, { move: wide(width), kind: width < k ? 'fewer' : 'more' }, move + ' vs ' + wide(width))
      }
    }
  })

  test(`each ${n}x${n} step agrees with physically moving the cube, including centers`, async () => {
    const start = (await readFile(new URL(`./fixtures/big/${n}/state.txt`, import.meta.url), 'utf8')).trim()
    let hold = 'RB', state = start, held = inHold(start, hold)
    const { moves, target } = shuffleBig(start, n, random, hold)
    for (const move of moves.split(' ')) {
      const shown = local(hold, move)
      assert.match(shown, /^[1-6]?[URL]w?['2]?$/)
      held = turnBig(held, shown)
      state = turnBig(state, fixed(n, move))
      hold = afterHold(n, hold, shown)
      assert.equal(inHold(state, hold), held, shown)
    }
    assert.equal(state, target)
  })
}
