import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runnerImport } from 'vite'
import { camera, faces, axes, middles, see } from './cube-view.mjs'

globalThis.localStorage = { language: 'en' }
globalThis.ImageData ??= class { constructor(data, width, height) { Object.assign(this, { data, width, height }) } }
const load = async file => (await runnerImport('./src/' + file + '.ts', { configFile: false })).module
const { BoxReader } = await load('pose/box-reader')
const { Boxes } = await load('pose/box')
const { paint } = await load('pose/box-colors')
const { BoxTiles } = await load('learn/box-turns')
const { BigFollow } = await load('learn/big-follow')
const { Stranger } = await load('learn/stranger')
const { rotate } = await load('tracker')
const { lineTurns, steady } = await load('learn/big-visibility')
const { turnBig } = await load('big-moves')
const { randomTurns } = await load('shuffle')
const palette = [[215, 214, 205], [205, 50, 52], [20, 150, 85], [215, 195, 45], [240, 110, 40], [25, 95, 185]]
let seed = 7
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0)

// A simple picture: colored tiles, dark lines and darker holes between them.
function draw(state, sides, { roll = Math.PI, focal = 1.05, outer, move = 0, hand } = {}) {
  const n = Math.sqrt(state.length / 6), w = 480, far = 6.5, data = new Uint8ClampedArray(w * w * 4).fill(40)
  const cam = camera({ U: 1.1 + move, B: .9, R: .6 }, roll, w * focal / far, far), at = middles(n, outer), points = []
  for (const f of sides) {
    const { out, right, down } = axes(f)
    if (f === 'U') for (let i = 0; i < n * n; i++) {
      const p = out.map((v, k) => v + right[k] * at[i % n] + down[k] * at[Math.floor(i / n)]), z = far - dot(p, cam.to) / far
      points.push([240 + dot(p, cam.x) * cam.scale / z, 240 + dot(p, cam.y) * cam.scale / z])
    }
    const ray = axis => [dot(cam.to, axis), dot(cam.x, axis) / cam.scale, dot(cam.y, axis) / cam.scale]
    const [z, zx, zy] = ray(out), [r, rx, ry] = ray(right), [d, dx, dy] = ray(down), half = (n - 2 + 2 * outer) / 2
    for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
      const a = x - 240, b = y - 240, t = (1 - z) / (-z / far + a * zx + b * zy)
      const u = r + t * (-r / far + a * rx + b * ry), v = d + t * (-d / far + a * dx + b * dy)
      if (Math.abs(u) >= 1 || Math.abs(v) >= 1) continue
      const l = u * half + n / 2, m = v * half + n / 2, near = q => Math.abs(q - Math.max(1, Math.min(n - 1, Math.round(q))))
      const [sx, sy] = [near(l), near(m)], light = sx + sy < .16 ? .2 : Math.min(sx, sy) < .05 ? .7 : 1
      const [i, j] = [l, m].map(q => Math.max(0, Math.min(n - 1, Math.floor(q))))
      const c = palette[faces.indexOf(state[faces.indexOf(f) * n * n + j * n + i])]
      for (let k = 0; k < 3; k++) data[4 * (y * w + x) + k] = c[k] * light
    }
  }
  const spot = p => {
    const z = far - dot(p, cam.to) / far
    return [240 + dot(p, cam.x) * cam.scale / z, 240 + dot(p, cam.y) * cam.scale / z]
  }
  const { out, right, down } = axes('U'), on = (u, v) => spot(out.map((o, k) => o + u * right[k] + v * down[k]))
  draw.top = (u, v) => Array.from({ length: n * n }, (_, i) => on(at[i % n] + u, at[Math.floor(i / n)] + v))
  draw.corners = [on(-1, -1), on(1, -1), on(1, 1), on(-1, 1)]
  // Skin beside the cube and over a corner of it.
  if (hand) {
    const [cx, cy] = on(1.25, 1.1)
    for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) if (Math.hypot(x - cx, y - cy) < 45) data.set([205, 150, 125], 4 * (y * w + x))
  }
  return { image: new ImageData(data, w, w), top: { points, colors: points.map(() => [0, 0, 0]), confidence: 1, outer } }
}
const spell = (view, n) => {
  const letters = Array(6 * n * n).fill('.')
  for (const t of view.tiles) letters[t.i] = paint(t, palette) || '.'
  return letters.join('')
}
const solved = n => [...faces].map(f => f.repeat(n * n)).join('')

