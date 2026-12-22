import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runnerImport } from 'vite'
import { camera, faces, see } from './cube-view.mjs'

const load = async file => (await runnerImport('./src/' + file + '.ts', { configFile: false })).module
const { BigFollow } = await load('learn/big-follow')
const { lineTurns } = await load('learn/big-visibility')
const { turnBig } = await load('big-moves')
const { defaultPalette } = await load('palette')
const paints = Object.fromEntries([...faces].map((f, i) => [f, defaultPalette[i]]))

for (const n of [5, 7]) {
  const state = (await readFile(new URL(`./fixtures/big/${n}/state.txt`, import.meta.url), 'utf8')).trim()
  const screen = { state, hold: 'UF', move: 'Rw', nextMoves: ['Fw'], phase: 'turn' }
  const cam = camera({ U: 1, F: 2 }, Math.PI)
  const frame = (state, face = 'U', turns = 0) => see(cam, state, face, paints, { turns, outer: n === 7 ? 1.5 : 1 })
  const read = (coach, full, start = 0) => {
    let decision
    for (let at = start; at <= start + 400; at += 100) {
      decision = coach.read({ at, full })
      if (decision.advance) return decision
    }
    return decision
  }

  test(`${n}x${n} hold uses grid orientation, including a rolled detection and a single front`, () => {
    const coach = () => new BigFollow({ state, hold: 'UF', phase: 'grasp' })
    for (const face of 'UF') {
      const grid = frame(state, face, 3)
      assert.equal(read(coach(), [grid]).advance, 1)
      grid.points.reverse()
      assert.equal(read(coach(), [grid]).advance, undefined)
    }
    assert.equal(read(coach(), [frame(state, 'B')]).advance, undefined)
    assert.equal(read(coach(), [frame(state), frame(state, 'F')]).advance, 1)
  })

  test(`${n}x${n} refuses all other single turns and a lone false match`, () => {
    const after = turnBig(state, screen.move)
    const coach = new BigFollow(screen, defaultPalette)
    assert.equal(coach.read({ at: 0, full: [frame(after)] }).advance, undefined)
    assert.equal(read(coach, [frame(state)], 100).advance, undefined)
    let at = 600
    for (const move of lineTurns(n)) {
      if (move === screen.move) continue
      for (const f of 'UF') {
        const result = read(coach, [frame(turnBig(state, move), f)], at)
        assert.equal(result.advance, undefined, move + ' on ' + f)
        at += 500
      }
    }
    const good = frame(after, 'U', 2)
    good.colors[0] = [0, 0, 0]
    assert.equal(read(coach, [good], at).advance, 1)
  })

  test(`${n}x${n} skips ahead only when both turns are visible`, () => {
    const after = turnBig(state, 'Rw', 'Fw')
    assert.equal(read(new BigFollow(screen), [frame(after)]).advance, 2)
    assert.equal(read(new BigFollow(screen), [frame(after, 'F')]).advance, 1)
    const partial = frame(turnBig(state, 'Rw'))
    partial.colors = partial.colors.map((rgb, i) => i % n === n - 1 ? [0, 0, 0] : rgb)
    assert.equal(read(new BigFollow(screen), [partial]).advance, undefined, 'a hidden outer strip could be 2R')
    const hidden = new BigFollow({ ...screen, move: 'U' })
    assert.deepEqual(read(hidden, [frame(turnBig(state, 'U'))]), { status: 'show', show: 'F' })
  })
}
