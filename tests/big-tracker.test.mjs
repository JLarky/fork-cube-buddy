import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runnerImport } from 'vite'
import { axes, camera, faces, project, see, striped } from './cube-view.mjs'
import { solidPicture } from './solid-picture.mjs'

// Scanning a 7x7 from what a camera would find in each picture, up to the
// review: which cubes one side at a time is enough for, and what to ask then.
const element = () => ({ setAttribute() {}, append() {}, appendChild() {}, style: {}, getContext: () => ({}) })
globalThis.localStorage = { language: 'en' }
globalThis.document = { createElementNS: element, createElement: element, documentElement: {} }
globalThis.window = { addEventListener() {} }
globalThis.fetch = async () => ({ arrayBuffer: () => readFile('src/engine.wasm') })
const load = async (file) => (await runnerImport(file, { configFile: false })).module
const { createEngine } = await load('./src/engine.ts')
const { BigSetup } = await load('./src/big.ts')
const { traceBig } = await load('./src/big-moves.ts')
const { randomTurns } = await load('./src/shuffle.ts')
const { daylight, difference } = await load('./src/palette.ts')
const engine = await createEngine()

const day = { U: [239, 239, 231], R: [211, 25, 31], F: [15, 168, 80], D: [246, 209, 29], L: [247, 105, 14], B: [19, 82, 219] }
const lamp = Object.fromEntries(Object.entries(day).map(([f, c]) => [f, c.map((v, i) => Math.round(v * [0.85, 0.71, 0.57][i]))]))
const solved = [...faces].map((f) => f.repeat(49)).join('')

function scan(state, seed = 7, lights = [day, lamp]) {
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
  const nothing = () => {}
  const setup = new BigSetup(engine, { changed: nothing, speak: nothing, cancel: nothing, show: nothing }, 7)
  const run = { setup, prompt: undefined, random }
  setup.render = nothing
  setup.scanner = { update: (p) => (run.prompt = p), dispose: nothing }
  // One picture of these sides, turned any way and in changing light.
  run.show = (sides) => {
    const cam = run.cam = camera(Object.fromEntries([...sides].map((f) => [f, 0.8 + 0.4 * random()])), random() * 6.28)
    const views = [...sides].map((f) =>
      see(cam, state, f, lights[Math.floor(random() * lights.length)], { turns: Math.floor(random() * 4), noise: 24, random }))
    setup.nextAttempt = 0
    if (setup.mode === 'scan') setup.observe(views, false)
  }
  run.round = () => [...'FRBLUD'].forEach((f) => [1, 2, 3].forEach(() => run.show(f)))
  return run
}

test('a mixed 7x7 needs only one side at a time', () => {
  for (const seed of [1, 2, 3]) {
    const run = scan('')
    const state = traceBig(solved, randomTurns(7, 60, run.random)).at(-1)
    const real = scan(state, seed)
    real.round()
    assert.equal(real.setup.mode, 'review')
    assert.equal(real.setup.state, state)
  }
})

test('stripes seen one side at a time ask for two sides, and never finish', () => {
  const run = scan(striped)
  for (let i = 0; i < 6; i++) {
    run.round()
    assert.equal(run.setup.mode, 'scan')
    assert.match(run.prompt.title, /two sides at once/)
    assert.match(run.prompt.hint, /like the small one, with the \w+ and \w+ centers/)
    assert.equal(run.prompt.uncertain, '')
    assert.ok(run.prompt.both && run.prompt.several && run.prompt.loose.length > 2)
  }
  run.setup.action('review-scan')
  assert.equal(run.setup.mode, 'scan')
})

test('the edges asked for lead to the right cube', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const run = scan(striped, seed * 1000)
    run.round()
    const asked = []
    for (let i = 0; i < 30 && run.setup.mode === 'scan'; i++) {
      const { seam } = run.setup.draft
      assert.equal(seam.length, 2)
      if (asked.at(-1) !== seam) asked.push(seam)
      run.show(seam)
    }
    assert.equal(run.setup.mode, 'review', `seed ${seed}: ${asked}`)
    assert.equal(run.setup.state, striped)
    // Each edge once, then the next.
    assert.equal(new Set(asked).size, asked.length)
    assert.ok(asked.length > 1)
  }
})

