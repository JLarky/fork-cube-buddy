import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runnerImport } from 'vite'
import { camera, faces, see } from './cube-view.mjs'

const load = async file => (await runnerImport('./src/' + file + '.ts', { configFile: false })).module
const { BigFollow } = await load('learn/big-follow')
const { centerOf } = await load('learn/big-visibility')
const { turnBig } = await load('big-moves')
const { defaultPalette } = await load('palette')
const paints = Object.fromEntries([...faces].map((f, i) => [f, defaultPalette[i]]))

for (const n of [5, 7]) {
  const state = (await readFile(new URL(`./fixtures/big/${n}/state.txt`, import.meta.url), 'utf8')).trim()
  const screen = { state, move: 'U2', nextMoves: ['Rw'], phase: 'turn', hold: 'UF', recover: true }
  const target = turnBig(state, ...(n === 7 ? ['4Rw', 'U2', "4Rw'"] : ["Rw'", 'F2', 'Rw']))
  function follow(over = {}) {
    const coach = new BigFollow({ ...screen, ...over }, defaultPalette)
    let at = 0
    const all = []
    // Shows these sides until Live says something about them, for `time` at most.
    const show = (s, sides, time = 3000, until = () => false) => {
      const cam = sides && camera(Object.fromEntries([...sides].map(f => [f, 1])), 0)
      let read
      for (let t = 0; t < time; t += 100) {
        read = coach.read({ at: at += 100, full: [...sides].map(f => see(cam, s, f, paints)) })
        while (coach.think(1000));
        all.push(read)
        if (read.own || read.advance || until(read)) break
      }
      return read
    }
    return { coach, show, all }
  }
  const asks = read => read.show && read.status === 'lost'
  const place = (s, color) => [...faces].find(f => centerOf(s, f) === color)

  test(`${n}x${n} goes on after a trick of their own: two sides, and one more at most`, () => {
    const { show } = follow()
    show('', '', 1000)
    let read = show(target, 'UF', 3000, asks)
    if (read.show) read = show(target, place(target, read.show), 1500)
    assert.equal(read.own?.state, target)
  })

  test(`${n}x${n} needs nothing more than the planned turns take`, () => {
    const { show, all } = follow()
    show(state, 'UF', 1500)
    assert.equal(show(turnBig(state, 'U2'), 'UF', 1000).advance, 1)
    assert.ok(all.every(r => r.status !== 'lost' && !r.own))
  })

  for (const [name, back, result] of [['the start', state, {}], ['the planned turn', turnBig(state, 'U2'), { advance: 1 }], ['both planned turns', turnBig(state, 'U2', 'Rw'), { advance: 2 }]])
    test(`${n}x${n} returns to the plan at ${name}`, () => {
      const { show } = follow()
      show(target, 'U', 2500, asks)
      show('', '', 1500)
      const read = show(back, 'UF', 2500, r => !result.advance && r.status !== 'lost' && r.status !== 'checking')
      assert.equal(read.own, undefined)
      assert.equal(read.advance, result.advance)
      assert.notEqual(read.status, 'lost')
      if (result.advance) return
      // And from there everything is as before.
      assert.equal(show(turnBig(state, 'U2'), 'UF', 1500).advance, 1)
    })

  test(`${n}x${n} names a single wrong turn as before`, () => {
    const { show } = follow({ move: 'Rw', nextMoves: [] })
    const read = show(turnBig(state, "Rw'"), 'UF', 3000)
    assert.equal(read.status, 'slip')
    assert.equal(show(turnBig(state, 'Rw'), 'UF', 1500).advance, 1)
  })

  test(`${n}x${n} doubts the cube it went on with, and finds the right one`, () => {
    const wrong = turnBig(state, 'F', 'Rw2', 'Dw')
    for (const move of [undefined, 'U2']) {
      const { show } = follow({ state: wrong, phase: move ? 'turn' : 'grasp', move, nextMoves: [], verifying: true, earlier: state })
      let read = show(target, 'UF', 3000, asks)
      if (read.show) read = show(target, place(wrong, read.show), 1500)
      assert.ok(read.own)
      assert.equal(turnBig(state, ...read.own.moves), target)
    }
  })

  test(`${n}x${n} notices later that a rare sequence passed for a turn`, () => {
    // Three inner pieces are out of place, none of them on the top or in front.
    const [a, b] = ['2U2', n === 7 ? '3L' : "2L'"], back = n === 7 ? "3L'" : '2L'
    const wrong = turnBig(state, 'Fw'), now = turnBig(wrong, a, b, a, back)
    for (const phase of ['turn', 'grasp']) {
      const { show, all } = follow({ state: wrong, phase, move: phase === 'turn' ? 'U2' : undefined, nextMoves: [], verifying: true, earlier: state })
      // A front alone would settle the hold.
      for (const sides of ['RB', 'BL', 'LD', 'DB', 'BR']) show(now, sides, 1200)
      assert.ok(all.some(r => r.different && r.status === 'lost'))
      assert.ok(all.every(r => !r.own))
    }
  })
}
