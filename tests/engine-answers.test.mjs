import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { canonical, hash, load, run, solved, turnBig } from '../scripts/record-engine-answers.mjs'

const fixture = process.env.ENGINE_ANSWERS || 'tests/fixtures/engine/answers.json'
const wasm = process.env.ENGINE_WASM || 'src/engine.wasm'
test('engine recorded answers', { timeout: 90000 }, async () => {
  const expected = JSON.parse(await readFile(fixture, 'utf8'))
  const engine = load(await readFile(wasm))
  const pointer = engine.x.input() >>> 0
  assert.equal(engine.x.input() >>> 0, pointer, 'input pointer changed')
  let index = 0
  const failures = []
  await run(engine, row => {
    const want = expected[index++]
    assert.ok(want, `unexpected ${row.label} seed ${row.seed}`)
    if (row.label !== want.label || row.seed !== want.seed) assert.fail(`${failures.join('\n')}\n${want.label} seed ${want.seed}: expected ${want.answer ?? 'hash ' + want.hash}; got ${row.label} seed ${row.seed}: ${row.answer}`)
    if (want.answer !== undefined) assert.equal(hash(want.answer), want.hash, `corrupt recorded answer for ${want.label} seed ${want.seed}`)
    if (hash(row.answer) === want.hash || hash(canonical(row.answer)) === want.canonical) return
    // Equal-length routes are accepted only when both replay to a solved cube.
    if (row.state && want.answer) {
      const a = JSON.parse(row.answer), b = JSON.parse(want.answer)
      const flat = x => x?.stages?.flatMap(s => s.moves) ?? []
      const n = Math.sqrt(row.state.length / 6)
      const solves = moves => turnBig(row.state, ...moves) === solved(n)
      const shape = x => x?.stages?.map(s => [s.kind, s.moves.length]).join()
      if (a && b && a.more === b.more && a.progress === b.progress && flat(a).length > 0 && shape(a) === shape(b) && solves(flat(a)) && solves(flat(b))) return
    }
    failures.push(`${row.label} seed ${row.seed}\nexpected ${want.answer ?? 'hash ' + want.hash}\nactual ${row.answer}`)
  })
  assert.equal(index, expected.length, 'fixture has unused answers')
  assert.deepEqual(failures, [], failures.join('\n'))
  assert.equal(engine.x.input() >>> 0, pointer, 'input pointer changed after calls')
})
