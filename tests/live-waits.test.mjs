import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runnerImport } from 'vite'
import { camera, faces, project, see } from './cube-view.mjs'

globalThis.localStorage = { language: 'en' }
const load = async file => (await runnerImport('./src/' + file + '.ts', { configFile: false })).module
const { BigFollow } = await load('learn/big-follow')
const { centerOf, lineTurns, misses, grids, steady } = await load('learn/big-visibility')
const { heldAfter, order, tipTurn } = await load('learn/side-tips')
const { tipWords } = await load('learn/side-words')
const { side } = await load('engine')
const { turnBig } = await load('big-moves')
const { randomTurns } = await load('shuffle')
const { defaultPalette } = await load('palette')
const paints = Object.fromEntries([...faces].map((f, i) => [f, defaultPalette[i]]))
let seed = 5
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
const diff = (a, b, f) => Math.min(...grids([...side(a, f)]).map(g => misses(side(b, f), g)))

for (const n of [5, 7]) {
  const cam = camera({ B: 1, U: 1.5 }, Math.PI)
  const solved = [...faces].map(f => f.repeat(n * n)).join('')
  const picture = (state, face = 'U') => see(cam, state, face, paints, { outer: n === 7 ? 1.5 : 1 })
  const coach = (state, move, more) => new BigFollow({ state, hold: 'UF', phase: 'turn', move, nextMoves: [], ...more }, defaultPalette)
  const play = (coach, full, from, to, opposite = true) => {
    for (let at = from; at <= to; at += 100) if (coach.read({ at, full: typeof full === 'function' ? full(at) : full, opposite }).advance) return at
  }
  // Cubes on which the top after Rw is one tile from the top after R, or the same.
  // `pair`: that tile after Rw, and after R.
  const find = (pair) => {
    for (;;) {
      const tiles = [...turnBig(solved, ...randomTurns(n, 40, random))], row = 1 + Math.floor(random() * (n - 2))
      // Rw brings the second column of the front to the top. Let it look like the one there.
      for (let r = 0; r < n; r++) {
        const top = r * n + n - 2
        if (pair && r === row) [tiles[2 * n * n + top], tiles[top]] = pair
        else tiles[2 * n * n + top] = tiles[top]
      }
      const state = tiles.join(''), after = turnBig(state, 'Rw'), narrow = turnBig(state, 'R')
      if (diff(state, after, 'U') < 4 || diff(narrow, after, 'U') !== (pair ? 1 : 0)) continue
      const others = lineTurns(n).filter(m => m !== 'Rw' && m !== 'R').map(m => steady(turnBig(state, m), state))
      if (others.some(s => diff(s, after, 'U') < 2)) continue
      return { state, after, narrow, at: row * n + n - 2 }
    }
  }
  test(`${n}x${n} takes one tile for the turn when many clear pictures agree on it`, () => {
    for (const pair of n === 5 ? ['FR', 'LB', 'BR', 'RF'] : ['LB', 'FR']) {
      const { state, after, narrow, at } = find(pair)
      const good = picture(after), paint = c => ({ ...good, colors: good.colors.with(at, c) })
      const time = play(coach(state, 'Rw'), [good], 0, 3000)
      assert.ok(time >= 500 && time <= 1000, `accepted at ${time}`)
      // Too few pictures, or a side that says otherwise in between.
      const few = coach(state, 'Rw')
      assert.equal(play(few, [good], 0, 300), undefined)
      assert.equal(play(few, [picture(narrow)], 400, 400), undefined)
      assert.equal(play(few, [good], 500, 800), undefined)
      // The tile is hidden, in doubt or read both ways.
      const mixed = (a, b, w) => a.map((v, i) => Math.round(v * w + b[i] * (1 - w)))
      const [own, wrong] = [side(after, 'U')[at], side(narrow, 'U')[at]].map(c => paints[c])
      assert.equal(play(coach(state, 'Rw'), [paint([0, 0, 0])], 0, 4000), undefined)
      assert.equal(play(coach(state, 'Rw'), [paint(mixed(own, wrong, .5))], 0, 4000), undefined)
      assert.equal(play(coach(state, 'Rw'), at => [at % 300 ? good : picture(narrow)], 0, 4000), undefined)
      // Every other turn, and one more tile of it always misread as the turn has it.
      for (const move of ['', ...lineTurns(n)]) {
        const made = steady(move ? turnBig(state, move) : state, state)
        if (move === 'Rw' || made === steady(after, state)) continue
        const d = picture(made), first = [...side(made, 'U')].findIndex((c, i) => i !== at && c !== side(after, 'U')[i])
        assert.equal(play(coach(state, 'Rw'), [d], 0, 1500), undefined, move)
        if (first < 0) continue
        const poor = { ...d, colors: d.colors.with(first, paints[side(after, 'U')[first]]) }
        assert.equal(play(coach(state, 'Rw'), [poor], 0, 1500), undefined, move + ' misread')
      }
    }
  })

  test(`${n}x${n} never takes red for orange, or white for yellow, as the one tile`, () => {
    for (const pair of ['RL', 'LR', 'UD', 'DU']) {
      const { state, after } = find(pair), c = coach(state, 'Rw')
      assert.equal(play(c, [picture(after)], 0, 4000), undefined)
      assert.equal(c.current.tip?.fits, true)
      assert.ok(play(c, [picture(after, 'B')], 4100, 5000), 'the back settles it')
    }
  })

  test(`${n}x${n} asks for the back first, from the other side for the front, and keeps asking`, () => {
    let asked = 0
    for (let k = 0; k < 12; k++) {
      const { state, after } = find(), c = coach(state, 'Rw')
      if (!c.useful.includes('B') || !c.useful.includes('F')) continue
      asked++
      play(c, [picture(state)], 0, 2000)
      assert.equal(c.current.tip, undefined, 'the turn has not been made')
      play(c, [picture(after)], 2100, 2100)
      assert.deepEqual(c.current, { status: 'show', show: centerOf(state, 'B'), tip: { side: 'B', turn: "x'", fits: true } })
      assert.equal(tipWords(c.current.tip), 'Looks right! Tip the top towards you so I can see the back.')
      // Hands in front, nothing at all, or a side that can't tell: still there.
      for (const [full, from] of [[[], 2300], [[picture(after, 'R')], 7000], [[picture(after)], 9000]]) {
        play(c, full, from, from + 900)
        assert.equal(c.current.tip?.side, 'B')
      }
      // The right side has been there for long: another movement now.
      play(c, [picture(after, 'R')], 10000, 12500)
      assert.deepEqual(c.current.tip, { side: 'B', turn: 'y', fits: true })
      // Any side that settles it will do.
      assert.ok(play(c, [picture(after, 'F')], 12600, 13500))
      const near = coach(state, 'Rw')
      play(near, [picture(after)], 0, 2200, false)
      assert.deepEqual(near.current.tip, { side: 'F', turn: 'x', fits: true })
    }
    assert.ok(asked)
  })

  test(`${n}x${n} doesn't take a turned cube for U2: the top alone looks the same`, () => {
    const { state } = find(), over = turnBig(state, 'y2'), made = turnBig(state, 'U2')
    assert.equal(side(over, 'U'), side(made, 'U'))
    const c = coach(state, 'U2')
    play(c, [picture(state)], 0, 500)
    assert.equal(play(c, [picture(over)], 600, 3000), undefined)
    assert.equal(play(c, [picture(over), picture(over, 'B')], 3100, 4500), undefined)
    assert.ok(play(c, [picture(made, 'B')], 4600, 5500))
  })

  test(`${n}x${n} says it looks right only if it does`, () => {
    const { state } = find(), c = coach(state, "U'"), top = [picture(turnBig(state, "U'"))]
    play(c, top, 0, 2900)
    assert.equal(c.current.tip, undefined)
    play(c, top, 3000, 3300)
    assert.equal(c.current.tip, undefined, 'waiting does not make an inconclusive top more useful')
    // The back shows that they haven't.
    play(c, [picture(state, 'B')], 3400, 4500)
    assert.equal(c.current.status, 'watching')
    assert.equal(c.current.tip, undefined)
  })
}

