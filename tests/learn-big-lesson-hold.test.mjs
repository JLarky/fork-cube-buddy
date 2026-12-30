import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runnerImport } from 'vite'

// A lesson is followed by the outline of the cube, and the cube may be tipped
// in the learner's hands. `held` is always the cube as they hold it.
globalThis.localStorage = { language: 'en' }
const load = async file => (await runnerImport('./src/' + file + '.ts', { configFile: false })).module
const { BigFollow, Viewpoint } = await load('learn/big-follow')
const { inHold } = await load('learn/in-hold')
const { holdOf } = await load('learn/big-visibility')
const { turnBig, inverseOf } = await load('big-moves')
const { afterHold } = await load('shuffle-hold')

for (const n of [5, 7]) {
  const state = (await readFile(new URL(`./fixtures/big/${n}/state.txt`, import.meta.url), 'utf8')).trim()
  const move = 'Rw', screen = { state, move, nextMoves: ['U'], hold: 'UF', phase: 'turn', recover: true }
  // The camera sits across the table and sees three sides: their top, their
  // back and one more.
  const box = held => {
    const seen = turnBig(held, 'y2'), area = n * n
    return seen.slice(0, 3 * area) + '.'.repeat(3 * area)
  }
  const start = (viewpoint = new Viewpoint(), more = {}) => {
    const coach = new BigFollow({ ...screen, ...more }, undefined, new Map(), viewpoint)
    let at = 1000
    return { coach, viewpoint, play(held, time, stop = true) {
      for (const end = at + time; at < end;) {
        const read = coach.read({ at: at += 100, full: [], box: box(held), opposite: true })
        if (read.advance || read.slip && stop) return read
      }
      return coach.read({ at: at += 100, full: [], box: box(held), opposite: true })
    } }
  }
  // Tipped forward, the cube looks like one seen from higher up. See below.
  const tipped = ["x'", 'y', "y'", 'z', "z'"].map(turn => turnBig(state, turn))

  test(`${n}x${n} lesson: a tipped cube is asked back before the turn, and only until it is back`, () => {
    for (const held of tipped) {
      const { coach, play, viewpoint } = start()
      assert.equal(play(state, 1500).advance, undefined)
      assert.equal(coach.needsHold, false)
      const read = play(held, 1500)
      assert.equal(read.advance, undefined)
      assert.equal(coach.needsHold, true, holdOf(held))
      assert.equal(read.restore, true)
      assert.deepEqual(viewpoint.lessonHold, { want: holdOf(state), seen: holdOf(held) })
      play(state, 1500)
      assert.equal(coach.needsHold, false)
      assert.equal(play(turnBig(state, move), 400).advance, 1)
    }
  })

  test(`${n}x${n} lesson: a short look at another side is no new hold`, () => {
    for (const held of tipped) {
      const { coach, play } = start()
      for (let i = 0; i < 4; i++) {
        play(state, 1000)
        play(held, 400)
        assert.equal(coach.needsHold, false, holdOf(held))
      }
    }
  })

  test(`${n}x${n} lesson: the turn made in a tipped hold is undone there and never accepted`, () => {
    let named = 0
    for (const held of tipped) {
      const { coach, play } = start()
      play(held, 1500)
      assert.equal(coach.needsHold, true)
      // After x' their right side is still the right side.
      const wrong = turnBig(held, move), same = held === tipped[0]
      const read = play(wrong, 3000)
      if (same) {
        assert.equal(read.advance, 1)
        continue
      }
      assert.equal(read.advance, undefined, holdOf(held))
      assert.equal(read.status, 'slip')
      assert.equal(read.undoHold, afterHold(n, holdOf(held), move))
      assert.equal(read.undoHold, holdOf(wrong))
      named++
      // They turn it back in their hold, then hold it as asked.
      assert.equal(play(turnBig(wrong, inverseOf(move)), 1500, false).slip, undefined)
      assert.equal(coach.needsHold, true)
      play(state, 1500)
      assert.equal(coach.needsHold, false)
      assert.equal(play(turnBig(state, move), 400).advance, 1)
    }
    assert.equal(named, 4)
  })

  test(`${n}x${n} lesson: the right turn counts just as fast in a tipped hold`, () => {
    const time = held => {
      const { coach, play, viewpoint } = start()
      play(held, 1500)
      // The turn of the plan, on the cube as they hold it.
      const after = inHold(turnBig(state, move), afterHold(n, holdOf(held), move))
      for (let ms = 100; ms <= 1000; ms += 100) {
        const read = coach.read({ at: 10000 + ms, full: [], box: box(after), opposite: true })
        if (read.advance) return { ms, seen: viewpoint.lessonHold?.seen }
      }
    }
    const right = time(state)
    assert.ok(right.ms <= 300)
    for (const held of tipped) assert.equal(time(held)?.ms, right.ms, holdOf(held))
  })

  test(`${n}x${n} lesson: a cube left tipped forward after showing its front is asked back`, () => {
    const forward = turnBig(state, 'x')
    const { coach, play, viewpoint } = start()
    play(forward, 3000)
    assert.equal(coach.needsHold, false, 'a camera higher up would see the same')
    viewpoint.showedSide = 4000
    play(forward, 1500)
    assert.equal(coach.needsHold, true)
    play(state, 1500)
    assert.equal(coach.needsHold, false)
  })

  test(`${n}x${n} lesson: a corner toward the camera is no other hold`, () => {
    for (const [held, corner] of [[tipped[1], "y'"], [tipped[2], 'y']]) {
      const { coach } = start()
      const look = (more) => { for (let i = 0; i < 20; i++) coach.read({ at: at += 100, full: [], box: box(held), opposite: true, ...more }) }
      let at = 1000
      look({ corner })
      assert.equal(coach.needsHold, false)
      look()
      assert.equal(coach.needsHold, true, 'the same cube, clearly turned')
    }
  })

  test(`${n}x${n} lesson: Space passes the hold, and a whole-cube turn ends it`, () => {
    const { coach, play, viewpoint } = start()
    play(tipped[1], 1500)
    assert.equal(coach.needsHold, true)
    coach.skipHold()
    play(tipped[1], 1500)
    assert.equal(coach.needsHold, false, 'not asked twice on this turn')
    viewpoint.lessonHold = { want: 'UF', seen: 'UR' }
    new BigFollow({ state: turnBig(state, 'x'), hold: 'FD', phase: 'grasp', recover: true }, undefined, new Map(), viewpoint)
    assert.equal(start(viewpoint).coach.needsHold, false, 'the hold before it says nothing later')
  })
}
