import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { createServer, runnerImport } from 'vite'
import { camera, faces, axes, middles, see } from './cube-view.mjs'

globalThis.localStorage = { language: 'en' }
globalThis.ImageData ??= class { constructor(data, width, height) { Object.assign(this, { data, width, height }) } }
const load = async file => (await runnerImport('./src/' + file + '.ts', { configFile: false })).module
const { BoxReader } = await load('pose/box-reader')
const { paint } = await load('pose/box-colors')
const { Outline } = await load('learn/outline')
const { BoxTiles } = await load('learn/box-turns')
const { BigFollow } = await load('learn/big-follow')
const { Stranger } = await load('learn/stranger')
const { rotate } = await load('tracker')
const { lineTurns, steady } = await load('learn/big-visibility')
const { turnBig } = await load('big-moves')
const { randomTurns } = await load('shuffle')
const { traceBig } = await load('big-moves')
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

for (const n of [5, 7]) test(`${n}x${n} never keeps an outline one tile off, not even where neighbor rows look the same`, () => {
  const outer = n === 5 ? 1.2 : 1.5, tile = 2 / (n - 2 + 2 * outer), spare = 'UBR'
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

test('white needs the tint of the scanned white: not skin, nor glare on blue', () => {
  const read = rgb => paint({ rgb, stable: 1 }, palette)
  assert.equal(read([210, 209, 200]), 'U')
  assert.equal(read([222, 184, 160]), '')
  assert.equal(read([150, 175, 215]), '')
  assert.equal(paint({ rgb: palette[5], stable: .7 }, palette), '')
  palette.slice(1).forEach((c, i) => assert.equal(read(c), faces[i + 1]))
})

for (const n of [5, 7]) test(`${n}x${n} outline follows an uncalibrated cube without guessing unclear colors`, () => {
  let seed = 7
  const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647
  const state = turnBig(solved(n), ...randomTurns(n, 40, rand)), count = n * n
  const paints = Object.fromEntries([...faces].map((f, i) => [f, palette[i]]))
  const outline = { n, on: true, draw() {} }
  const tile = (i, rgb, stable = 1) => ({ i, x: 30, y: 30, rgb, stable })
  const read = tiles => Outline.prototype.see.call(outline, { score: .8, sides: [], tiles })
  assert.equal(read([
    ...palette.map((rgb, i) => tile(i, rgb)),
    tile(6, [222, 184, 160]), tile(7, [250, 250, 250]), tile(8, paints.F, .94),
  ]).slice(0, 9), faces + '...')

  for (const moves of [['U2'], ['U2', 'B']]) {
    const after = turnBig(state, ...moves), coach = new BigFollow({ state, hold: 'UF', phase: 'turn', move: 'U2', nextMoves: ['Rw'] })
    const full = [see(camera({ F: 3, U: 1 }, Math.PI), after, 'F', paints, { outer: n === 7 ? 1.5 : 1 })]
    const box = read([...after].flatMap((c, i) => 'UR'.includes(faces[i / count | 0]) ? [tile(i, paints[c])] : []))
    let answer
    for (let at = 0; at <= 3000; at += 100) {
      answer = coach.read({ at, full, box, opposite: true })
      if (answer.advance || answer.slip) break
    }
    assert.equal(answer.advance, moves.length === 1 ? 1 : undefined)
    if (moves.length === 2) assert.deepEqual(answer.slip, { kind: 'after', move: 'B' })
  }
})

for (const n of [5, 7]) test(`${n}x${n} takes a turn from single tiles of two sides, and no other turn for it`, () => {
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
  for (let k = 0; k < 3; k++) {
    const state = turnBig(solved(n), ...randomTurns(n, 40, random)), after = turnBig(state, 'U2')
    // With its first row alone it could be the whole cube, turned over.
    assert.ok(play(state, 'U2', text(after, 1)) instanceof BigFollow)
    assert.equal(play(state, 'U2', text(after, 3)), 200)
    assert.ok(play(state, 'U2', text(turnBig(state, 'y2'), 3)) instanceof BigFollow)
    for (const move of lineTurns(n)) if (steady(turnBig(state, move), state) !== steady(after, state))
      assert.ok(play(state, 'U2', text(turnBig(state, move), 3)) instanceof BigFollow, move)
    // It names a wrong turn, and one made before they went back.
    const slip = play(state, 'Uw', text(turnBig(state, 'U'), 3))
    assert.equal(slip.current.slip?.move, 'U')
    assert.equal(play(state, 'U2', text(after, 3), { rewound: true }).current.status, 'back')
  }
})

// Two sides of it, `rows` of the second one.
const twoSides = (state, a, b, rows = 9) => {
  const count = state.length / 6, n = Math.sqrt(count)
  return [...state].map((c, i) => {
    const face = faces[i / count | 0], row = i % count / n | 0
    return face === a || face === b && row < rows ? c : '.'
  }).join('')
}

for (const n of [5, 7]) test(`${n}x${n} a covered row at the bottom doesn't hold up a wide turn for long`, () => {
  for (let k = 0; k < 3; k++) {
    const state = turnBig(solved(n), ...randomTurns(n, 40, random)), wide = n === 5 ? 'Dw2' : '3Dw2'
    const asked = (move, made) => {
      const c = new BigFollow({ state, hold: 'UF', phase: 'turn', move, nextMoves: [] }, palette), box = twoSides(steady(turnBig(state, made), state), 'U', 'F', n - 1)
      for (let at = 0; at <= 4000; at += 100) if (c.read({ at, full: [], opposite: true, box }).advance) return at
    }
    const at = asked(wide, wide)
    assert.ok(at >= 200 && at <= 1500, `${at} ms`)
    assert.equal(asked(wide, 'D2'), undefined)
    assert.equal(asked(wide, 'Uw2'), undefined)
    assert.equal(asked(wide, 'y'), undefined)
  }
})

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
  // Nearly solved, single sides look right after wrong turns as well.
  const near = turnBig(solved(n), 'Rw2', 'Uw2'), next = [near, turnBig(near, 'F2')]
  for (const moves of [['U'], ['Uw2'], ['R2'], ['Rw2', 'F2'], ['Lw', 'U2'], ['2R2', 'Uw2'], ['3Rw', 'B2']]) {
    const w = new Stranger()
    for (let i = 0; i < 300; i++) assert.equal(w.read(i * 100, text(turnBig(near, ...moves)), next), false, moves.join(' '))
  }
  // A solved cube from above, read one tile off, has a stripe like the next turn makes.
  if (n === 5) {
    const striped = '.'.repeat(50) + 'U'.repeat(24) + '.' + 'UB...UBBBBUBBBBUBBB.U.BB.' + '.'.repeat(50), cube = solved(5)
    for (const move of lineTurns(5)) for (const then of ['F', "2F'", 'U', 'Rw2']) {
      const w = new Stranger(), next = [cube, turnBig(cube, move), turnBig(cube, move, then)]
      for (let i = 0; i < 150; i++) assert.equal(w.read(i * 100, striped, next), false, move + ' ' + then)
    }
  }
  // One tile off, a side doesn't look like ours.
  const off = [...text(state)].map((_, i) => i % n ? text(state)[i - 1] : '.').join('')
  assert.equal(seenAt([off]), undefined)
})

