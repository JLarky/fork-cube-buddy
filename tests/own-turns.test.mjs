import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runnerImport } from 'vite'
import { faces, rotate } from './cube-view.mjs'

const load = async file => (await runnerImport('./src/' + file + '.ts', { configFile: false })).module
const { OwnTurns } = await load('learn/own-turns')
const { turnBig } = await load('big-moves')
const { steady } = await load('learn/big-visibility')

for (const n of [5, 7]) {
  const state = (await readFile(new URL(`./fixtures/big/${n}/state.txt`, import.meta.url), 'utf8')).trim()
  const k = n * n
  const side = (s, f) => [...s.slice(faces.indexOf(f) * k, (faces.indexOf(f) + 1) * k)]
  const after = (...moves) => steady(turnBig(state, ...moves), state)
  const trick = n === 7 ? ['4Rw', 'U2', "4Rw'"] : ["Rw'", 'F2', 'Rw']
  const target = after(...trick)
  function watch(states = [state]) {
    const own = new OwnTurns(states)
    let at = 0
    // Two sides at once also show how they are rolled.
    const show = (s, sides, { times = 3, wait = 100, spoil = g => g } = {}) => {
      let answer
      at += wait - 100
      for (let i = 0; i < times; i++) {
        const grids = [...sides].map(f => spoil(side(s, f)))
        own.observe(at += 100, grids.map(g => rotate(g, i)), grids.length > 1 ? grids : [])
        do answer = own.ask(1000); while (own.busy)
        if (answer?.own || answer?.unknown) break
      }
      return answer
    }
    return { own, show, colors: sides => [...sides].map(f => side(state, f)[k >> 1]) }
  }

  for (const moves of [trick, ['Dw', ...trick], [...trick, 'U'], ['F'], ['F', 'Dw'], ['U', 'R', 'F']])
    test(`${n}x${n} knows ${moves.join(' ')} from the sides it asks for`, () => {
      const now = after(...moves), { show } = watch()
      let answer = show(now, 'UF'), sides = 2
      for (; answer?.show && sides < 4; sides++) answer = show(now, [...faces].filter(f => side(state, f)[k >> 1] === answer.show))
      assert.equal(answer?.own?.state, now)
      assert.equal(after(...answer.own.moves), now)
      assert.ok(sides <= 3, `${sides} sides`)
    })

  test(`${n}x${n} never decides from one side or one picture`, () => {
    assert.equal(watch().show(target, 'U', { times: 8 }).own, undefined)
    assert.equal(watch().show(target, 'UF', { times: 1 })?.own, undefined)
  })

  test(`${n}x${n} asks for the top last, and not for a side it has`, () => {
    const { show, colors } = watch(), [top, front] = colors('UF')
    const { show: asked } = show(target, 'F')
    assert.ok(asked && asked !== top && asked !== front)
  })

  test(`${n}x${n} forgets what it saw before a turn, a long gap or a roll`, () => {
    const turned = turnBig(target, 'R2')
    let { own, show } = watch()
    show(target, 'U')
    assert.notEqual(show(turned, 'UF')?.own?.state, target)
    ;({ own, show } = watch())
    show(target, 'U')
    show(target, 'F', { wait: 4000 })
    assert.equal(own.sides, 1)
    // The top looks the same after U but for its place next to the front.
    ;({ own, show } = watch())
    show(target, 'UF', { times: 2 })
    assert.notEqual(show(turnBig(target, 'U'), 'UF', { times: 2 })?.own?.state, target)
  })

  test(`${n}x${n} wants two sides together after a pause`, () => {
    const { show } = watch()
    show(target, 'U')
    const answer = show(target, 'R', { wait: 1500 })
    assert.equal(answer?.own, undefined)
    assert.ok(answer?.show)
    assert.equal(show(target, 'RU')?.own?.state ?? show(target, 'FR')?.own?.state, target)
  })

  test(`${n}x${n} doesn't take moved inner pieces it can see for nothing`, () => {
    for (const moves of [['2U', '2R', "2U'", "2R'"], ['F', '2U', '2R', "2U'", "2R'"]]) {
      const { show } = watch(), now = after(...moves)
      for (const sides of ['UF', 'FR', 'RB', 'BL', 'LD']) assert.equal(show(now, sides)?.own, undefined)
    }
  })

  test(`${n}x${n} gives up on turns nobody makes, and on wrong colors`, () => {
    const odd = after('Fw', 'U', 'Bw2', 'Dw', "L'", 'F2')
    const swap = g => g.map(c => c === 'R' ? 'L' : c === 'L' ? 'R' : c)
    for (const [now, spoil] of [[odd], [target, swap]]) {
      const { show } = watch()
      let answer
      for (let i = 0; i < 40 && !answer?.unknown; i++) {
        answer = show(now, i % 6 < 3 ? 'UF' : 'FR', { spoil })
        assert.equal(answer?.own, undefined)
      }
      assert.equal(answer?.unknown, true)
    }
  })

  test(`${n}x${n} finds the cube from an earlier one if we were wrong`, () => {
    const wrong = after('F', 'Rw2', 'Dw'), { show } = watch([wrong, state])
    assert.equal((show(target, 'UF')?.own ?? show(target, 'FR')?.own ?? show(target, 'RB')?.own)?.state, steady(target, wrong))
  })
}