for (const n of [5, 7]) test(`${n}x${n} reads the sides next to the one the scanner found, and goes on without it`, () => {
  const state = turnBig(solved(n), ...randomTurns(n, 40, random)), outer = n === 5 ? 1.2 : 1.5, reader = new BoxReader(n)
  for (let i = 0; i < 4; i++) {
    const { image, top } = draw(state, 'UBR', { outer, move: i * .01 })
    const view = reader.read(image, i ? [] : [top], {}, i * 100, 1e9)
    assert.ok(view, `picture ${i}`)
    const tiles = new BoxTiles([...spell(view, n)].flatMap((c, i) => c === '.' ? [] : { i, c }))
    assert.ok(tiles.count > 1.7 * n * n, `${tiles.count} tiles`)
    assert.equal(tiles.misses(state), 0)
    assert.equal(view.sides.length, 3)
  }
  // Nothing there: say nothing.
  const empty = new ImageData(new Uint8ClampedArray(480 * 480 * 4).fill(90), 480, 480)
  assert.equal(reader.read(empty, [], {}, 400, 1e9), undefined)
})

test('7x7 never keeps an outline one tile off, even where neighbor rows look the same', () => {
  const n = 7, outer = 1.5, tile = 2 / (n - 2 + 2 * outer), spare = 'UBR'
  let kept = 0
  const cubes = [['Rw'], ['Uw', 'Rw2'], ['F2', 'Rw', 'U'], ['Lw', 'Bw2'], ['3Rw', 'Uw2']]
  for (const [k, turns] of cubes.entries()) {
    const state = turnBig(solved(n), ...turns), { image, top } = draw(state, spare, { outer, hand: k % 2 })
    const right = view => {
      if (!view) return
      const tiles = new BoxTiles([...spell(view, n)].flatMap((c, i) => c === '.' ? [] : { i, c }))
      // Where the top's middle really is, a tile of the outline must be.
      const off = Math.min(...view.tiles.map(t => Math.hypot(t.x - top.points[n * n >> 1][0], t.y - top.points[n * n >> 1][1])))
      assert.ok(off < 5 && tiles.misses(state) <= 1, `${turns}: ${tiles.misses(state)} of ${tiles.count} wrong`)
      const ends = view.sides.flat(), corners = draw.corners, [a, b] = corners
      const half = Math.hypot(a[0] - b[0], a[1] - b[1]) * tile / 4
      assert.ok(corners.every(([x, y]) => ends.some(([u, v]) => Math.hypot(x - u, y - v) < half)), `${turns}: ends where the cube ends`)
      kept++
    }
    // The scanner took one row too far, any way.
    for (const [u, v] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const reader = new BoxReader(n), wrong = { ...top, points: draw.top(u * tile, v * tile) }
      for (let i = 0; i < 2; i++) right(reader.read(image, [wrong], {}, i * 100, 1e9, palette))
    }
    // The last picture left it one tile off, along any edge of the cube.
    const first = new BoxReader(n)
    first.read(image, [top], {}, 0, 1e9, palette)
    const { last } = first.boxes
    if (last) for (const [x, y, z] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const reader = new BoxReader(n), t = last.t.clone().set(x * tile, y * tile, z * tile).applyQuaternion(last.q).add(last.t)
      Object.assign(reader.boxes, { last: { ...last, t }, at: 0 })
      for (let i = 1; i < 3; i++) right(reader.read(image, [], {}, i * 100, 1e9, palette))
    }
  }
  assert.ok(kept > 50, `${kept} outlines`)
})

for (const n of [5, 7]) test(`${n}x${n} finds a cube by its holes when the scanner reads no side, and ignores a picture that cuts it off`, () => {
  const state = turnBig(solved(n), 'Rw', 'U2'), outer = n === 5 ? 1.2 : 1.5, { image, top } = draw(state, 'UBR', { outer })
  const frame = { n, outer, camera: { cx: 240, cy: 240, focal: 504 } }, look = holes => new Boxes().update(image, frame, [], 0, undefined, Infinity, undefined, holes)
  assert.equal(look([]), undefined)
  assert.ok(look([top]).score >= .35) // good enough to show
  // Holes somewhere else don't make two sides.
  assert.equal(look([{ ...top, points: top.points.map(([x, y]) => [x / 3 + 20, y / 3 + 20]) }]), undefined)

  const reader = new BoxReader(n)
  assert.ok(reader.read(image, [top], {}, 0, 1e9, palette))
  assert.equal(reader.read(image, [], { area: { x: .5, y: .5, side: .25 } }, 100, 1e9, palette), undefined)
  assert.ok(reader.read(image, [], {}, 200, 1e9, palette))
})

