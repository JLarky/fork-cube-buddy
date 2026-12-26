import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runnerImport } from 'vite'
import { camera, faces, see } from './cube-view.mjs'

const load = async (file) => (await runnerImport('./src/' + file + '.ts', { configFile: false })).module
const { BigFollow } = await load('learn/big-follow')
const { turnBig } = await load('big-moves')
const { defaultPalette } = await load('palette')
const paints = Object.fromEntries([...faces].map((f, i) => [f, defaultPalette[i]]))

for (const n of [5, 7]) {
  const state = (await readFile(new URL(`./fixtures/big/${n}/state.txt`, import.meta.url), 'utf8')).trim()
  const screen = { state, move: 'U2', phase: 'turn', hold: 'UF', lineTarget: [n + 1] }
  const moves = n === 7 ? ['4Rw', 'U2', "4Rw'"] : ["Rw'", 'F2', 'Rw']
  const target = turnBig(state, ...moves)
  const frame = (s, f) => see(camera({ [f]: 1 }, 0), s, f, paints)
  function lost() {
    const coach = new BigFollow(screen, defaultPalette)
    coach.read({ at: 0, full: [] })
    coach.read({ at: 1000, full: [] })
    coach.read({ at: 4100, full: [] })
    let at = 4200
    return (s, side, motion = false) => {
      const full = side ? [frame(s, side)] : []
      let result
      for (let i = 0; i < 400; i++) {
        result = coach.read({ at: (at += 100), full, motion: motion && !i })
        if (result.advance || result.own || result.unknown || (i >= 1 && result.status === 'lost' && result.show)) break
      }
      return result
    }
  }
  test(`${n}x${n} collects separate views, asks by color, and recovers a trick`, () => {
    const show = lost()
    const first = show(target, 'U')
    assert.equal(first.own, undefined)
    assert.ok(first.show && first.show !== target[(n * n) >> 1])
    const second = show(target, 'F')
    assert.equal(second.own, undefined)
    assert.ok(second.show)
    assert.equal(show(target, 'R').own?.state, target)
  })
  test(`${n}x${n} discards sides on motion and on a changed pattern`, () => {
    for (const motion of [true, false]) {
      const show = lost()
      show(target, 'U')
      show(target, 'F')
      const changed = turnBig(target, 'B', 'R', 'Fw')
      const result = show(changed, 'U', motion)
      assert.equal(result.own, undefined)
      assert.equal(result.unknown, undefined)
      assert.equal(show(changed, 'R').own, undefined)
    }
  })
  test(`${n}x${n} unknown sequence asks for a scan`, () => {
    const show = lost(),
      other = turnBig(state, 'Fw', 'U', 'Bw2', 'Dw', "L'", 'F2')
    show(other, 'F')
    show(other, 'R')
    assert.equal(show(other, 'U').unknown, true)
  })
  test(`${n}x${n} planned turn still advances normally`, () => {
    const coach = new BigFollow(screen, defaultPalette)
    const full = [frame(turnBig(state, 'U2'), 'F')]
    const result = [0, 100, 200].map((at) => coach.read({ at, full }))
    assert.equal(result.at(-1).advance, 1)
  })
}
