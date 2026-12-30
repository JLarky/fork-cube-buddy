import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runnerImport } from 'vite'

// Mixing a cube: the turns, where they lead, and what they are called.
globalThis.localStorage = { language: 'en' }
const load = async (file) => (await runnerImport(file, { configFile: false })).module
const { easyTurns, shuffleBig, layersOnly } = await load('./src/shuffle.ts')
const { gradeBig } = await load('./src/big-grade.ts')
const { traceBig, turnBig, inverseOf } = await load('./src/big-moves.ts')
const { afterHold, fixed, rotated, rotation, rotations, turnFixed } = await load('./src/shuffle-hold.ts')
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
    for (const start of [solved, traceBig(solved, ['R', 'Uw']).at(-1), fixture]) {
      const { moves, target } = shuffleBig(start, n, random)
      const turns = layersOnly(moves.split(' '))
      assert.equal(turns.length, count)
      assert.equal(traceBig(start, turns.map(m => fixed(n, m))).at(-1), target)
      assert.equal(gradeBig(target, n).grade, 'well')
    }
  })

test('3x3 Learn shuffles turn every axis and at least five faces, ending yellow up', () => {
  for (const holdStart of ['DF', 'DR', 'DB', 'DL']) {
    for (let sample = 0; sample < 3; sample++) {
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
test('whole turns agree with the physical cube from every hold', () => {
  const state = [...faces].map(f => f.repeat(9)).join('')
  for (const up of faces) for (const front of faces) {
    if (axis(up) === axis(front)) continue
    const hold = up + front
    for (const move of rotations)
      assert.equal(inHold(state, rotated(hold, move)), turnBig(inHold(state, hold), move))
  }
})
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