test('7x7 takes a turn from single tiles of two sides, and no other turn for it', () => {
  const n = 7
  const all = [...solved(n)].map((_, i) => i), count = n * n
  // The top and the first rows of the back, as `rows` of it stay uncovered.
  const text = (state, rows) => all.map(i => {
    const back = i >= 5 * count
    return i < count || back && i - 5 * count < rows * n ? state[i] : '.'
  }).join('')
  const play = (state, move, box, more) => {
    const c = new BigFollow({ state, hold: 'UF', phase: 'turn', move, nextMoves: [], ...more }, palette)
    for (let at = 0; at <= 3000; at += 100) if (c.read({ at, full: [], opposite: true, box }).advance) return at
    return c
  }
  const state = turnBig(solved(n), ...randomTurns(n, 40, random)), after = turnBig(state, 'U2')
  // With its first row alone it could be the whole cube, turned over.
  assert.ok(play(state, 'U2', text(after, 1)) instanceof BigFollow)
  assert.equal(play(state, 'U2', text(after, 3)), 200)
  assert.ok(play(state, 'U2', text(turnBig(state, 'y2'), 3)) instanceof BigFollow)
  for (const move of ["U", "D2", "3Uw", "R"])
    assert.ok(play(state, 'U2', text(turnBig(state, move), 3)) instanceof BigFollow, move)
  // It names a wrong turn, and one made before they went back.
  const slip = play(state, 'Uw', text(turnBig(state, 'U'), 3))
  assert.equal(slip.current.slip?.move, 'U')
  assert.equal(play(state, 'U2', text(after, 3), { rewound: true }).current.status, 'back')
})

// Two sides of it, `rows` of the second one.
const twoSides = (state, a, b, rows = 9) => {
  const count = state.length / 6, n = Math.sqrt(count)
  return [...state].map((c, i) => {
    const face = faces[i / count | 0], row = i % count / n | 0
    return face === a || face === b && row < rows ? c : '.'
  }).join('')
}

for (const n of [5, 7]) test(`${n}x${n} a side that looks right is not enough on a cube one turn further, and it names that turn`, () => {
  const state = turnBig(solved(n), ...randomTurns(n, 40, random)), cam = camera({ F: 3, U: 1 }, Math.PI), paints = Object.fromEntries([...faces].map((f, i) => [f, palette[i]]))
  const play = (move, made, { box = true, ...more } = {}) => {
    const c = new BigFollow({ state, hold: 'UF', phase: 'turn', move, nextMoves: ['Rw'], ...more }, palette), now = turnBig(state, ...made)
    // The front alone doesn't show the turn at the back.
    for (let at = 0; at <= 3000; at += 100) {
      const read = c.read({ at, full: [see(cam, now, 'F', paints, { outer: n === 7 ? 1.5 : 1 })], opposite: true, box: box ? twoSides(now, 'U', 'R') : undefined })
      if (read.advance) return { advance: read.advance }
      if (read.status === 'slip') return { ...read.slip, at }
    }
    return {}
  }
  assert.deepEqual(play('U2', ['U2']), { advance: 1 })
  for (const extra of ['B', "B'", 'B2']) {
    assert.deepEqual(play('U2', ['U2', extra], { box: false }), { advance: 1 }, 'the front can’t know')
    const { advance, kind, move, at } = play('U2', ['U2', extra])
    assert.deepEqual([advance, kind, move], [undefined, 'after', extra])
    assert.ok(at <= 2500, `${at} ms`)
    // Another turn instead of the one asked for.
    assert.deepEqual({ ...play('U2', [extra]), at: 0 }, { kind: 'other', move: extra, at: 0 })
    // Lessons go on from there by themselves, and after going back it may be right.
    for (const more of [{ recover: true }, { rewound: true }]) assert.notEqual(play('U2', ['U2', extra], more).kind, 'after')
  }
  // On the way, not wrong.
  for (const made of [['U2', 'Rw'], ['U'], ["U'"]]) assert.ok(!['after', 'other'].includes(play('U2', made).kind), made.join(' '))
  assert.ok(!play('U2', ['U2', 'Rw2']).kind, 'more of the next turn')
})

