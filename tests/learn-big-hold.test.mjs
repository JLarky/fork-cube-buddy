import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { runnerImport } from 'vite'
import { axes, camera, faces, see } from './cube-view.mjs'

const load = async file => (await runnerImport('./src/' + file + '.ts', { configFile: false })).module
const { BigFollow, Viewpoint } = await load('learn/big-follow')
const { turnBig } = await load('big-moves')
const { defaultPalette } = await load('palette')
const paints = Object.fromEntries([...faces].map((f, i) => [f, defaultPalette[i]]))

// Move the camera in the opposite direction to simulate a cube mid-turn.
function halfway(cam, move) {
  const axis = new Vector3(...axes(({ x: 'R', y: 'U', z: 'F' })[move[0]]).out)
  const angle = Math.PI / 4 * (move.endsWith('2') ? 2 : move.endsWith("'") ? -1 : 1)
  const rotated = { ...cam }
  for (const k of ['to', 'x', 'y']) rotated[k] = new Vector3(...cam[k]).applyAxisAngle(axis, angle).toArray()
  return rotated
}

for (const n of [5, 7]) test(`${n}x${n} holds from the camera learned on a layer turn`, () => run(n))
async function run(n) {
  const state = (await readFile(new URL(`./fixtures/big/${n}/state.txt`, import.meta.url), 'utf8')).trim()
  let trial = 7
  let right = 0, wrong = 0, both = 0, total = 0
  for (const [weights, roll] of [[{ B: 2, U: 1 }, Math.PI], [{ F: 2, U: 1 }, Math.PI], [{ U: 3, B: 1 }, .23], [{ L: 2, U: 1 }, 2.8]]) {
    const cam = camera(weights, roll)
    const face = Object.keys(weights)[0], move = face === 'L' ? 'Fw' : 'Rw'
    // Preview mirroring is CSS only. Vary the detection's grid order as well.
    for (const opposite of [true, false]) for (const offset of [0, 1]) {
      const viewpoint = new Viewpoint()
      const read = (screen, cube, sensor = cam, noise = false) => {
        // The same noise on every replay, regardless of when it accepts.
        let seed = ++trial
        const random = () => (seed = seed * 48271 % 2147483647) / 2147483647
        const coach = new BigFollow({ hold: 'UF', ...screen }, defaultPalette, new Map(), viewpoint)
        const visible = [...faces].filter(f => new Vector3(...axes(f).out).dot(new Vector3(...sensor.to)) > 1)
        const side = visible.includes(face) ? face : visible[0]
        for (let at = 0; at <= 500; at += 100) {
          const grid = see(sensor, cube, side, paints, { outer: n === 7 ? 1.5 : 1, turns: (at / 100 + offset) % 4 })
          if (noise) grid.colors = grid.colors.map(rgb => {
            if (random() >= .05) return rgb
            const color = defaultPalette.findIndex(c => c.every((v, i) => v === rgb[i]))
            return defaultPalette[(color + 1 + Math.floor(random() * 5)) % 6]
          })
          const result = coach.read({ at, opposite, full: [grid] })
          if (result.advance) return result.advance
        }
      }
      const before = turnBig(state, move)
      assert.equal(read({ phase: 'turn', state, move }, before), 1)
      for (const axis of 'xyz') for (const tail of ['', "'", '2']) {
        const turn = axis + tail, after = turnBig(before, turn)
        const screen = { phase: 'grasp', before, state: after, nextMoves: [move] }
        const other = tail === '2' ? (axis === 'x' ? 'y2' : 'x2') : axis + (tail ? '' : "'")
        total++
        right += Number(read(screen, after, cam, true) === 1)
        for (const noise of [false, true]) {
          wrong += Number(!!read(screen, before, cam, noise))
          wrong += Number(!!read(screen, before, halfway(cam, turn), noise))
          wrong += Number(!!read(screen, turnBig(before, other), cam, noise))
        }
        both += Number(read(screen, turnBig(after, move)) === 2)
        assert.notEqual(read(screen, turnBig(after, move + "'")), 2)
      }
    }
  }
  console.log({ n, right, wrong, both, total })
  assert.equal(wrong, 0)
  assert.ok(right >= .98 * total)
  assert.equal(both, total)
}

test('a pair resolves a symmetric side, even with gaps, until the camera changes', () => {
  const state = [...faces].map(f => f.repeat(25)).join('')
  const cam = camera({ B: 2, U: 1 }, Math.PI)
  const full = [...'BU'].map(f => see(cam, state, f, paints, { outer: 1 }))
  const viewpoint = new Viewpoint()
  const coach = new BigFollow({ phase: 'grasp', state, hold: 'UF', before: turnBig(state, 'y') }, defaultPalette, new Map(), viewpoint)
  const layer = new BigFollow({ phase: 'turn', state: turnBig(state, "U'"), move: 'U', hold: 'UF' }, defaultPalette, new Map(), viewpoint)
  for (const at of [0, 100, 200]) layer.read({ at, full })
  assert.ok(viewpoint.pose)
  for (const at of [300, 400, 500]) assert.equal(coach.read({ at, full: full.slice(0, 1) }).advance, undefined)
  for (const at of [600, 1300]) assert.equal(coach.read({ at, full }).advance, undefined)
  assert.equal(coach.read({ at: 2100, full }).advance, 1)
  coach.interrupt()
  assert.equal(viewpoint.pose, undefined)
})