test('each movement brings the side to the camera', () => {
  assert.equal(tipWords({ side: 'B', turn: "x'", fits: true, moreFront: true }), 'Show more of the front to the camera.')
  const state = [...faces].map(f => f.repeat(25)).join('')
  for (const from of 'BFURL') for (const wanted of order(true)) if (wanted !== from) {
    const turn = tipTurn(state, wanted, from), after = turnBig(state, turn)
    // A camera that looks at `from` sees the wanted color there, facing it.
    const place = [...faces].find(f => centerOf(after, f) === wanted)
    const cam = camera({ [from]: 1 }, 0), out = { U: [0, 1, 0], D: [0, -1, 0], F: [0, 0, 1], B: [0, 0, -1], R: [1, 0, 0], L: [-1, 0, 0] }[place]
    const [x, y] = project(cam, out)
    assert.ok(Math.hypot(x - 240, y - 240) < 1 && cam.to.reduce((s, v, i) => s + v * out[i], 0) > 0, `${wanted} to ${from}`)
    assert.equal(heldAfter(state, turn), centerOf(after, 'U') + centerOf(after, 'F'))
  }
  // What the words say about the top and the front.
  const goes = (turn, side) => [...faces].find(f => centerOf(turnBig(state, turn), f) === side)
  for (const [turn, side, to, words] of [["x'", 'U', 'F', /top towards you/], ['x', 'U', 'B', /top away from you/], ['z', 'U', 'R', /top to the right/],
    ["z'", 'U', 'L', /top to the left/], ['y', 'F', 'L', /front to the left/], ["y'", 'F', 'R', /front to the right/]]) {
    assert.equal(goes(turn, side), to)
    assert.match(tipWords({ side: 'B', turn, fits: true }), words)
  }
})