// The page with Live on, at the first of these turns.
async function open(t, viewport, start, moves, locale = 'en-US') {
  const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
  t.after(() => server.close())
  await server.listen()
  const browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || 'chrome',
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--mute-audio'],
  })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport, locale }), errors = []
  page.setDefaultTimeout(9000)
  page.on('pageerror', e => errors.push(e))
  await page.addInitScript(progress => {
    localStorage.size = '5'
    localStorage['cameraCheck:user'] = '1'
    localStorage.progress ??= JSON.stringify(progress)
    const canvas = Object.assign(document.createElement('canvas'), { width: 480, height: 480 }), pen = canvas.getContext('2d')
    setInterval(() => window.picture && pen.putImageData(window.picture, 0, 0), 45)
    navigator.mediaDevices.getUserMedia = async () => canvas.captureStream(20)
    navigator.mediaDevices.enumerateDevices = async () => []
  }, { start, practice: false, index: 0, palette, route: { moves: moves.join(' '), target: traceBig(start, moves).at(-1), shuffle: true } })
  const show = async state => {
    const { image, top } = draw(state, 'UBR', { outer: 1.2 })
    await page.evaluate(async data => {
      const all = new Uint8ClampedArray(await (await fetch('data:;base64,' + data)).arrayBuffer())
      for (let i = 3; i < all.length; i += 4) all[i] = 255
      window.picture = new ImageData(all, 480, 480)
    }, Buffer.from(image.data).toString('base64'))
    return top.points[12]
  }
  const layout = () => page.evaluate(() => ['.stage', '.primary', '.live-panel', '.live-tools', 'h2'].flatMap(s => {
    const { x, y, width, height } = document.querySelector(s).getBoundingClientRect()
    return [x, y, width, height].map(Math.round)
  }))
  await page.goto(server.resolvedUrls.local[0] + '#5x5')
  await page.locator('[data-action=resume]').click()
  if (!await page.locator('.live-panel').count()) await page.locator('[data-action=live]').click()
  await page.locator('.live-panel video').waitFor()
  if (/ready|bereit/i.test(await page.locator('.primary').innerText())) await page.keyboard.press('Space')
  // However busy this computer is.
  await page.evaluate(async () => {
    const { liveBudget } = await import('/src/learn/live-budget.ts')
    Object.defineProperty(liveBudget, 'slow', { get: () => !!window.slow })
  })
  await page.waitForTimeout(500)
  return Object.assign(page, { errors, show, layout })
}

