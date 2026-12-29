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
    setup.collection.nextAttempt = 0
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
    assert.match(run.prompt.hint, /the small one<.*these<\/span>, with the \w+ and \w+ centers/)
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
      const { seam } = run.setup.collection.draft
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
  assert.equal(run.setup.collection.draft.loose, 'D')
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

const { scanBig, LiveScan, Zoom } = await load('./src/locate.ts')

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
    assert.deepEqual(setup.collection.samples, {})
    setup.observe([{ ...face, colors: Array(n * n).fill(day.F) }], true)
    setup.observe(read(picture), true)
    assert.deepEqual(setup.collection.samples, {})
    setup.observe(read(picture), false)
    assert.deepEqual(setup.collection.samples.F, face.colors)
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

const { PairFitter } = await load('./src/pose/pair-fit.ts')
const { clearestPair, rivals } = await load('./src/rivals.ts')
const { pairPrompt } = await load('./src/scanner.ts')
const { views } = await load('./src/which.ts')
const { rotate } = await load('./src/tracker.ts')
const { holds } = await load('./src/learn/box-turns.ts')

test('a striped 7x7 with white in front of a white wall settles, near and far', () => {
  // A real case: white and yellow solid, the other sides in stripes, and the
  // stripes run one way or the other. A curtain and a hand full of dark spots.
  const rows = { F: 'BRRFFFF', R: 'LBBRRRR', B: 'FLLBBBB', L: 'RFFLLLL' }, wall = [235, 230, 215]
  const cube = (order) => [...faces].map((f) => (rows[f] ? order([...rows[f]]).map((c) => c.repeat(7)).join('') : f.repeat(49))).join('')
  const cubes = [cube((r) => r), cube((r) => r.reverse())], palette = [...faces].map((f) => day[f])
  const picture = (state, weights, options) => {
    const image = solidPicture(state, weights, day, { back: wall, ...options }), { data, width: w } = image
    for (let k = 0, seed = 7; k < 500; k++) {
      const [x, y] = [0, 1].map(() => 8 + (seed = (seed * 48271) % 2147483647) % (w - 16))
      const ring = [-7, 0, 7].flatMap((b) => [-7, 0, 7].map((a) => 4 * ((y + b) * w + x + a)))
      if (ring.every((i) => wall.every((v, k) => data[i + k] === v)))
        for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) data.set([30, 30, 30], 4 * ((y + b) * w + x + a))
    }
    return image
  }
  for (const state of cubes) for (const sides of ['UF', 'UR', 'UB', 'UL', 'DF', 'DL', 'FR']) for (const [span, weights] of [[210, [0.8, 1]], [75, [1, 0.8]]]) {
    const fitter = new PairFitter(7), zoom = new Zoom(7), shown = { [sides[0]]: weights[0], [sides[1]]: weights[1] }
    let settled = 0
    for (let k = 0; k < 6 && settled < 2; k++) {
      const look = { ...zoom.look, pair: true }, image = picture(state, shown, { span: span / (look.area?.side ?? 1), lens: 1.1, area: look.area })
      const seen = scanBig(engine, image, 7, look), fit = fitter.read(image, seen.full, look, { cubes, palette }, 66 * k)
      assert.ok(!fit?.out.includes(state), sides + span)
      if (fit?.out.length) settled++
      zoom.updatePair(seen, !!fit, 1080)
    }
    assert.equal(settled, 2, sides + span)
  }
})

function pairTold(cubes, pair) {
  const count = cubes[0].length / 6, drawn = cubes.map(holds), sides = [...pair].map((f) => faces.indexOf(f))
  let told = 0
  for (let i = 0; i < cubes.length; i++) for (let j = 0; j < cubes.length; j++) {
    if (i === j) continue
    let differ = Infinity
    for (let h = 0; h < 24; h++) {
      let sum = 0
      for (const s of sides) for (let k = s * count; k < (s + 1) * count && sum < differ; k++) {
        const c = faces.indexOf(cubes[i][k]), d = drawn[j][h * 6 * count + k]
        if (c !== d) sum += c % 3 === d % 3 && c % 3 < 2 ? .5 : 1
      }
      differ = Math.min(differ, sum)
    }
    if (differ) told++
  }
  return told
}

