import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runnerImport } from 'vite'
import { camera, faces, see } from './cube-view.mjs'

globalThis.localStorage = { language: 'en' }
const load = async file => (await runnerImport('./src/' + file + '.ts', { configFile: false })).module
const { BigFollow } = await load('learn/big-follow')
const { slips } = await load('learn/big-slips')
const { lineTurns, steady } = await load('learn/big-visibility')
const { inHold } = await load('learn/in-hold')
const { turnBig } = await load('big-moves')
const { defaultPalette } = await load('palette')
const paints = Object.fromEntries([...faces].map((f, i) => [f, defaultPalette[i]]))

test('different outline stickers can confirm a wide turn across pictures', async () => {
  const n = 7, move = 'Uw', wider = '3Uw'
  const state = turnBig((await readFile(new URL('./fixtures/big/7/state.txt', import.meta.url), 'utf8')).trim(), 'R')
  const after = steady(turnBig(state, move), state), rival = steady(turnBig(state, wider), state)
  const outline = witness => [...after].map((c, i) =>
    'URF'.includes(faces[i / (n * n) | 0]) && (c === rival[i] || i === witness) ? c : '.').join('')
  // The width shows in one sticker of the right side's third row at a time.
  const [first, second, soft] = [63, 67, 64].map(outline)
  const play = (boxes, expected = move) => {
    const coach = new BigFollow({ state, move: expected, nextMoves: ['R2'], hold: 'UF', phase: 'turn' })
    return boxes.findIndex((box, i) => coach.read({ at: i * 100, full: [], box }).advance)
  }
  assert.equal(play([first, second, first, second]), 3)
  for (const single of [first, second]) assert.equal(play(Array(4).fill(single)), -1)
  assert.equal(play(Array(8).fill(soft)), -1)
  assert.equal(play([first, second, first, second, first, second], wider), -1)
})

test('a clear shuffle turn wins over an outline that keeps fitting a different turn', () => {
  const n = 5, move = "Bw'"
  const solved = [...faces].map(f => f.repeat(n * n)).join('')
  const state = turnBig(solved, 'U'), after = turnBig(state, move)
  const coach = new BigFollow({ state, move, nextMoves: ['D2'], hold: 'UF', phase: 'turn', shuffle: true, checkHold: true })
  const cam = camera({ U: 1, F: 2 }, Math.PI)
  const full = [...'UF'].map(f => see(cam, after, f, paints))
  // The scanner sees the right cube while the outline reads a misplaced
  // front grid which, by itself, looks like R' of the starting cube.
  const box = '.'.repeat(50) + 'RRRRU' + 'FFFFU'.repeat(4) + '.'.repeat(75)
  let decision
  for (const at of [0, 100, 200]) {
    decision = coach.read({ at, full, box, opposite: true })
    if (decision.advance) break
  }
  assert.deepEqual(decision, { status: 'got', advance: 1 })
})