for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) test(`Live draws what it sees, ${viewport.width} wide`, async t => {
  const start = turnBig(solved(5), ...randomTurns(5, 40, random)), page = await open(t, viewport, start, ['U2', 'Rw', 'U', 'F'])
  const { show, layout, errors } = page, count = selector => page.locator(selector).count()
  const turn = k => page.waitForFunction(text => document.querySelector('.lesson-steps')?.textContent.includes(text), `Shuffle · turn ${k} of 4`)
  await turn(1)
  const steady = await layout(), middle = await show(start)
  // How far the nearest dot is from the middle of the top, in tiles or so.
  const off = () => page.evaluate(([x, y]) => {
    const video = document.querySelector('.live-panel video'), { left, top, width, height } = video.getBoundingClientRect()
    const flipped = !!video.closest('.mirrored') || video.matches('.mirrored')
    const side = Math[getComputedStyle(video).objectFit === 'cover' ? 'max' : 'min'](width, height)
    const at = [left + width / 2 + (flipped ? 240 - x : x - 240) / 480 * side, top + height / 2 + (y - 240) / 480 * side]
    return Math.min(...[...document.querySelectorAll('.live-outline circle')].map(c => {
      const r = c.getBoundingClientRect()
      return Math.hypot(r.x + r.width / 2 - at[0], r.y + r.height / 2 - at[1])
    })) / side * 20
  }, middle)
  await page.waitForFunction(() => document.querySelectorAll('.live-outline circle').length > 35)
  assert.equal(await count('.live-outline polygon'), 3)
  assert.ok(await off() < .3, 'on its tile')
  await page.locator('[data-action=mirror]').click()
  // The drawing goes for a moment if a picture takes long: wait for the next one.
  await page.waitForTimeout(400)
  let far
  for (let i = 0; i < 50 && (far = await off()) === Infinity; i++) await page.waitForTimeout(50)
  assert.ok(far < .3, `mirrored as well, ${far} tiles off`)
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/outline-${viewport.width}.png` })
  assert.deepEqual(await layout(), steady, 'nothing jumps')

  // Off and on again. Space still belongs to the lesson.
  const button = page.locator('.outline-switch')
  await button.click()
  await page.waitForTimeout(500)
  assert.equal(await count('.live-outline *'), 0)
  assert.equal(await button.getAttribute('aria-pressed'), 'false')
  assert.deepEqual(await layout(), steady, 'nothing jumps')
  await turn(1)
  await page.keyboard.press('Space')
  await turn(2)
  await page.keyboard.press('ArrowLeft')
  await page.waitForTimeout(1200)
  await button.click()
  await page.waitForFunction(() => document.querySelectorAll('.live-outline circle').length > 35)
  await turn(1)
  await show(turnBig(start, 'U2'))
  await turn(2)
  // A phone that can't keep up goes on without it.
  await page.waitForFunction(() => document.querySelectorAll('.live-outline circle').length > 35)
  await page.evaluate(() => { window.slow = true })
  await page.waitForTimeout(2500)
  assert.equal(await count('.live-outline *'), 0)
  assert.equal(await button.getAttribute('aria-pressed'), 'true')
  assert.deepEqual(errors, [])
})

for (const [viewport, locale, says] of [
  [{ width: 1280, height: 800 }, 'en-US', /^This doesn’t look like the cube I know\.\s*Scan it again\?$/],
  [{ width: 390, height: 844 }, 'de-DE', /^Das sieht nicht nach dem Würfel aus, den ich kenne\.\s*Neu scannen\?$/],
]) test(`Live says when it is another cube, ${viewport.width} wide`, async t => {
  const start = turnBig(solved(5), ...randomTurns(5, 40, random)), page = await open(t, viewport, start, ['U2', 'Rw', 'U', 'F'], locale)
  const status = page.locator('.live-status'), button = status.locator('button'), place = () => page.locator('.lesson-steps').innerText()
  const first = await place()
  if (locale === 'en-US') await page.evaluate(async () => {
    const { Live } = await import('/src/learn/live.ts')
    const observe = Live.prototype.observe
    Live.prototype.observe = function (...args) {
      window.live = this
      return observe.apply(this, args)
    }
  })
  await page.show(start)
  await page.waitForTimeout(5000)
  const steady = await page.layout()
  assert.equal(await button.count(), 0)
  await page.show(joinedOtherwise(start))
  await button.waitFor({ timeout: 15000 })
  assert.match(await status.innerText(), says)
  assert.deepEqual(await page.layout(), steady, 'nothing jumps')
  // All of it can be read.
  assert.ok(await status.evaluate(s => s.scrollHeight <= s.clientHeight && s.scrollWidth <= s.clientWidth))
  if (locale === 'en-US') {
    const colors = Object.fromEntries([...faces].map((f, i) => [f, palette[i]]))
    const full = [see(camera({ F: 3, U: 1 }, Math.PI), turnBig(start, 'U2'), 'F', colors)]
    await page.evaluate(full => {
      const now = performance.now()
      for (const offset of [0, 100, 200]) window.live.observe({ at: now + offset, full })
    }, full)
    assert.equal(await place(), first, 'a matching side cannot advance while the cube warning is up')
    assert.match(await status.innerText(), says)
  }
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/strange-${viewport.width}.png` })
  // Space and the arrow go on as always, and it says it again there.
  await page.keyboard.press('Space')
  await page.waitForFunction(was => document.querySelector('.lesson-steps').innerText !== was, first)
  assert.equal(await button.count(), 0)
  await page.keyboard.press('ArrowLeft')
  await page.waitForFunction(was => document.querySelector('.lesson-steps').innerText === was, first)
  await button.waitFor({ timeout: 20000 })
  // Our cube again: never mind.
  await page.show(start)
  await button.waitFor({ state: 'detached' })
  await page.show(joinedOtherwise(start))
  await button.waitFor({ timeout: 20000 })
  const address = page.url()
  await button.click()
  await page.locator('.live-panel[data-phase=rescan]').waitFor()
  assert.equal(page.url(), address)
  assert.equal(await place(), first)
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/strange-${viewport.width}-scan.png` })
  assert.deepEqual(page.errors, [])
})

for (const [viewport, locale, says] of [
  [{ width: 1280, height: 800 }, 'en-US', /That was a different turn\. Turn it back, and we go on\./],
  [{ width: 390, height: 844 }, 'de-DE', /Das war ein anderer Zug\. Dreh ihn zurück, dann geht’s weiter\./],
]) test(`Live shows the way back after one turn too many, ${viewport.width} wide`, async t => {
  const start = turnBig(solved(5), ...randomTurns(5, 40, random)), page = await open(t, viewport, start, ['U2', 'Rw', 'U', 'F'], locale)
  const step = k => page.waitForFunction(k => document.querySelector('.lesson-steps').innerText.match(/\d+/)[0] === String(k), k, { timeout: 15000 })
  const words = page.locator('.words'), told = () => page.waitForFunction(text => new RegExp(text).test(document.querySelector('.words').innerText), says.source, { timeout: 15000 })
  await page.show(start)
  await step(1)
  await page.waitForTimeout(1000)
  const steady = await page.layout()
  // Two turns at once: the one asked for and another one.
  await page.show(turnBig(start, 'U2', 'B'))
  await told()
  await step(2)
  assert.match(await page.locator('h2').innerText(), /B′/)
  const same = (a, b) => assert.deepEqual(a.slice(0, 16), b.slice(0, 16), 'nothing jumps')
  same(await page.layout(), steady)
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/extra-${viewport.width}.png` })
  // Turned back, it goes on by itself.
  await page.show(turnBig(start, 'U2'))
  await page.waitForFunction(text => !new RegExp(text).test(document.querySelector('.words').innerText), says.source, { timeout: 15000 })
  await step(2)
  // Another turn instead of the next one. Here Space says that it is back.
  await page.show(turnBig(start, 'U2', 'F2'))
  await told()
  await page.keyboard.press('Space')
  assert.doesNotMatch(await words.innerText(), says)
  await step(2)
  await page.show(turnBig(start, 'U2', 'Rw'))
  await step(3)
  assert.deepEqual(page.errors, [])
})