function assertMaxTold(cubes, pair) {
  const best = Math.max(...[...faces].flatMap((a, i) =>
    [...faces].filter((b, j) => j > i && j % 3 !== i % 3).map((b) => pairTold(cubes, a + b))))
  assert.equal(pairTold(cubes, pair), best, pair)
}

test('a 7x7 with solid white and yellow sides asks for one solid side and a striped side', async () => {
  const side = (rows, rev = false) => (rev ? rows.split(' ').reverse() : rows.split(' ')).map((c) => c.repeat(7)).join('')
  const make = (rev) => 'U'.repeat(49) + side('F F R R B B L', rev) + side('L L F F R R B', rev)
    + 'D'.repeat(49) + side('B B L L F F R', rev) + side('R R B B L L F', rev)
  const cubes = [make(false), make(true)], pair = clearestPair(cubes)
  assert.equal([...pair].filter((f) => f === 'U' || f === 'D').length, 1, pair)
  assert.match(pair, /[RFLB]/)
  assert.equal(pair, 'UR')
  assertMaxTold(cubes, pair)

  // Prompt names the solid side first when exactly one of the two is solid.
  const draft = (seam, loose = 'RFLB') => ({ state: cubes[0], seam, loose, rotations: [0, 0, 0, 0, 0, 0], uncertain: '', alternatives: 2 })
  const palette = [...faces].map((f) => day[f])
  assert.match(pairPrompt(draft('UF'), { seen: [], joined: false }, palette).hint,
    /^Hold your cube like <span class="like-small">the small one<\/span><span class="like-these">these<\/span>, so the camera sees the white side and the side with the green center\.$/)
  assert.match(pairPrompt(draft('FU'), { seen: [], joined: false }, palette).hint,
    /so the camera sees the white side and the side with the green center\.$/)
  assert.match(pairPrompt(draft('RF'), { seen: [], joined: false }, palette).hint,
    /with the red and green centers in view\.$/)
  assert.equal(pairPrompt(draft('UF', 'F'), { seen: [], joined: false }, palette).hint,
    'Show the side with the green center together with any side next to it.')
  const before = localStorage.language
  try {
    localStorage.language = 'de'
    const { pairPrompt: dePrompt } = await load('./src/scanner.ts')
    assert.match(dePrompt(draft('UF'), { seen: [], joined: false }, palette).hint,
      /^Halte deinen Würfel wie <span class="like-small">den kleinen<\/span><span class="like-these">diese<\/span>, sodass die Kamera die Seite in Weiß und die Seite mit der Mitte in Grün sieht\.$/)
  } finally {
    localStorage.language = before
  }
})

