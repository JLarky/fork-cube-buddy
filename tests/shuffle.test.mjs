import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runnerImport } from 'vite'
import { striped } from './cube-view.mjs'

// Mixing a cube: the turns, where they lead, and what they are called.
globalThis.localStorage = { language: 'en' }
globalThis.document = { createElementNS: () => ({ setAttribute() {}, append() {}, appendChild() {} }) }
const load = async (file) => (await runnerImport(file, { configFile: false })).module
const { shuffleBig, randomTurns, grade3, limits3 } = await load('./src/shuffle.ts')
const { gradeBig, shortfall } = await load('./src/big-grade.ts')
const { traceBig } = await load('./src/big-moves.ts')
const { phrase } = await load('./src/lines.ts')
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
        const turns = moves.split(' ')
        assert.equal(turns.length, count)
        assert.equal(traceBig(start, turns).at(-1), target)
        assert.equal(gradeBig(target, n).grade, 'well')
      }
  })

test('a shuffle is as mixed as a typical random cube, not just within the limit', () => {
  for (const [n, neighbors] of [[5, 41], [7, 85]]) {
    const solved = [...faces].map((f) => f.repeat(n * n)).join('')
    const stripes = n === 7 ? striped : traceBig(solved, ['Rw2', 'R2', 'Lw2', 'L2']).at(-1)
    for (const start of [solved, stripes]) {
      const all = Array.from({ length: 30 }, () => shuffleBig(start, n, random).target)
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