// All sides are settled but the yellow one.
function onlyYellowLeft(seed) {
  const run = scan(striped, seed, [day])
  run.round()
  for (const pair of ['FR', 'RB', 'BL', 'LF', 'UF', 'UR', 'UB', 'UL'].flatMap((p) => [p, p, p])) run.show(pair)
  assert.equal(run.setup.draft.loose, 'D')
  assert.match(run.prompt.both, /D/)
  assert.equal(run.prompt.asked, 'D')
  assert.equal(run.prompt.hint, 'Show the side with the yellow center together with any side next to it.')
  return run
}

test('two settled sides are named, and never held', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const run = onlyYellowLeft(seed * 500)
    for (const sides of ['FR', 'RF', 'UF', 'BL', 'F', 'R', 'U']) {
      run.show(sides)
      const { text, edge } = run.prompt.advice(false)
      assert.match(text, /yellow/i)
      assert.doesNotMatch(text, /hold|equally/i)
      if (sides === 'FR') assert.match(text, /^That’s green and red\. Now show yellow too\./)
      if (sides === 'U') assert.equal(text, 'That’s white. Now show yellow with a side next to it.')
      if (sides === 'F') assert.match(text, /^I see green\. Now tilt it until yellow shows too\./)
      assert.equal(!!edge, sides !== 'U')
      if (!edge) continue
      // The marked edge is where the yellow side really is.
      const near = [...sides].map((f) => project(run.cam, axes(f).out.map((v, i) => v + axes('D').out[i])))
      const middle = [0, 1].map((k) => (edge[0][k] + edge[1][k]) / 2)
      assert.ok(near.some((p) => Math.hypot(p[0] - middle[0], p[1] - middle[1]) < 12), `${sides} ${near} ${middle}`)
      const other = run.prompt.advice(true).text
      assert.equal(/left|right/.test(text), other !== text)
    }
    run.show('D')
    assert.equal(run.prompt.advice(false).text, 'I see yellow. Now tilt it until a side next to it shows too.')
    // Every neighbor settles it.
    for (const pair of ['RD', 'FD', 'LD', 'BD']) {
      const last = onlyYellowLeft(seed * 500 + 1)
      last.show(pair)
      if (last.setup.mode === 'scan') assert.match(last.prompt.advice(false).text, /yellow! Hold it there/)
      for (let i = 0; i < 6 && last.setup.mode === 'scan'; i++) last.show(pair)
      assert.equal(last.setup.mode, 'review')
      assert.equal(last.setup.state, striped)
    }
  }
})

test('any two sides at a time finish with the right cube, too', () => {
  const pairs = [...faces].flatMap((a, i) => [...faces].filter((b, j) => j > i && j % 3 !== i % 3).map((b) => a + b))
  for (let seed = 1; seed <= 12; seed++) {
    const run = scan(striped, seed * 77)
    for (let i = 0; i < 60 && run.setup.mode === 'scan'; i++) run.show(pairs[(i * 5) % 12])
    assert.equal(run.setup.mode, 'review')
    assert.equal(run.setup.state, striped)
  }
})

test('lamp light gives the same colors as daylight', () => {
  const side = [...'URUFULUDUB']
  const [a, b] = [day, lamp].map((paint) => daylight(side.map((c) => paint[c])))
  a.forEach((c, i) => assert.ok(difference(c, b[i]) < 6, `${side[i]}: ${c} ${b[i]}`))
  // Not without white: orange and yellow stay as they are.
  const warm = [...'LDLDLDLRF'].map((c) => day[c])
  assert.deepEqual(daylight(warm), warm)
})

const { scanBig, LiveScan } = await load('./src/locate.ts')

// Isolate the fallback with dim intersections but no lines at all. The
// optional continuation puts the supposed right edge inside a second face.
function junctionImage(n, continued = false) {
  const width = 240, data = new Uint8ClampedArray(width ** 2 * 4)
  const step = 24, outer = n === 7 ? 36 : 24
  const half = step * (n - 2) / 2 + outer
  const inside = (i) => Math.abs(i) < half
  const hole = (i) => Math.abs(i) <= half - outer && Math.abs(i) % step === step / 2
  for (let y = -120; y < 120; y++)
    for (let x = -120; x < 120; x++) {
      if (!inside(y) || !(inside(x) || (continued && x > 0))) continue
      const wrong = x < outer - half && y < outer - half
      const c = hole(x) && hole(y) ? [10, 10, 10] : wrong ? day.L : day.F
      data.set(c, 4 * ((y + 120) * width + x + 120))
    }
  return { width, height: width, data }
}