for (const n of [5, 7]) {
  // One turn from solved: single sides fit two cubes, turned at the white or
  // at the yellow layer.
  const plain = [...faces].map((f) => f.repeat(n * n)).join('')
  const start = traceBig(plain, 'U').at(-1)
  const other = ['D', "D'"].map((m) => traceBig(plain, [m]).at(-1)).find((s) => s[2 * n * n - 1] === start[n * n])
  const palette = [...faces].map((f) => day[f])
  // `only`: the scanner finds nothing but the side with this center.
  function look(state, weights, options, { fitter = new PairFitter(n), only, cubes = [start, other] } = {}) {
    const image = solidPicture(state, weights, day, options), area = options?.area
    let { full } = scanBig(engine, image, n, { area, pair: true })
    if (only) full = full.filter((d) => difference(d.colors[(n * n - 1) / 2], day[only]) < 14)
    let fit
    for (let i = 0; i < 2 && !fit; i++) fit = fitter.read(image, full, { area }, { cubes, palette }, 0)
    return { full, fit }
  }
  function almost(state = start) {
    const nothing = () => {}
    const s = new BigSetup(engine, { changed: nothing, speak: nothing, cancel: nothing, show: nothing }, n)
    s.render = nothing
    s.scanner = { update: (p) => (s.asked = p), dispose: nothing }
    for (const f of 'FRBLUD')
      for (const roll of [0.2, 0.25]) {
        s.collection.nextAttempt = 0
        s.observe(scanBig(engine, solidPicture(state, { [f]: 1 }, day, { roll }), n, {}).full, false)
      }
    assert.equal(s.mode, 'scan')
    assert.deepEqual([...s.asked.cubes].sort(), [start, other].sort())
    return s
  }
  const show = (s, { full, fit }) => s.observe(full, false, fit)

  test(`a picture of two sides tells two ${n}x${n} apart with any lens, crop, outer rows and light`, () => {
    const crop = { x: 0.56, y: 0.44, side: 0.5 }
    for (const options of [{}, { lens: 0.72 }, { lens: 0.9 }, { lens: 1.7 }, { area: crop }, { area: crop, lens: 0.9 }, { hole: 0.25 },
      ...(n === 7 ? [{ outer: 1.3 }, { outer: 1.65 }, { outer: 1.3, lens: 0.9 }] : [{ outer: 1.2 }])])
      for (const [state, not] of [[start, other], [other, start]])
        for (const sides of ['UR', 'RD', 'FR']) {
          const { fit } = look(state, { [sides[0]]: 1, [sides[1]]: 0.8 }, options)
          assert.ok(fit, JSON.stringify([sides, options]))
          assert.deepEqual([fit.fits, fit.out], [[state], [not]], JSON.stringify([sides, options]))
          assert.equal([...fit.faces].sort().join(), [...sides].sort().join())
          assert.equal(fit.outline.length, 2)
          assert.ok(fit.tiles.length > 1.7 * n * n)
        }
  })

  test(`one side of a ${n}x${n} and a wall like white plastic settle nothing`, () => {
    for (const f of 'URFDLB') for (const weights of [{ [f]: 1 }, { [f]: 1, [f === 'U' ? 'R' : 'U']: 0.001 }])
      for (const back of [[80, 72, 64], [196, 180, 160], [235, 232, 225], [200, 60, 50]])
        assert.equal(look(start, weights, { back }).fit?.out.length ?? 0, 0, f + back)
  })

  test(`a ${n}x${n} seen very flat on its second side never points at the wrong cube`, () => {
    // Placed leaning the other way, dark background once passed for white.
    const hidden = traceBig(plain, "D L2 F2 R R U' R U R U R U' R' U' R2 R' F2 L2 D'".split(' ')).at(-1)
    const cubes = rivals(engine, { state: hidden, rotations: [0, 0, 0, 0, 0, 0], loose: faces, uncertain: '' }).map((r) => r.state)
    assert.ok(cubes.length > 1 && cubes.includes(hidden))
    for (const sides of ['LF', 'LB', 'RU', 'DF', 'LD']) for (const least of [0.4, 0.45, 0.6]) for (const lens of [0.9, 1.6])
      assert.ok(!look(hidden, { [sides[0]]: 1, [sides[1]]: least }, { lens, roll: least * 9 }, { cubes }).fit?.out.includes(hidden))
  })

  test(`white and red found in turns, never together, still settle an almost solved ${n}x${n}`, () => {
    for (const state of [start, other]) {
      const s = almost(state), fitter = new PairFitter(n)
      for (const [i, only] of [...'UR'].entries()) {
        const seen = look(state, { U: 1 - 0.03 * i, R: 0.85 }, { roll: 0.3 + 0.03 * i }, { fitter, only })
        assert.ok(seen.full.length < 2)
        assert.equal(s.mode, 'scan', 'one picture is not enough')
        show(s, seen)
      }
      assert.equal(s.mode, 'review')
      assert.equal(s.state, state)
      assert.equal(s.flagged, '')
    }
  })

  test(`a ${n}x${n} turned between two pictures settles nothing`, () => {
    const s = almost(), fitter = new PairFitter(n)
    for (const [i, state] of [start, other, start, other].entries()) {
      const seen = look(state, { U: 1, R: 0.8 }, { roll: 0.3 + 0.02 * i }, { fitter, only: 'UR'[i % 2] })
      assert.ok(seen.fit)
      s.observe([], false, seen.fit)
      assert.equal(s.mode, 'scan')
    }
    // Flat pictures of one side each say nothing about how they join.
    for (const f of 'URUR') show(s, look(start, { [f]: 1 }, { roll: 0.2 }, { fitter: new PairFitter(n) }))
    assert.equal(s.mode, 'scan')
  })

  test(`the pair asked for on a ${n}x${n} tells most, and the small cube shows only what is certain`, () => {
    const s = almost(), { both, certain, samples } = s.asked
    assert.equal(both, clearestPair([start, other]))
    assertMaxTold([start, other], both)
    // U and D are solid; with least >= 2 * n, prefer one solid side (U before D) plus a turned side.
    assert.equal([...both].filter((f) => f === 'U' || f === 'D').length, 1, both)
    assert.match(both, /U/)
    for (const [i, f] of [...faces].entries()) for (let k = 0; k < n * n; k++) {
      assert.equal(certain(f, k), start[i * n * n + k] === other[i * n * n + k])
      if (certain(f, k)) assert.ok(difference(samples[f][k], day[start[i * n * n + k]]) < 14)
    }
  })

  test(`an almost solved ${n}x${n} goes to the review of the cube the person picks`, () => {
    const s = almost(), { loose } = s.collection.draft, cubes = s.asked.cubes
    assert.deepEqual([...cubes].sort(), [start, other].sort())
    s.action('which-' + start.replace('U', 'D')) // none of them
    assert.equal(s.mode, 'scan')
    s.action('which-' + other)
    assert.equal(s.mode, 'review')
    assert.equal(s.state, other)
    assert.equal(s.flagged, loose)
    assert.deepEqual(engine.bigProblems(s.state), [])
  })

  test(`the drawings of up to four ${n}x${n} cubes show the two sides and never look the same`, () => {
    // Opposite turned sides never show in one drawing: those need two.
    const turn = (state, f) => {
      const i = faces.indexOf(f), count = n * n
      return state.slice(0, i * count) + rotate([...state.slice(i * count, (i + 1) * count)], 1).join('') + state.slice((i + 1) * count)
    }
    const stripes = [...faces].map((f, i) => f.repeat(n) + faces[(i + 1) % 6].repeat(n * n - n)).join('')
    for (const [cubes, pair, many] of [
      [[start, other], clearestPair([start, other]), 1],
      [[stripes, turn(stripes, 'R')], 'UR', 1],
      [[stripes, turn(stripes, 'R'), turn(stripes, 'F')], 'RF', 1],
      [[stripes, turn(stripes, 'U'), turn(stripes, 'D'), turn(turn(stripes, 'U'), 'D')], 'UF', 2],
    ]) {
      const held = views(cubes, pair)
      assert.equal(held.length, many)
      const half = cubes[0].length / 2
      const drawn = cubes.map((c) => held.map((h) => [...holds(c).subarray(h * 2 * half, h * 2 * half + half)].map((k) => faces[k]).join('')))
      assert.equal(new Set(drawn.map(String)).size, cubes.length)
      const centers = [0, 1, 2].map((k) => drawn[0][0][k * n * n + (n * n - 1) / 2])
      assert.ok([...pair].every((f) => centers.includes(f)), centers + pair)
      assert.match(centers[0], /[UD]/)
    }
  })
}