for (const n of [5, 7]) test(`${n}x${n} waits when one exposed tile repeatedly shows an extra turn`, () => {
  const state = solved(n), after = turnBig(state, 'R'), extra = turnBig(after, 'U'), count = n * n
  const visible = cube => [...cube].map((c, i) => {
    const face = faces[i / count | 0], pos = i % count
    return face === 'D' || face === 'F' && (pos >= n || pos === 0) ? c : '.'
  }).join('')
  const normal = visible(after), wrong = visible(extra)
  assert.equal([...wrong].filter((c, i) => c !== normal[i]).length, 1)
  const follow = () => new BigFollow({ state, hold: 'UF', phase: 'turn', move: 'R' }, palette)
  const replay = (coach, boxes) => boxes.map((box, i) => coach.read({ at: 100 * i, full: [], box }).advance)
  assert.deepEqual(replay(follow(), [normal, normal, wrong]), [undefined, undefined, 1], 'a single misread does not delay the right turn')
  assert.deepEqual(replay(follow(), [wrong, wrong, wrong, wrong]), Array(4).fill(undefined))
  const coach = follow()
  assert.equal(replay(coach, [wrong, wrong, wrong, normal, normal, normal]).at(-1), 1, 'the right cube can still pass')
})

for (const n of [5, 7]) test(`${n}x${n} waits for an extra turn seen in repeated half-weight mismatches`, async () => {
  const state = (await readFile(new URL(`./fixtures/big/${n}/state.txt`, import.meta.url), 'utf8')).trim()
  const after = turnBig(state, 'U2'), extra = turnBig(after, 'B')
  const onBack = i => i >= 5 * n * n
  const witness = [...extra].findIndex((c, i) => onBack(i) && ['RL', 'LR', 'UD', 'DU'].includes(c + after[i]))
  const visible = cube => [...cube].map((c, i) =>
    'URB'.includes(faces[Math.floor(i / (n * n))]) && (after[i] === extra[i] || i === witness) ? c : '.').join('')
  const normal = visible(after), wrong = visible(extra)
  assert.equal(BoxTiles.from(wrong).misses(after), 0.5)
  const replay = boxes => {
    const coach = new BigFollow({ state, hold: 'UF', phase: 'turn', move: 'U2' }, palette)
    return boxes.map((box, i) => coach.read({ at: 100 * i, full: [], box }).advance)
  }
  assert.deepEqual(replay([normal, normal, normal]), [undefined, undefined, 1])
  assert.deepEqual(replay([normal, normal, wrong]), [undefined, undefined, 1])
  assert.deepEqual(replay([wrong, wrong, wrong]), [undefined, undefined, undefined])
})

// The same six sides, but one of them sits another way round.
const joinedOtherwise = state => {
  const count = state.length / 6
  return state.slice(0, count) + rotate([...state.slice(count, 2 * count)], 1).join('') + state.slice(2 * count)
}

for (const n of [5, 7]) test(`${n}x${n} notices a cube that isn't ours by two sides, and no turn is taken for one`, () => {
  const count = n * n, state = turnBig(solved(n), ...randomTurns(n, 40, random)), states = [state, turnBig(state, 'Rw'), turnBig(state, 'Rw', 'U')]
  // The top, the back and the right, with a few tiles covered.
  const text = state => [...state].map((c, i) => [0, 1, 5].includes(Math.floor(i / count)) && i % 7 ? c : '.').join('')
  const seenAt = (texts, times = 150) => {
    const w = new Stranger()
    for (let i = 0; i < times; i++) if (w.read(i * 100, texts[i % texts.length], states)) return i * 100
  }
  const other = text(joinedOtherwise(state)), at = seenAt([other])
  assert.ok(at >= 3000 && at < 12000, `${at} ms`)
  assert.equal(seenAt([...Array(9).fill(other), text(state)]), undefined, 'ours in between')
  assert.equal(seenAt([other], 30), undefined, 'not at once')
  for (const s of states) assert.equal(seenAt([text(s)]), undefined)
  for (const move of lineTurns(n)) assert.equal(seenAt([text(turnBig(state, move))], 60), undefined, move)
  // One tile off, a side doesn't look like ours.
  const off = [...text(state)].map((_, i) => i % n ? text(state)[i - 1] : '.').join('')
  assert.equal(seenAt([off]), undefined)
})

test('an outline that sees the expected turn cannot override a side still showing the old cube', async () => {
  const n = 5
  const state = (await readFile(new URL('./fixtures/big/5/state.txt', import.meta.url), 'utf8')).trim()
  const wanted = turnBig(state, 'Rw')
  const paints = Object.fromEntries([...faces].map((face, i) => [face, palette[i]]))
  const coach = new BigFollow({ state, hold: 'UF', phase: 'turn', move: 'Rw' }, palette)
  const picture = camera({ U: 1, F: 2 }, Math.PI)
  const current = see(picture, wanted, 'F', paints)
  const stale = see(picture, state, 'F', paints)
  for (let i = 0; i < 5; i++) {
    assert.equal(coach.read({ at: i * 100, full: [stale], box: wanted }).advance, undefined)
  }
  assert.equal(coach.read({ at: 500, full: [current], box: wanted }).advance, 1)
})