for (const n of [5, 7])
  test(`junctions on a ${n}x${n} need four boundaries and a second matching picture`, () => {
    const missed = { detectBig: () => [], tileSize: () => 0 }
    const read = (image) => scanBig(missed, image, n, {}).full
    const picture = junctionImage(n)
    const [face] = read(picture)
    assert.ok(face.junction)
    assert.deepEqual(face.colors, [day.L, ...Array(n * n - 1).fill(day.F)])
    assert.deepEqual(read(junctionImage(n, true)), [])
    const hit = { ...face, junction: false }
    assert.deepEqual(scanBig({ detectBig: () => [hit] }, picture, n, {}).full, [hit])
    const setup = new BigSetup(engine, {}, n)
    setup.observe([face], false)
    setup.observe([face], true) // Capture repeats the last frame
    assert.deepEqual(setup.samples, {})
    setup.observe([{ ...face, colors: Array(n * n).fill(day.F) }], true)
    setup.observe(read(picture), true)
    assert.deepEqual(setup.samples, {})
    setup.observe(read(picture), false)
    assert.deepEqual(setup.samples.F, face.colors)
  })

const { Setup } = await load('./src/setup.ts')

for (const n of [3, 5, 7]) {
  const start = [...faces].map(f => f.repeat(n * n)).join('')
  const read = (f, state = start, paints = day) => see(camera({ [f]: 1 }, 0), state, f, paints)
  function scanner(check) {
    const s = n === 3
      ? new Setup(engine, {}, 'scan', check, false, undefined, 'Use this cube')
      : new BigSetup(engine, {}, n, check)
    s.render = () => {}
    return s
  }
  function show(s, order, state = start, paints = day) {
    for (const f of order)
      for (let i = 0; i < 2 && s.mode === 'scan'; i++) s.observe([read(f, state, paints)], false)
  }

  test(`a solved ${n}x${n} can leave any side until last, with two readings of the other five`, () => {
    for (const last of faces) {
      const order = faces.replace(last, '')
      const s = scanner()
      show(s, order.slice(0, 4))
      assert.equal(s.mode, 'scan')
      const fifth = read(order[4])
      s.observe([fifth], false)
      s.observe([fifth], true)
      assert.equal(s.mode, 'scan', 'Capture of the same frame cannot confirm the side')
      s.observe([read(order[4])], false)
      assert.equal(s.mode, 'review', last)
      assert.equal(s.state, start)
      assert.ok(s.filled && s.live.on)
      assert.equal(s.centers.length, 6)
    }
    const check = scanner({ timeline: [start], current: 0 })
    show(check, 'FRBLU')
    assert.equal(check.mode, 'scan')
  })

  test(`no five-side shortcut on a ${n}x${n} with a hidden cycle, solved belt or a doubtful tile`, () => {
    const middle = (n + 1) / 2
    const belt = traceBig(start, [middle + 'R2', 'F2', middle + 'R2', 'F2']).at(-1)
    const hidden = traceBig(start, "D L2 F2 R R U' R U R U R U' R' U' R2 R' F2 L2 D'".split(' ')).at(-1)
    assert.equal(belt.slice(n*n, 3*n*n) + belt.slice(4*n*n), start.slice(n*n, 3*n*n) + start.slice(4*n*n))
    assert.equal(hidden.slice(0, 3*n*n), start.slice(0, 3*n*n))
    for (const [state, order, paints] of [
      [belt, 'FRBLU', day],
      [belt, 'FRBLU', { ...day, D: [237, 226, 212] }],
      [hidden, 'URFLB', day],
    ]) {
      assert.notEqual(state, start)
      const s = scanner()
      show(s, order, state, paints)
      assert.equal(s.mode, 'scan')
    }
    for (const [f, other] of [['R', day.L], ['R', [220, 51, 30]], ['U', [237, 226, 212]],
      ['F', [255, 255, 255]], ['F', [187, 136, 96]], ['F', [0, 0, 0]]]) {
      const s = scanner()
      const v = read(f)
      v.colors[0] = other
      s.observe([v], false)
      show(s, f === 'R' ? 'RUFDB' : 'FRBLU')
      assert.equal(s.mode, 'scan', 'one bad tile must survive later clean readings')
    }
  })
}

