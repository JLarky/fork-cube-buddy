import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runnerImport } from 'vite'

const load = async (file) => (await runnerImport(file, { configFile: false })).module
const { gradeBig } = await load('./src/big-grade.ts')
const { turnBig } = await load('./src/big-moves.ts')
const faces = 'URFDLB'
const scan = 'BBBRBBBRRRRBBBRRRBFUBBBUUFLLBBUUBDRUUUBULLUUUBULLFFDFULLFFDUUBBBBURUDDDDURDDDDFLRFFFFRDRRRRFRDRRRRRRRLRDDFFDDRDDFLRDLLLURBFDBRLLLFFLLFFFFBDDBBDBUUURRFRLLLBBBUUUUBDRLDLLDDFDBFFRRDLBDDLLRLBDDFFLLBDDLFFDDFFLFFRLLLUUBLLLLUUBLFBBDDDUBBUDUFLRLUDUFLRLUUUUURDDUUUURDDFFFRRFFFFLBDFFUUDRUBBBBLLFRRBBLUFRR'

test('a scanned 7x7', () => {
  const { grade, neighbors, edges, centers } = gradeBig(scan, 7)
  assert.deepEqual([grade, neighbors, edges, centers], ['poor', 209, 9, 34])
})

for (const n of [5, 7]) {
  const solved = [...faces].map((f) => f.repeat(n * n)).join('')
  const grade = (state) => gradeBig(state, n).grade
  let seed = 42
  const pick = (items) => {
    seed = (seed * 16807) % 2147483647
    return items[Math.floor((seed / 2147483647) * items.length)]
  }
  function scramble() {
    let state = solved, f = '', short = ''
    for (let j = 1; j <= 100; j++) {
      f = pick(faces.replace(f, ''))
      const move = pick(n === 5 ? [f, f + 'w'] : [f, f + 'w', '3' + f + 'w'])
      state = turnBig(state, move + pick(['', "'", '2']))
      if (j === 5) short = state
    }
    return { short, state }
  }
  const mixes = Array.from({ length: 100 }, scramble)

  test(`${n}x${n} after short and long scrambles`, () => {
    assert.equal(grade(solved), 'solved')
    assert.ok(mixes.filter(({ short }) => grade(short) === 'near').length >= 80)
    assert.ok(mixes.filter(({ state }) => grade(state) === 'well').length >= 90)
  })

  test(`${n}x${n} orderly patterns`, () => {
    const checker = [...solved].map((c, i) =>
      (i % (n * n)) % 2 ? faces[(faces.indexOf(c) + 3) % 6] : c).join('')
    const pattern = (outside, inside) => [...solved].map((c, i) =>
      rim(i % n) || rim(Math.floor(i / n) % n) ? outside[i] : inside[i]).join('')
    const rim = (x) => x === 0 || x === n - 1
    const centers = pattern(mixes[0].state, solved)
    const edges = pattern([...solved].map((c, i) =>
      rim(i % n) && rim(Math.floor(i / n) % n) ? c : faces[(faces.indexOf(c) + 1) % 6]).join(''), checker)
    assert.equal(gradeBig(edges, n).edges, 12 * (n - 3))
    assert.equal(gradeBig(centers, n).centers, 6 * ((n - 2) ** 2 - 1))
    for (const state of [centers, edges, checker]) assert.equal(grade(state), 'poor')
  })
}
