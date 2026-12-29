import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runnerImport } from 'vite'
import { camera, faces, see } from './cube-view.mjs'

globalThis.localStorage = { language: 'en' }
const load = async file => (await runnerImport('./src/' + file + '.ts', { configFile: false })).module
const { BigFollow } = await load('learn/big-follow')
const { slips, sliceFix } = await load('learn/big-slips')
const { slipWords } = await load('learn/slip-words')
const { lineTurns, steady } = await load('learn/big-visibility')
const { inHold } = await load('learn/in-hold')
const { turnBig } = await load('big-moves')
const { centers } = await load('learn/centers')
const { randomTurns } = await load('shuffle')
const { defaultPalette } = await load('palette')
const paints = Object.fromEntries([...faces].map((f, i) => [f, defaultPalette[i]]))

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

  test(`${n}x${n} first hold needs more than a lone upright front or top`, () => {
    const coach = () => new BigFollow({ state, hold: 'UF', phase: 'grasp' })
    for (const face of 'UF') {
      const grid = frame(state, face, 3)
      assert.equal(read(coach(), [grid]).advance, undefined)
      grid.points.reverse()
      assert.equal(read(coach(), [grid]).advance, undefined)
    }
    assert.equal(read(coach(), [frame(state, 'B')]).advance, undefined)
    assert.equal(read(coach(), [frame(state), frame(state, 'F')]).advance, 1)
  })

  test(`${n}x${n} first hold seen from across: any clear side will do, and no other hold`, () => {
    const across = [['B', { B: 1 }], ['BU', { B: 2, U: 1 }], ['BU', { B: 1, U: 1 }], ['BL', { B: 3, L: 1 }], ['BUL', { B: 3, L: 2, U: 1 }], ['BUR', { B: 3, R: 2, U: 1 }]]
    const accepts = (cube, weights, sides) => {
      const cam = camera(weights, Math.PI), coach = new BigFollow({ state, hold: 'UF', phase: 'grasp' })
      const full = [...sides].map(f => see(cam, cube, f, paints, { outer: n === 7 ? 1.5 : 1 }))
      return [0, 100, 200, 300].some(at => coach.read({ at, full, opposite: true }).advance)
    }
    for (const [seen, weights] of across) for (const sides of new Set([...seen, seen])) {
      assert.ok(accepts(state, weights, sides), `${sides} of ${seen}`)
      for (const turn of ['x', "x'", 'x2', 'y', "y'", 'y2', 'z', "z'"])
        assert.ok(!accepts(turnBig(state, turn), weights, sides), `${turn}: ${sides} of ${seen}`)
    }
  })

  test(`${n}x${n} forgets a wrong turn while the camera is away`, () => {
    const wrong = [frame(turnBig(state, "Rw'"))]
    const coach = new BigFollow(screen)
    for (const at of [0, 100]) coach.read({ at, full: wrong })
    coach.interrupt()
    for (const at of [900, 1000]) assert.notEqual(coach.read({ at, full: wrong }).status, 'slip')
    for (const at of [1100, 2000, 2100, 2200]) coach.read({ at, full: wrong })
    assert.equal(coach.current.status, 'slip')
    coach.interrupt()
    assert.equal(coach.current.status, 'watching')
    assert.equal(coach.current.slip, undefined)
    assert.notEqual(coach.read({ at: 9000, full: [] }).status, 'slip')
    assert.notEqual(coach.read({ at: 9100, full: [] }).status, 'lost', 'it has only just come back')
    // Back on this screen with later turns done as well, it stays; after other turns it looks for them.
    const later = turnBig(state, 'Rw', 'Fw', 'U'), own = turnBig(state, 'U', 'R', 'F')
    const follow = shown => {
      const coach = new BigFollow({ ...screen, recover: true, rewound: true, passed: [turnBig(state, 'Rw'), turnBig(state, 'Rw', 'Fw'), later] }, defaultPalette)
      let read
      for (let at = 0; at < 5000 && !read?.own && !read?.advance; at += 100) {
        read = coach.read({ at, full: [...'UF'].map(f => frame(shown, f)) })
        while (coach.think(1000));
      }
      return read
    }
    assert.ok(!follow(later).own && !follow(later).advance)
    assert.ok(!follow(turnBig(state, 'Rw')).advance)
    assert.ok(follow(own).own || follow(own).show, 'finds their own turns, or asks for another side')
    // Going back still asks for the turn to be undone.
    const back = new BigFollow({ ...screen, rewound: true }), after = [frame(turnBig(state, 'Rw'))]
    back.interrupt()
    assert.equal(read(back, after, 0).advance, undefined)
    assert.equal(read(back, after, 1000).status, 'back', 'still')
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
    const picture = frame(turnBig(state, 'U'))
    hidden.read({ at: 0, full: [picture] })
    assert.deepEqual(read(hidden, [picture], 3000), { status: 'watching' })
  })

  test(`${n}x${n} asks for the front as soon as a wide turn looks made but its width is hidden`, () => {
    const width = n === 5 ? 3 : 4, move = `${width}Uw`
    const hidden = new BigFollow({ ...screen, move, nextMoves: [] })
    const after = steady(turnBig(state, move), state)
    const wider = steady(turnBig(state, `${width + 1}Uw`), state)
    const mask = cube => [...cube].map((c, i) => after[i] === wider[i] ? c : '.').join('')
    for (const at of [500, 3400, 3500, 6000])
      assert.equal(hidden.read({ at, full: [frame(state)], box: mask(state), opposite: true }).tip, undefined)
    for (const at of [6100, 6200, 6500]) {
      const read = hidden.read({ at, full: [], box: mask(after), opposite: true })
      assert.equal(read.tip?.moreFront, true)
      assert.equal(read.advance, undefined)
    }
    assert.equal(hidden.read({ at: 6600, full: [frame(state)], box: state, opposite: true }).tip, undefined)
  })

  test(`${n}x${n} keeps its votes past a side that can't tell or can't be read, not past a wrong one`, () => {
    const after = turnBig(state, 'Rw'), good = frame(after), blind = frame(after, 'R')
    // The grid sits a column beside the side.
    const beside = frame(after)
    beside.colors = beside.colors.map((_, i) => beside.colors[i % n === n - 1 ? i + 1 - n : i + 1])
    const votes = between => {
      const coach = new BigFollow({ ...screen, nextMoves: [] }, defaultPalette)
      return [good, between, good, between, good].map((d, i) => coach.read({ at: i * 100, full: [d] }).advance).at(-1)
    }
    assert.equal(votes(blind), 1)
    assert.equal(votes(beside), 1)
    for (const wrong of [state, turnBig(state, 'Rw2'), turnBig(state, 'R'), turnBig(state, "Rw'")])
      assert.equal(votes(frame(wrong)), undefined)
    for (const only of [blind, beside]) assert.equal(read(new BigFollow(screen, defaultPalette), [only]).advance, undefined)
  })

  test(`${n}x${n} corrects a wide turn by exactly one slice`, () => {
    for (const base of ['Rw', 'Lw', 'Uw', ...(n === 7 ? ['3Uw'] : [])]) for (const tail of ['', "'", '2']) {
      const move = base + tail
      const coach = () => new BigFollow({ ...screen, move, nextMoves: [] }, defaultPalette)
      for (const slip of slips(n, move).filter(s => ['more', 'fewer'].includes(s.kind))) {
        const wrong = turnBig(state, slip.move)
        const fix = sliceFix(slip, move, n)
        assert.equal(turnBig(wrong, fix.move), turnBig(state, move))
        assert.ok(slipWords(slip, n, move).includes('(' + fix.move + ')'))
        const reader = coach(), ambiguous = coach()
        for (let at = 0; at <= 1500; at += 100) {
          const face = move.match(/[RLU]/)[0]
          const one = ambiguous.read({ at, full: [frame(wrong, face)] })
          assert.ok(!one.advance && !one.slip)
          const full = [...(face === 'U' ? 'BR' : 'UF')].map(f => frame(wrong, f))
          const result = reader.read({ at, full })
          assert.equal(result.advance, undefined)
          if (at === 1500) assert.deepEqual(result.slip, slip, move + ' saw ' + slip.move)
        }
      }
    }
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

  test(`${n}x${n} tells U from D' on a solved cube by two sides, or by one that is upright`, () => {
    const solved = [...faces].map(f => f.repeat(n * n)).join('')
    const both = state => [frame(state, 'U', 1), frame(state, 'F', 2)]
    const coach = move => new BigFollow({ state: solved, hold: 'UF', move, phase: 'turn' }, defaultPalette)
    for (const move of lineTurns(n).filter(m => !/^\d\w(?!w)/.test(m))) {
      const after = turnBig(solved, move)
      assert.equal(read(coach(move), both(after)).advance, 1, move)
      assert.equal(read(coach(move), both(solved)).advance, undefined)
      for (const other of lineTurns(n)) if (other !== move)
        assert.equal(read(coach(move), both(turnBig(solved, other))).advance, undefined, move + ' is not ' + other)
    }
    assert.equal(coach('U').current.status, 'watching')
    assert.equal(read(coach('U'), [frame(turnBig(solved, 'U'), 'F')]).advance, 1)
    assert.equal(read(coach('U'), [frame(turnBig(solved, "D'"), 'F')]).advance, undefined)
    // Held askew or upside down, one side can't tell. Two together can.
    for (const roll of [Math.PI * .75, 0, Math.PI / 2]) {
      const cam = camera({ U: 1, F: 2 }, roll), after = turnBig(solved, 'U')
      const full = [...'FU'].map(f => see(cam, after, f, paints, { outer: n === 7 ? 1.5 : 1 }))
      const one = coach('U')
      for (let at = 0; at < 3000; at += 100) assert.equal(one.read({ at, full: [full[0]] }).advance, undefined)
      assert.deepEqual(one.current, { status: 'tilt', top: true })
      assert.equal(read(coach('U'), full).advance, 1)
    }
    // Both sides are needed to tell how a solved cube is held.
    const hold = () => new BigFollow({ state: solved, hold: 'UF', phase: 'grasp' }, defaultPalette)
    assert.equal(read(hold(), both(solved)).advance, 1)
    assert.equal(read(hold(), [frame(solved, 'F')]).advance, undefined)
  })

  test(`${n}x${n} follows the first turn of a solved cube, seen from across or from their side`, () => {
    const solved = [...faces].map(f => f.repeat(n * n)).join('')
    const widths = Array.from({ length: n - 1 }, (_, i) => i + 1)
    const turns = letters => [...letters].flatMap(f => widths.flatMap(k =>
      ['', "'", '2'].map(tail => (k > 2 ? k : '') + f + (k > 1 ? 'w' : '') + tail)))
    for (const [side, opposite] of [['B', true], ['F', false]]) {
      const cam = camera({ [side]: 2, U: 1.5, R: .3 }, Math.PI)
      // The scanner mostly reads one side per picture. Where the middles went, the picture shows.
      const pictures = state => [side, 'U'].map(f => see(cam, state, f, paints, { outer: n === 7 ? 1.5 : 1, turns: 1 }))
      const seen = new Map(['', ...turns('URLDFB')].map(m => [m, pictures(m ? turnBig(solved, m) : solved)]))
      const start = move => new BigFollow({ state: solved, hold: 'UF', move, phase: 'turn' }, defaultPalette)
      const accepts = (coach, shown, from = 0) =>
        [0, 1, 2, 3, 4, 5].some(i => coach.read({ at: from + i * 100, full: shown(i), opposite }).advance)
      for (const move of turns('URL')) {
        const after = steady(turnBig(solved, move), solved)
        const wrong = start(move)
        let from = 0
        for (const [made, [flat, top]] of seen) {
          // Any width and direction of the same layers or those opposite, and one of each other side.
          const same = !made || 'URFDLB'.indexOf(made.match(/[URFDLB]/)[0]) % 3 === 'URFDLB'.indexOf(move.match(/[URFDLB]/)[0]) % 3
          if (!same && made.length > 1) continue
          const right = !!made && steady(turnBig(solved, made), solved) === after
          const name = `${move} asked, ${made || 'nothing'} made, seen on ${side}`
          const views = [[flat], [flat, top], [top]]
          if (made === move) {
            assert.ok(accepts(start(move), () => [flat]), name)
            assert.ok(accepts(start(move), () => [flat, top]), name + ' and U')
            assert.ok(accepts(start(move), i => [i % 2 ? flat : top]), name + ' and U in turns')
            if (move[0] !== 'U' && !/^\dU/.test(move)) assert.ok(accepts(start(move), () => [top]), name + ': U only')
          } else if (!right) for (const full of views) assert.ok(!accepts(wrong, () => full, from += 3000), name)
        }
      }
    }
  })

  test(`${n}x${n} doesn't count a turn again after going back`, () => {
    const coach = new BigFollow({ ...screen, rewound: true }, defaultPalette), after = turnBig(state, 'Rw')
    read(coach, [frame(after)])
    assert.deepEqual(read(coach, [frame(after)], 1000), { status: 'back' })
    read(coach, [frame(state)], 2000)
    assert.equal(read(coach, [frame(after)], 3000).advance, 1)
  })

  test(`${n}x${n} keeps a message up for a second`, () => {
    const coach = new BigFollow(screen, defaultPalette), seen = []
    // The top can show the turn, the right side cannot.
    for (let at = 0; at < 8000; at += 100) {
      const { status, show } = coach.read({ at, full: [frame(state, at < 3000 && at % 200 ? 'U' : 'R')] })
      if (status + show !== seen.at(-1)?.text) seen.push({ at, text: status + show })
    }
    assert.ok(seen.length <= 3, JSON.stringify(seen))
    for (let i = 1; i < seen.length; i++) assert.ok(i === 1 || seen[i].at - seen[i - 1].at >= 1000, JSON.stringify(seen))
    assert.equal(seen.at(-1).text, 'watchingundefined')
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

  test(`${n}x${n} keeps watching an inconclusive spinning face even after a wait`, () => {
    const blind = frame(state, 'R')
    const asks = (sides, opposite, from = 10000) => {
      const coach = new BigFollow(screen, defaultPalette, new Map(sides))
      for (let at = from; at < from + 9000; at += 100) {
        const { status, show } = coach.read({ at, full: [blind], opposite })
        if (status === 'show') return [show, at - from]
      }
    }
    assert.equal(asks([]), undefined)
    assert.equal(asks([['B', 5000], ['F', 4000]]), undefined)
    assert.equal(asks([['F', 5000]], true), undefined)
  })
}

for (const n of [5, 7]) test(`${n}x${n} follows every turn, and each turn of the whole cube`, () => {
  let seed = 11
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
  const cam = camera({ U: 1, F: 2 }, Math.PI)
  const solved = [...faces].map(f => f.repeat(n * n)).join('')
  const got = (screen, state, sides) => {
    const coach = new BigFollow(screen, defaultPalette)
    let decision
    for (let at = 0; at <= 400 && !decision?.advance; at += 100)
      decision = coach.read({ at, full: [...sides].map(f => see(cam, state, f, paints, { outer: n === 7 ? 1.5 : 1 })) })
    return decision.advance
  }
  let hard = 0, grips = 0, both = 0
  for (let k = 0; k < (n === 5 ? 20 : 8); k++) {
    const { moves, states, steps } = centers(turnBig(solved, ...randomTurns(n, 60, random)), n)
    for (let i = 0; i < moves.length; i++) {
      if (!moves[i]) continue
      const before = states[i], after = states[i + 1], name = `cube ${k}, turn ${i} ${moves[i]}`
      if (steps[i].goal === 'grip') {
        const screen = { state: after, before, hold: 'UF', phase: 'grasp' }
        for (const sides of ['U', 'F', 'UF']) assert.equal(got(screen, before, sides), undefined, name + ' not yet turned ' + sides)
        assert.equal(got(screen, after, 'UF'), 1, name)
        // The top that tips to the front looks the same in both places: wait for another side.
        const front = got(screen, after, 'F')
        if (moves[i] === "x'") { assert.equal(front, undefined, name + ' from the front only'); continue }
        grips++
        if (front !== 1) hard++
        continue
      }
      const screen = { state: before, hold: 'UF', move: moves[i], phase: 'turn' }
      const { show } = new BigFollow(screen).prompt()
      // More than half of the layers carry the middles to other sides.
      const [side, then] = [before, after].map(state => [...faces].find((_, f) => state[f * n * n + (n * n >> 1)] === show))
      if (!side) { // then it takes two sides at once
        assert.equal(got(screen, before, 'UF'), undefined, name + ' not yet')
        assert.equal(got(screen, after, 'UF'), 1, name)
        both++
        continue
      }
      assert.equal(got(screen, before, side), undefined, name + ' not yet')
      assert.equal(got(screen, after, then), 1, name)
    }
  }
  assert.ok(both < 10, `${both} turns need two sides`)
  assert.ok(hard < grips / 20, `${hard} of ${grips} whole-cube turns need both sides`)
})

test('5x5 takes a whole trick or slide at once, and nothing less or else', () => {
  let seed = 17, tricks = 0, seen = 0, slides = 0, slid = 0
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
  const cam = camera({ U: 1, F: 2 }, Math.PI)
  const solved = [...faces].map(f => f.repeat(25)).join('')
  for (let k = 0; k < 100; k++) { // slides are rare
    const { moves, states, steps } = centers(turnBig(solved, ...randomTurns(5, 60, random)), 5)
    for (let i = 0; i + 2 < moves.length; i++) {
      if (steps[i].slide === 1) {
        const screen = { state: states[i], hold: 'UF', move: moves[i], nextMoves: [moves[i + 1]], phase: 'turn' }
        const got = state => {
          const coach = new BigFollow(screen, defaultPalette)
          let advance
          for (let at = 0; at <= 400 && !advance; at += 100) advance = coach.read({ at, full: [...'FR'].map(f => see(cam, state, f, paints, { outer: 1 })) }).advance
          return advance
        }
        slides++
        const all = got(states[i + 2])
        if (all === 2) slid++
        else assert.equal(all, undefined)
        for (const wrong of [states[i], turnBig(states[i], moves[i + 1]), turnBig(states[i], 'D'), turnBig(states[i], moves[i], 'F', moves[i + 1])])
          if (wrong !== states[i + 1]) assert.notEqual(got(wrong), 2)
      }
      if (k >= 20 || steps[i].goal !== 'over' || !steps[i].first || steps[i + 1].goal !== 'turn' || !['back', 'switch'].includes(steps[i + 2].goal)) continue
      const screen = { state: states[i], hold: 'UF', move: moves[i], nextMoves: moves.slice(i + 1, i + 3), phase: 'turn' }
      const got = (state, sides = 'UF') => {
        const coach = new BigFollow(screen, defaultPalette)
        let advance
        for (let at = 0; at <= 400 && !advance; at += 100) advance = coach.read({ at, full: [...sides].map(f => see(cam, state, f, paints, { outer: 1 })) }).advance
        return advance
      }
      tricks++
      if (got(states[i + 3]) === 3) seen++
      else assert.equal(got(states[i + 3]), undefined, moves.slice(i, i + 3).join(' '))
      assert.equal(got(states[i]), undefined)
      // Only one of the later turns, or the trick with another turn in between.
      for (const wrong of [[moves[i + 1]], [moves[i + 2]], [moves[i], "F'", moves[i + 2]], [moves[i], 'D', moves[i + 2]], [moves[i + 1], moves[i + 2]]])
        if (wrong.join() !== moves[i] && turnBig(states[i], ...wrong) !== states[i + 3])
        for (const sides of ['UF', 'U', 'F']) // one side can fit both, and then says nothing
          assert.equal(got(turnBig(states[i], ...wrong), sides), undefined, wrong + ' instead of ' + moves.slice(i, i + 3) + ', seen from ' + sides)
    }
  }
  assert.ok(tricks > 100)
  assert.ok(slides > 5, slides + ' slides')
  assert.ok(slid > .9 * slides, `${slid} of ${slides} slides seen at once`)
  assert.ok(seen > .9 * tricks, `${seen} of ${tricks} seen at once`)
})

test('wrong turns are said in plain words, including the middle layer', () => {
  const say = (n, move) => slips(n, move).map(s => slipWords(s, n))
  assert.deepEqual(say(5, 'Dw'), [
    'That was a half turn. Turn the bottom two layers back once.',
    'That was the wrong way. Turn the bottom two layers back once.',
    'That was one layer too many. Turn the bottom three layers back once.',
    'That was one layer too few. Turn the bottom layer back once.',
  ])
  assert.deepEqual(say(5, 'U2'), ['That was one layer too many. Turn the top two layers back twice.'])
  assert.deepEqual(say(7, "3Lw'").map(s => s.split('. ')[1]), [
    'Turn the left three layers back once.', 'Turn the left three layers back once.', 'Turn the left four layers back once.', 'Turn the left two layers back once.',
  ])
  assert.deepEqual(slips(5, '2U').map(s => s.move), ['2U2', "2U'", 'Uw'])
})