test('Live tries junctions after two misses, keeps confirming and respects the frame budget', t => {
  t.mock.method(performance, 'now', () => 500)
  const live = new LiveScan()
  const image = junctionImage(5)
  const engine = { detectBig: () => [], tileSize: () => 0 }
  const read = (start = 500) => live.read(engine, image, 5, {}, start).full
  assert.deepEqual(read(), [])
  assert.deepEqual(read(), [])
  assert.deepEqual(read(400), [], 'a slow primary scan has used the available time')
  assert.ok(read()[0].junction)
  assert.ok(read()[0].junction)
  const primary = { ...read()[0], junction: false }
  engine.detectBig = () => [primary]
  assert.deepEqual(read(), [primary])
  engine.detectBig = () => []
  assert.deepEqual(read(), [])
})

for (const n of [5, 7]) {
  // One turn from solved: single sides fit two cubes.
  const start = traceBig([...faces].map((f) => f.repeat(n * n)).join(''), 'U').at(-1)
  const look = (weights, options, pair, state = start) =>
    scanBig(engine, solidPicture(state, weights, day, options), n, { area: options?.area, pair }).full
  function almost() {
    const nothing = () => {}
    const s = new BigSetup(engine, { changed: nothing, speak: nothing, cancel: nothing, show: nothing }, n)
    s.render = nothing
    for (const f of 'FRBLUD')
      for (const roll of [0.2, 0.25]) {
        s.nextAttempt = 0
        s.observe(look({ [f]: 1 }, { roll }), false)
      }
    assert.equal(s.mode, 'scan')
    assert.ok(s.draft.seam && s.draft.alternatives > 1)
    return s
  }

  test(`the side beside a solid one on a ${n}x${n} is read with any lens, crop and outer rows`, () => {
    const crop = { x: 0.56, y: 0.44, side: 0.5 }
    for (const options of [{}, { lens: 0.72 }, { lens: 0.9 }, { lens: 1.7 }, { area: crop }, { area: crop, lens: 0.9 },
      ...(n === 7 ? [{ outer: 1.3 }, { outer: 1.65 }, { outer: 1.3, lens: 0.9 }] : [])]) {
      const views = look({ U: 1, R: 0.8 }, options, true)
      assert.equal(views.length, 2, JSON.stringify(options))
      assert.ok(views[1].neighbor)
      // Centers and colors are those of the two sides, whichever way up.
      for (const d of views) {
        const colors = d.colors.map((c) => Object.keys(day).find((f) => difference(day[f], c) < 14))
        const f = colors[(n * n - 1) / 2]
        assert.ok(f === 'U' || f === 'R')
        const real = [...start.slice(faces.indexOf(f) * n * n).slice(0, n * n)]
        assert.deepEqual([...colors].sort(), real.sort())
      }
    }
    assert.ok(look({ U: 1, R: 0.8 }, {}, false).length < 2, 'only when two sides are asked for')
    assert.equal(look({ R: 1 }, {}, true).length, 1, 'no neighbor in view')
  })

  test(`two pictures of a pair settle an almost solved ${n}x${n}, one or a wrong one does not`, () => {
    const s = almost()
    const pair = look({ U: 1, R: 0.8 }, { roll: 0.3 }, true)
    s.observe(pair, false)
    s.observe(pair, true) // Capture repeats the last frame
    assert.equal(s.mode, 'scan')
    const letters = [...start]
    letters[faces.indexOf('R') * n * n + n * n - 2] = 'L'
    const wrong = look({ U: 1, R: 0.8 }, { roll: 0.32 }, true, letters.join(''))
    assert.equal(wrong.length, 2)
    s.observe(wrong, false)
    s.observe(look({ U: 1, R: 0.8 }, { roll: 0.34 }, true), false)
    assert.equal(s.mode, 'scan', 'the wrong picture starts it over')
    s.observe(look({ U: 1, R: 0.8 }, { roll: 0.36 }, true), false)
    assert.equal(s.mode, 'review')
    assert.equal(s.state, start)
    assert.equal(s.flagged, '')
  })

  test(`an almost solved ${n}x${n} can go to the review with the unsure sides marked`, () => {
    const s = almost(), { loose } = s.draft
    s.action('review-rotation')
    assert.equal(s.mode, 'review')
    assert.equal(s.flagged, loose)
    assert.deepEqual(engine.bigProblems(s.state), [])
  })
}