test('a shuffle names the wrong turn if its new hold cannot settle', async () => {
  const state = (await readFile(new URL('./fixtures/big/5/state.txt', import.meta.url), 'utf8')).trim()
  const screen = { state, move: "Bw'", hold: 'UF', phase: 'turn', shuffle: true }
  const coach = new BigFollow(screen)
  const restored = new BigFollow(screen)
  const wrong = turnBig(state, "Rw'")
  const boxes = ['UL', 'FL'].map(hold => turnBig(inHold(wrong, hold), 'y2'))
  let decision, checking = false
  for (let i = 0; i <= 35; i++) {
    const frame = { at: 100 * i, full: [], opposite: true, box: boxes[i % 2] }
    decision = coach.read(frame)
    if (i <= 16) restored.read(frame)
    if (decision.status === 'checking') checking = true
    if (decision.slip) break
    assert.equal(decision.advance, undefined)
  }
  assert.ok(checking)
  assert.equal(decision.slip?.kind, 'other')
  assert.equal(decision.regrasp, undefined)
  assert.equal(restored.current.status, 'checking')
  const at = 1700, box = turnBig(state, 'y2')
  assert.equal(restored.read({ at, full: [], opposite: true, box }).status, 'watching')
})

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
    const picture = frame(turnBig(state, 'U'))
    hidden.read({ at: 0, full: [picture] })
    assert.deepEqual(read(hidden, [picture], 3000), { status: 'watching' })
  })

  test(`${n}x${n} names a likely wrong turn, and follows it back`, () => {
    const list = slips(n, 'Rw')
    assert.deepEqual(list.map(s => s.kind + ' ' + s.move), ['half Rw2', "reverse Rw'", 'more 3Rw', 'fewer R'])
    // Pictures 0.1 s apart. The top shows every one of these turns.
    const play = (coach, from, state, count, face) => Array.from({ length: count }, (_, i) =>
      coach.read({ at: from + i * 100, full: [frame(state, face)] })).at(-1)
    for (const slip of list) {
      const coach = new BigFollow(screen, defaultPalette), wrong = turnBig(state, slip.move)
      play(coach, 0, state, 12)
      assert.equal(play(coach, 1200, wrong, 2).status !== 'slip', true, 'two pictures are not enough')
      assert.deepEqual(play(coach, 1400, wrong, 10), { status: 'slip', slip })
      // The spinning side can't tell.
      assert.equal(play(coach, 2400, wrong, 10, 'R').status, 'slip')
      if (slip.kind !== 'half') assert.equal(play(coach, 3400, state, 12).status, 'watching')
      assert.equal(play(coach, 4600, turnBig(state, 'Rw'), 3).advance, 1)
    }
    // Out of sight, it may be fixed by now.
    const hidden = new BigFollow(screen, defaultPalette)
    assert.equal(play(hidden, 0, turnBig(state, 'Rw2'), 12).status, 'slip')
    assert.deepEqual(play(hidden, 1200, state, 60, 'R'), { status: 'watching' })
    // Any other turn stays unnamed.
    for (const move of lineTurns(n)) {
      // On the 5x5, Lw and 3Rw differ only by the hold.
      const seen = steady(turnBig(state, move), state)
      if (move === 'Rw' || list.some(s => steady(turnBig(state, s.move), state) === seen)) continue
      for (const face of 'UF') assert.notEqual(play(new BigFollow(screen, defaultPalette), 0, turnBig(state, move), 12, face).status, 'slip', move)
    }
    // Two right turns can add up to a half turn.
    const twice = new BigFollow({ ...screen, nextMoves: ['Rw'] }, defaultPalette)
    for (let at = 0; at < 1200; at += 100) assert.notEqual(twice.read({ at, full: [frame(turnBig(state, 'Rw2'))] }).status, 'slip')
  })
  test(`${n}x${n} takes one clear side for the turn, whatever a half-covered one shows, but not against a clear one`, () => {
    const turn = turnBig(state, 'Rw'), after = frame(turn), red = paints.R, white = paints.U
    // Some stickers of the second side are misread.
    const bad = (state, face, count) => {
      const d = frame(state, face)
      d.colors = d.colors.map((rgb, i) => i !== n * n >> 1 && i % 3 === 0 && count-- > 0 ? rgb === red ? white : red : rgb)
      return d
    }
    const run = (...full) => {
      const coach = new BigFollow({ ...screen, nextMoves: [] }, defaultPalette)
      return [0, 1, 2, 3].map(i => coach.read({ at: i * 100, full }).advance).find(Boolean)
    }
    for (const count of [2, 3, 5]) assert.equal(run(after, bad(turn, 'F', count)), 1, count + ' misread')
    for (const other of ['Rw2', "Rw'", 'R', '2R']) assert.equal(run(after, frame(turnBig(state, other), 'F')), undefined, other)
    assert.equal(run(after, frame(state, 'F')), undefined, 'not turned')
  })

  test(`${n}x${n} takes two perfect pictures, and remembers them for two seconds behind the hands`, () => {
    const good = frame(turnBig(state, 'Rw')), poor = frame(turnBig(state, 'Rw'))
    poor.colors = poor.colors.map((rgb, i) => i === 1 ? [0, 0, 0] : rgb)
    const run = (picture, times) => {
      const coach = new BigFollow({ ...screen, nextMoves: [] }, defaultPalette)
      return times.map(at => coach.read({ at, full: [picture] }).advance).at(-1)
    }
    assert.equal(run(good, [0, 50]), undefined, 'too close together')
    assert.equal(run(good, [0, 90]), 1)
    assert.equal(run(poor, [0, 90]), undefined, 'a sticker is missing')
    assert.equal(run(poor, [0, 900, 1800]), 1)
    assert.equal(run(poor, [0, 1100, 2200]), undefined, 'the first one is too old')
  })
}

test('7x7 waits for a steady ambiguous wide turn before asking for the front', async () => {
  const state = (await readFile(new URL('./fixtures/big/7/state.txt', import.meta.url), 'utf8')).trim()
  const move = '4Uw'
  const before = see(camera({ U: 1, F: 2 }, Math.PI), state, 'U', paints, { outer: 1.5 })
  const hidden = new BigFollow({ state, hold: 'UF', phase: 'turn', move })
  const after = steady(turnBig(state, move), state)
  const wider = steady(turnBig(state, '5Uw'), state)
  const mask = cube => [...cube].map((c, i) => after[i] === wider[i] ? c : '.').join('')
  for (const at of [500, 3400, 3500, 6000])
    assert.equal(hidden.read({ at, full: [before], box: mask(state), opposite: true }).tip, undefined)
  for (const at of [6100, 6200, 6500, 7800, 8200, 8600, 9000, 9300]) {
    const read = hidden.read({ at, full: [], box: mask(after), opposite: true })
    assert.ok(['watching', 'checking'].includes(read.status))
    assert.equal(read.advance, undefined)
  }
  assert.equal(hidden.read({ at: 9400, full: [], box: mask(after), opposite: true }).tip?.moreFront, true)
  for (const at of [9500, 9600, 9700]) {
    const read = hidden.read({ at, full: [], box: after, opposite: true })
    if (read.advance) {
      assert.deepEqual(read, { status: 'got', advance: 1 })
      return
    }
  }
  assert.fail('the uncovered cube should confirm the turn')
})
