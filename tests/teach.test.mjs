import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

let server, browser, page
const errors = []
const button = (a, on = page) => on.locator(`[data-action="${a}"]`).first()
const click = (a, on = page) => button(a, on).click()
// A cube at each step of the beginner's method, named for the trick the
// teacher starts with there.
const cubes = {
  cross: 'LDDRUFRFFLLLFRBUFFFRUDFDRDRDRBBDURLLBUUULLDUFBBURBLDBB',
  lineUp: 'BRBRUURDBLBLURDUBDDBDDFLRFLULFRDLFFFDFFRLFRBBUDRLBULUU',
  freeEdge: 'DUDFUUFUUFRRDRFFBBDLLDFFUFRBRUBDRBLRBULBLRLDRFBLLBLDDU',
  liftBelow: 'DLRFUBBFLDLFBRBDFFUDBBFRRDFURLUDRFFURLLULDRRBDDBUBLLUU',
  liftSide: 'FBDRUUFULDRFDRDRBUUFBUFLRFFBLDBDDUFRLFRULLBLDLRURBBBDL',
  crane: 'DUFUUUURURRDLRDUBDFFFDFFBDRLFBDDLUFFRLLBLBBRDRBBLBRLUL',
  makeRoom: 'LUFFUUBFUBRRFRDDLDUDRBFRLUBFFRRDBFRLULLULDDBDUBFLBLBDR',
  insertLeft: 'FUFUUUBUUBRRFRFDRLLFRDFRUBBLDRRDBFDFDLDBLFDDBUBLLBLULR',
  insertRight: 'UUFUUUUUDFRRRRFRBLFFRDFBBFDRRBDDDFFBLLLBLRLLUUBBLBLDDD',
  cornerUp: 'FUFUUUUUUBRRFRFDBBFFRDFRBLRUDFFDDDBRDLLBLRLDLUBLLBLDRB',
  stuckCorner: 'FUUUUUUUULRRDRBFBDFFBRFLDRLBFDFDDFRBULLFLBDDLBBRLBLRDR',
  middle: 'UUUUUUUUURRRFRRRFDFFFDFRDDDFLBDDLBDFLLLBLRDFRBBBBBLLBL',
  middleLeft: 'UUUUUUUUURRRFRDDBLFFFDFRLLBFDRBDDRLBLLLBLRFRDBBBFBLDFD',
  stuckEdge: 'UUUUUUUUURRRRRBBDLFFFBFFRFDBDLBDLRRDLLLLLRFDDBBBLBFFDD',
  bar: 'UUUUUUUUURRRRRRFDRFFFFFFRRLDDDLDFDDDLLLLLLLDFBBBBBBBBB',
  fish: 'UUUUUUUUURRRRRRRLLFFFFFFDFDBDBDDDDDDLLLLLLRRLBBBBBBFBF',
  last: 'UUUUUUUUURRRRRRDLRFFFFFFLBRDDFDDDFDDLLLLLLLFBBBBBBBBRD',
}
const saved = (on = page) => on.evaluate(() => JSON.parse(localStorage.progress))
const fits = (on = page) =>
  on.evaluate(() => {
    const nav = document.querySelector('.teach-nav').getBoundingClientRect()
    const copy = [...document.querySelectorAll('.teach-copy > *, .teach-links > *')]
    return {
      page: document.documentElement.scrollHeight <= innerHeight,
      wide: document.documentElement.scrollWidth <= innerWidth,
      clear: copy.every((el) => el.getBoundingClientRect().bottom <= nav.top + 14),
    }
  })

// Open a saved cube on a fresh page, the way a returning learner does.
async function open(start, { language = 'en', viewport = { width: 820, height: 1180 }, learned } = {}) {
  const tab = await browser.newPage({ viewport, locale: 'en-US' })
  tab.setDefaultTimeout(5000)
  tab.on('pageerror', (e) => errors.push(e))
  await tab.addInitScript(
    ({ start, language, learned }) => {
      if (sessionStorage.opened) return
      sessionStorage.opened = 'true'
      localStorage.language = language
      localStorage.progress = JSON.stringify({ start, index: 0, practice: false })
      if (learned) localStorage.learned = JSON.stringify(learned)
    },
    { start, language, learned },
  )
  await tab.goto(server.resolvedUrls.local[0])
  await click('resume', tab)
  return tab
}
// Walk from the grip screen to the first sentence about a piece.
async function find(tab) {
  await click('tricks', tab)
  if (await button('hunt-go', tab).count()) await click('hunt-go', tab)
  await click('recommend', tab)
}

before(async () => {
  server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
  await server.listen()
  browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || 'chrome',
    args: ['--enable-unsafe-swiftshader', '--mute-audio'],
  })
  page = await browser.newPage({ viewport: { width: 820, height: 1180 }, locale: 'en-US' })
  page.setDefaultTimeout(5000)
  page.on('pageerror', (e) => errors.push(e))
  await page.goto(server.resolvedUrls.local[0])
})
after(async () => {
  await browser?.close()
  await server?.close()
  assert.deepEqual(errors, [])
})

test('scripts: every claim holds and every turn has its frame, on many cubes and in both languages', async () => {
  const report = await page.evaluate(async () => {
    const { teach } = await import('/src/teach.ts')
    const { createEngine, solved } = await import('/src/engine.ts')
    const { trickLesson } = await import('/src/lessons.ts')
    const { language } = await import('/src/ui.ts')
    const engine = await createEngine()
    const faces = 'URFDLB'
    let seed = 7
    const random = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296
    const problems = []
    const seen = {}
    for (let cube = 0; cube < 60; cube++) {
      language(cube % 2 ? 'de' : 'en')
      let moves = []
      while (moves.length < 25) {
        const f = faces[Math.floor(random() * 6)]
        if (moves.at(-1)?.[0] !== f) moves.push(f + ['', "'", '2'][Math.floor(random() * 3)])
      }
      let state = engine.apply(solved, moves.join(' '))
      for (let step = 0; step < 80; step++) {
        const { options } = engine.tricks(state)
        if (!options.length) break
        for (const trick of options) {
          const sequence = trickLesson(trick).moves.split(' ')
          for (const short of [false, true]) {
            const lesson = teach(engine, state, trick, { short, found: 'tap' })
            const key = `${trick.id}${short ? ' (short)' : ''}`
            seen[trick.id] = lesson.bespoke
            problems.push(...lesson.broken.map((b) => `${key}: ${b} [${state} ${trick.setup}]`))
            const turns = lesson.frames.filter((f) => f.kind === 'turn')
            if (
              turns.length !== sequence.length ||
              turns.some((f, i) => f.turn !== i || f.move !== sequence[i])
            )
              problems.push(`${key}: turn frames don't match ${sequence}`)
            // The picture on a frame is the cube before its turn, and no
            // sentence comes after a turn it talks about.
            let done = 0
            for (const f of lesson.frames) {
              const expected = done ? engine.apply(state, sequence.slice(0, done).join(' ')) : state
              if (f.state !== expected) problems.push(`${key}: a frame shows the wrong cube`)
              if (f.kind === 'turn') done++
              if (/undefined|NaN|\[object/.test(JSON.stringify(f))) problems.push(`${key}: broken text`)
              if (f.kind === 'ask' && !(f.correct >= 0 && f.correct < f.choices.length))
                problems.push(`${key}: question without an answer`)
            }
            if (lesson.frames.some((f, i) => i && f.phase < lesson.frames[i - 1].phase))
              problems.push(`${key}: phases go backwards`)
            // A marked place only moves with a layer that carries it. Where one
            // turn leaves it is where the next one has to find it.
            let place
            for (const f of turns) {
              const at = f.spot && [...f.spot.at].sort().join('')
              if (place && at && at !== place) problems.push(`${key}: the place jumps before turn ${f.turn}`)
              place = at
              if (f.spot?.ride && f.spot.at.includes(f.move[0])) {
                const ring = { U: 'FLBR', D: 'FRBL', R: 'FUBD', L: 'FDBU', F: 'URDL', B: 'ULDR' }[f.move[0]]
                const steps = f.move.endsWith('2') ? 2 : f.move.endsWith("'") ? 3 : 1
                const moved = (face) => (ring.includes(face) ? ring[(ring.indexOf(face) + steps) % 4] : face)
                place = [...f.spot.at].map(moved).sort().join('')
              }
            }
          }
        }
        const pick = options[Math.floor(random() * Math.min(options.length, 3))]
        state = engine.apply(state, trickLesson(pick).moves)
      }
    }
    return { problems: [...new Set(problems)].slice(0, 20), seen }
  })
  assert.deepEqual(report.problems, [])
  const bespoke = Object.keys(report.seen).filter((id) => report.seen[id])
  for (const id of [
    'line_up',
    'free_edge',
    'lift',
    'crane',
    'make_room',
    'burger_left',
    'burger_right',
    'burger_triple',
    'free_corner',
    'car_left',
    'car_right',
    'free_middle',
  ])
    assert.ok(bespoke.includes(id), `${id} has its own script`)
  for (const id of ['fish', 'lrrl', 'telephone', 'twists']) assert.equal(report.seen[id], false, id)
})

test('search: a tap is judged by what it touched, at every step of the first two layers', async () => {
  const notes = await page.evaluate(async (cubes) => {
    const { judge, hunt } = await import('/src/teach.ts')
    const { createEngine } = await import('/src/engine.ts')
    const { language } = await import('/src/ui.ts')
    language('en')
    const engine = await createEngine()
    const answer = (state, piece) => {
      const result = judge(state, engine.tricks(state).options, piece)
      return 'trick' in result ? `${result.trick.id}:${result.trick.pieces[0]}` : result.note
    }
    const titles = Object.fromEntries(
      Object.entries(cubes).map(([name, state]) => [name, hunt(engine.tricks(state).options)?.title ?? null]),
    )
    return {
      titles,
      cross: ['U', 'URF', 'FR', 'UF', 'UB'].map((p) => answer(cubes.cross, p)),
      corners: ['D', 'DF', 'DFR', 'UFR', 'ULB', 'UFL'].map((p) => answer(cubes.insertLeft, p)),
      stuck: ['UFR', 'UFL', 'DFR'].map((p) => answer(cubes.stuckCorner, p)),
      middle: ['F', 'DFR', 'DF', 'UF', 'FR', 'FL', 'BL', 'BR'].map((p) => answer(cubes.middle, p)),
    }
  }, cubes)
  assert.equal(notes.titles.cross, 'Find an edge with white.')
  assert.equal(notes.titles.insertLeft, 'Find a corner with white on top.')
  assert.equal(notes.titles.stuckCorner, 'No corner with white is left on top.')
  assert.equal(notes.titles.middle, 'Find an edge without yellow on top.')
  assert.equal(notes.titles.last, null)
  assert.match(notes.cross[0], /a center/)
  assert.match(notes.cross[1], /a corner\. It has three colors/)
  assert.match(notes.cross[2], /an edge, but it has no white/)
  assert.ok(
    notes.cross.slice(3).every((n) => /^\w+:U[FB]$/.test(n)),
    notes.cross.join(),
  )
  assert.match(notes.corners[0], /a center/)
  assert.match(notes.corners[1], /an edge\. It has only two colors/)
  assert.match(notes.corners[2], /a corner, but it has no white/)
  // Every white corner is one of three things: ready, stuck below, or done.
  for (const note of notes.corners.slice(3))
    assert.match(note, /^burger_\w+:U|stuck in the bottom row|already in its place/, note)
  assert.ok(notes.corners.some((n) => n.startsWith('burger_left:')))
  assert.ok(notes.stuck.some((n) => n.startsWith('free_corner:')))
  assert.ok(notes.stuck.every((n) => !/We’ll get it out later/.test(n)))
  assert.match(notes.middle[0], /a center/)
  assert.match(notes.middle[1], /a corner/)
  assert.match(notes.middle[2], /has yellow/)
  assert.match(notes.middle[3], /belongs to the white cross/)
  for (const note of notes.middle.slice(4))
    assert.match(note, /^car_\w+:|stuck in the middle row|already in its place/, note)
  assert.ok(notes.middle.some((n) => n.startsWith('car_')))
})

test('the cube reports any tapped piece, outlines none, and keeps the view while you look around', async () => {
  const result = await page.evaluate(async () => {
    const { Cube } = await import('/src/cube.ts')
    const { solved } = await import('/src/engine.ts')
    const el = document.createElement('div')
    el.style.cssText = 'position:fixed;left:0;top:0;width:300px;height:300px;z-index:99'
    document.body.append(el)
    const cube = new Cube(el)
    const taps = []
    const show = () =>
      cube.show(solved, {
        onTap: (piece) => taps.push(piece),
        marks: [{ piece: 'UF' }, { piece: 'UR', tone: 'arm' }, { piece: 'F', tone: 'place' }],
        spot: { at: 'DFR', ride: true },
      })
    show()
    await new Promise((done) => setTimeout(done, 200))
    const canvas = el.querySelector('canvas')
    const pointer = (type, x, y) =>
      canvas.dispatchEvent(
        new PointerEvent(type, {
          pointerId: 1,
          clientX: x,
          clientY: y,
          button: 0,
          bubbles: true,
          isPrimary: true,
        }),
      )
    for (const [x, y] of [
      [150, 150],
      [150, 60],
      [5, 5],
    ]) {
      pointer('pointerdown', x, y)
      pointer('pointerup', x, y)
    }
    pointer('pointerdown', 150, 150)
    pointer('pointermove', 220, 150)
    pointer('pointerup', 220, 150)
    const turned = cube.yaw
    // A place in the turning layer either rides along or steps aside for
    // the turn. It never hangs in the air over moving pieces.
    const midTurn = async (ride) => {
      cube.show(solved, { move: 'U', duration: 600, spot: { at: 'UFL', ride } })
      await new Promise((done) => setTimeout(done, 300))
      const { opacity } = cube.place.children[0].material.uniforms
      const during = { shown: opacity.value, turned: Math.abs(cube.place.rotation.y) > 0.2 }
      await new Promise((done) => setTimeout(done, 500))
      return { during, after: opacity.value }
    }
    show()
    const { border, tone } = cube.blocks.geometry.attributes
    const outlined = [...border.array].filter((w) => w > 0).length
    const tones = [...tone.array].filter((_, i) => border.array[i] > 0).sort()
    const place = cube.place.children.filter((tile) => tile.visible).length
    const kept = cube.yaw === turned && turned !== 0
    const waits = await midTurn(false)
    const rides = await midTurn(true)
    cube.dispose()
    el.remove()
    return { taps, outlined, tones, place, kept, waits, rides }
  })
  assert.equal(result.taps.length, 2, 'a tap beside the cube picks nothing, and a drag is not a tap')
  assert.ok(result.taps.every((piece) => /^[URFDLB]{1,3}$/.test(piece)))
  assert.equal(result.outlined, 3)
  assert.deepEqual(result.tones, [0, 1, 2])
  assert.equal(result.place, 3)
  assert.deepEqual(result.waits, { during: { shown: 0, turned: false }, after: 1 })
  assert.deepEqual(result.rides, { during: { shown: 1, turned: true }, after: 1 })
  assert.ok(result.kept)
})

test('the grip screen leads into the lesson, and one switch brings back the plain guide', async () => {
  const tab = await open(cubes.insertLeft)
  try {
    const toggle = button('explain', tab)
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true')
    // Switching the teacher on or off must not silently change the grip.
    const grip = await tab.locator('.orientation').innerText()
    assert.match(grip, /White on top/)
    assert.match(await button('tricks', tab).innerText(), /Let’s go!/i)
    assert.equal(await tab.locator('.try-tricks').count(), 0)
    await toggle.click()
    assert.equal(await toggle.getAttribute('aria-pressed'), 'false')
    assert.equal(await tab.evaluate(() => localStorage.explain), 'false')
    assert.equal(await tab.locator('.orientation').innerText(), grip)
    assert.match(await button('play', tab).innerText(), /I’m ready!/i)
    assert.equal(await tab.locator('.try-tricks').count(), 1)
    await toggle.click()
    assert.equal(await tab.evaluate(() => localStorage.explain), 'true')
    await click('tricks', tab)
    // The change of grip is explicit at the start of the search.
    assert.match(await tab.locator('.orientation').innerText(), /Yellow on top/i)
    assert.equal(await tab.locator('.teach-copy h2').innerText(), 'White corners')
    assert.match(await tab.locator('.teach-note').innerText(), /Flip the cube over: yellow goes on top/i)
    assert.match(await tab.locator('.teach-phases span.now').innerText(), /1\/6 · Find/i)
    await click('hunt-go', tab)
    assert.equal(await tab.locator('.teach-copy h2').innerText(), 'Find a corner with white on top.')
    assert.match(await tab.locator('.teach-note').innerText(), /What\?.*three colors.*Where\?.*top row/s)
    assert.equal(await tab.locator('.trick-card').count(), 0)
    // The list of tricks is still there for whoever wants it.
    await click('hunt-list', tab)
    assert.ok((await tab.locator('.trick-card').count()) > 0)
  } finally {
    await tab.close()
  }
})

test('guide settings stay available together on grip, search, pick, preview, independent and turn screens', async () => {
  const tab = await open(cubes.insertLeft, { language: 'de' })
  const tap = (action) => click(action, tab)
  const options = tab.locator('.lesson-options button')
  const settings = async (expected) => {
    const values = await options.evaluateAll((buttons) =>
      buttons.map((b) => [b.dataset.action, b.ariaPressed]),
    )
    assert.deepEqual(
      values,
      ['explain', 'teaching', 'notation', 'live'].map((a, i) => [a, String(expected[i])]),
    )
    assert.equal(await tab.locator('.phase-list li:visible').count(), 7)
    assert.equal(await tab.locator('.guide .back[data-action=lessons]').count(), 1)
    assert.equal(await tab.locator('.guide [data-action=check]').count(), 1)
  }
  try {
    await settings([true, false, false, false])
    for (const width of [320, 360, 390, 600, 850, 1024, 1280]) {
      await tab.setViewportSize({ width, height: 800 })
      assert.ok(
        await tab.evaluate(() => {
          const rects = [...document.querySelectorAll('.guide .back, .lesson-options button')].map((el) =>
            el.getBoundingClientRect(),
          )
          return rects.every(
            (r, i) =>
              r.width > 0 &&
              r.left >= 0 &&
              r.right <= innerWidth &&
              rects.slice(0, i).every((p) => p.right <= r.left || p.bottom <= r.top),
          )
        }),
        `toolbar fits at ${width}`,
      )
    }
    await tap('teaching')
    await settings([false, true, false, false])
    await tap('explain')
    await settings([true, false, false, false])
    assert.deepEqual(await tab.evaluate(() => [localStorage.explain, localStorage.teaching]), [
      'true',
      'false',
    ])
    await tap('tricks')
    await tap('notation')
    await settings([true, false, true, false])
    await tap('hunt-list')
    await tap('recommend')
    await tap('why')
    await settings([true, false, true, false])
    await tap('teaching')
    await tap('close-example')
    await settings([false, true, true, false])
    await tap('own-trick')
    await tap('compare')
    await settings([false, true, true, false])
    await tab.keyboard.press('ArrowLeft')
    assert.ok(await button('compare', tab).isVisible())
    await tab.keyboard.press('ArrowLeft')
    assert.ok(await button('own-trick', tab).isVisible())
    await tap('own-trick')
    await tap('play')
    const move = await tab.locator('.goal code').innerText()
    await tap('result')
    await tab.keyboard.press('ArrowRight')
    assert.equal(await tab.locator('.goal code').innerText(), move)
    assert.equal((await saved(tab)).index, 0)
    await tap('teaching')
    await settings([false, false, true, false])
    await tab.locator('.guide .back').click()
    assert.equal((await saved(tab)).index, 0)
  } finally {
    await tab.close()
  }
})

test('search on the cube: wrong taps get an answer, the right piece starts its lesson', async () => {
  const tab = await open(cubes.insertLeft)
  try {
    await click('tricks', tab)
    await click('hunt-go', tab)
    const box = await tab.locator('#model canvas').boundingBox()
    const seen = new Set()
    let found = false
    // Sweep the cube. Whatever a finger lands on, the teacher has an answer.
    sweep: for (let y = 0.2; y < 0.85; y += 0.1) {
      for (let x = 0.2; x < 0.85; x += 0.1) {
        await tab.mouse.click(box.x + box.width * x, box.y + box.height * y)
        if (await tab.locator('.teach[data-kind]').count()) {
          found = true
          break sweep
        }
        const note = tab.locator('.teach-note.warn')
        if (await note.count()) seen.add(await note.innerText())
      }
    }
    assert.ok(found, [...seen].join(' | '))
    assert.ok(seen.size >= 2, [...seen].join(' | '))
    assert.ok([...seen].some((note) => /That’s a center|That’s an edge/.test(note)))
    assert.match(await tab.locator('.teach-lines .now').innerText(), /^Found it! This corner has white, /i)
    assert.equal((await saved(tab)).index, 0)
    // Back from the first sentence is back to the search.
    await click('prev', tab)
    assert.equal(await tab.locator('.teach-copy h2').innerText(), 'Find a corner with white on top.')
  } finally {
    await tab.close()
  }
})

for (const language of ['de', 'en']) {
  test(`a corner lesson on a phone (${language}): six phases, one sentence at a time, nothing scrolls`, async () => {
    const tab = await open(cubes.insertLeft, { language, viewport: { width: 390, height: 664 } })
    try {
      const german = language === 'de'
      assert.deepEqual(await tab.evaluate(() => document.documentElement.scrollHeight <= innerHeight), true)
      await click('tricks', tab)
      assert.deepEqual(await fits(tab), { page: true, wide: true, clear: true })
      await click('hunt-go', tab)
      assert.deepEqual(await fits(tab), { page: true, wide: true, clear: true })
      await click('recommend', tab)
      const kinds = []
      const phases = []
      let index = 0
      let turns = 0
      for (let step = 0; step < 40 && (await tab.locator('.teach[data-kind]').count()); step++) {
        const kind = await tab.locator('.teach').getAttribute('data-kind')
        kinds.push(kind)
        phases.push(Number(await tab.locator('.teach-copy').getAttribute('data-phase')))
        assert.deepEqual(await fits(tab), { page: true, wide: true, clear: true }, `frame ${step} (${kind})`)
        // Only one sentence is on screen, and only a turn moves the playhead.
        assert.ok((await tab.locator('.teach-lines li:visible').count()) <= 1)
        assert.equal((await saved(tab)).index, index)
        if (kind === 'ask') {
          // Each answer says what it would mean: reading the cube picks the move.
          const forward = button('teach-next', tab)
          const rows = tab.locator('.teach-choices.table button')
          assert.ok(await forward.isDisabled())
          assert.match(
            (await rows.allInnerTexts()).join(' | ').replace(/\s+/g, ' '),
            german
              ? /^Nach links linke Seite drehen \| Nach vorne Würfel umgreifen \| Nach oben erst kippen$/
              : /^To the left turn the left side \| To the front change your grip \| Up tip it first$/,
          )
          await click('teach-answer-2', tab)
          // A wrong guess leaves the table, and the teacher points again.
          assert.equal(await rows.count(), 2)
          assert.equal(await tab.locator('.teach-note.warn').count(), 1)
          assert.ok(await forward.isDisabled())
          assert.deepEqual(await fits(tab), { page: true, wide: true, clear: true })
          await click('teach-answer-0', tab)
          assert.equal(await rows.count(), 1)
          assert.match(
            await tab.locator('.teach-lines .good').innerText(),
            german
              ? /^Genau, nach links\. Deshalb drehen wir gleich die linke Seite\.$/
              : /^Exactly, to the left\./,
          )
          assert.match(await tab.locator('.teach-nick').innerText(), german ? /Burger links/ : /Left Trigger/)
          assert.deepEqual(await fits(tab), { page: true, wide: true, clear: true })
          await forward.click()
        } else if (kind === 'demo') {
          assert.match(
            await tab.locator('.teach-copy h2').innerText(),
            german ? /Einfach nach unten drehen\?/ : /Just turn it down\?/,
          )
          assert.match(await tab.locator('.underside').innerText(), german ? /Kreuz ganz/ : /Cross whole/)
          await click('teach-try', tab)
          assert.match(
            await tab.locator('.teach-lines .now').innerText(),
            german ? /^Das klappt nicht\./ : /^That doesn’t work\./,
          )
          assert.match(
            await tab.locator('.underside').innerText(),
            german ? /Ein Arm fehlt/ : /An arm is missing/,
          )
          assert.deepEqual(await fits(tab), { page: true, wide: true, clear: true })
          assert.equal((await saved(tab)).index, index)
          await click('teach-next', tab)
        } else if (kind === 'turn') {
          turns++
          assert.match(
            await tab.locator('.teach-copy .goal').innerText(),
            turns === 1 ? (german ? /Vorbereitung/ : /Setup/) : new RegExp(`· ${turns - 1}/3`),
          )
          await click('advance', tab)
          index++
        } else await click('teach-next', tab)
      }
      assert.equal(turns, 4)
      assert.deepEqual(
        kinds.filter((k) => k !== 'say'),
        ['turn', 'ask', 'demo', 'turn', 'turn', 'turn'],
      )
      assert.deepEqual([...new Set(phases)], [0, 1, 2, 3, 4, 5])
      assert.deepEqual(phases, [...phases].sort())
      // A wrong first answer means the long version comes once more.
      assert.deepEqual(await tab.evaluate(() => JSON.parse(localStorage.learned)), [])
      assert.equal((await saved(tab)).index, 4)
      assert.ok(await button('recommend', tab).count(), 'the next search has begun')
      assert.equal(await button('hunt-go', tab).count(), 0, 'the step was introduced once already')
    } finally {
      await tab.close()
    }
  })
}

test('fading: a recognized trick gets the short version, and the long one on request', async () => {
  const tab = await open(cubes.insertLeft, { learned: ['insert_corner', 'corner_up', 'free_corner'] })
  try {
    await find(tab)
    const walk = async () => {
      const kinds = []
      for (let step = 0; step < 40 && (await tab.locator('.teach[data-kind]').count()); step++) {
        const kind = await tab.locator('.teach').getAttribute('data-kind')
        kinds.push(kind)
        if (kind === 'ask') {
          for (let i = 0; !(await tab.locator('.teach-choices .correct').count()); i++)
            await click(`teach-answer-${i}`, tab)
          await click('teach-next', tab)
        } else if (kind === 'demo') {
          await click('teach-try', tab)
          await click('teach-next', tab)
        } else await click(kind === 'turn' ? 'advance' : 'teach-next', tab)
      }
      return kinds
    }
    assert.match(await button('teach-long', tab).innerText(), /Explain again/i)
    await click('teach-next', tab)
    await click('teach-next', tab)
    assert.match(await tab.locator('.teach-lines .now').innerText(), /its spot is in the bottom row, between/i)
    const short = await walk()
    // The question stays, the argument for the three steps doesn't.
    assert.ok(short.includes('ask') && !short.includes('demo'), short.join())
    assert.equal((await tab.evaluate(() => JSON.parse(localStorage.learned))).length, 3)
    // The next corner: ask for the whole explanation again.
    await click('recommend', tab)
    await click('teach-long', tab)
    assert.equal(await button('teach-long', tab).count(), 0)
    assert.equal(await tab.locator('.teach-copy h2').innerText(), 'Hold the cube like this.')
    // The grip, then the target sentence by sentence, before anything turns.
    const again = await walk()
    assert.ok(again.indexOf('turn') >= 5 || again.includes('demo'), again.join())
  } finally {
    await tab.close()
  }
})

test('a lesson survives a reload, steps back turn by turn, and yields to the plain trick screen', async () => {
  const tab = await open(cubes.insertLeft)
  try {
    await find(tab)
    while ((await tab.locator('.teach').getAttribute('data-kind')) !== 'turn') {
      if ((await tab.locator('.teach').getAttribute('data-kind')) === 'ask')
        await click('teach-answer-0', tab)
      if (await button('teach-try', tab).count()) await click('teach-try', tab)
      await click('teach-next', tab)
    }
    assert.match(await tab.locator('.teach-copy .goal').innerText(), /Setup/i)
    await click('advance', tab)
    assert.equal((await saved(tab)).index, 1)
    // Wide screens keep the earlier sentences of a headline in view.
    assert.equal(await tab.locator('.teach').getAttribute('data-kind'), 'ask')
    await tab.reload()
    await click('resume', tab)
    await click('play', tab)
    // Mid-trick there is no search to return to: open at the turn itself.
    assert.equal(await tab.locator('.teach').getAttribute('data-kind'), 'turn')
    assert.match(await tab.locator('.teach-copy .goal').innerText(), /Insert a corner · 1\/3/i)
    assert.match(await tab.locator('.teach-lines .now').innerText(), /^Bring the spot up\. The spot comes up/i)
    await click('advance', tab)
    assert.match(await tab.locator('.teach-copy .goal').innerText(), /2\/3/i)
    assert.equal((await saved(tab)).index, 2)
    await click('prev', tab)
    assert.match(await tab.locator('.teach-copy .goal').innerText(), /1\/3/i)
    assert.equal((await saved(tab)).index, 1)
    await click('prev', tab)
    // Talk between two turns doesn't move the playhead.
    assert.equal(await tab.locator('.teach').getAttribute('data-kind'), 'say')
    assert.equal((await saved(tab)).index, 1)
    // Wide screens keep the steps in view next to the remark about them.
    assert.equal(await tab.locator('.teach-steps:visible').count(), 1)
    await tab.keyboard.press('ArrowRight')
    await tab.keyboard.press('Space')
    assert.match(await tab.locator('.teach-copy .goal').innerText(), /2\/3/i)
    assert.equal((await saved(tab)).index, 2)
    // Without the teacher this is the plain trick screen, at the same turn.
    await click('explain', tab)
    assert.equal(await tab.locator('.teach').count(), 0)
    assert.match(await tab.locator('.lesson-copy .goal').innerText(), /Left Trigger · 3\/4/i)
    assert.equal((await saved(tab)).index, 2)
    await click('explain', tab)
    assert.match(await tab.locator('.teach-copy .goal').innerText(), /Insert a corner · 2\/3/i)
    await click('advance', tab)
    await click('advance', tab)
    assert.equal(await tab.locator('.teach-copy h2').innerText(), 'Check: is the corner in?')
    assert.equal(await tab.locator('.teach-ticks li').count(), 3)
    assert.equal((await saved(tab)).index, 4)
  } finally {
    await tab.close()
  }
})

test('the last layer has no search: the lesson opens on the pattern and walks the spell', async () => {
  const tab = await open(cubes.last, { viewport: { width: 390, height: 664 } })
  try {
    await click('tricks', tab)
    assert.equal(await tab.locator('.teach-copy h2').innerText(), 'From here on, read the pattern.')
    assert.equal(await button('recommend', tab).count(), 0)
    let turns = 0
    for (let step = 0; step < 40; step++) {
      const kind = await tab.locator('.teach').getAttribute('data-kind')
      assert.deepEqual(await fits(tab), { page: true, wide: true, clear: true }, `frame ${step} (${kind})`)
      if (kind === 'turn') turns++
      else if (turns) break
      await click(kind === 'turn' ? 'advance' : 'teach-next', tab)
    }
    assert.ok(turns > 0)
    assert.equal((await saved(tab)).index, turns)
    assert.equal(await tab.locator('.teach-copy').getAttribute('data-phase'), '5')
    // Stepping back before the first sentence opens the list, not a loop.
    const tab2 = await open(cubes.last)
    try {
      await click('tricks', tab2)
      await click('prev', tab2)
      assert.ok((await tab2.locator('.trick-card').count()) > 0)
    } finally {
      await tab2.close()
    }
  } finally {
    await tab.close()
  }
})

test('every lesson fits a phone in both languages, from the search to the check', async () => {
  const each = Object.keys(cubes).filter((name) => name !== 'last')
  for (const [name, language] of each.flatMap((name) => [
    [name, 'de'],
    [name, 'en'],
  ])) {
    const tab = await open(cubes[name], { language, viewport: { width: 390, height: 664 } })
    try {
      await click('tricks', tab)
      if (await button('hunt-go', tab).count()) {
        assert.deepEqual(await fits(tab), { page: true, wide: true, clear: true }, `${name} introduction`)
        await click('hunt-go', tab)
      }
      if (await button('recommend', tab).count()) {
        assert.deepEqual(await fits(tab), { page: true, wide: true, clear: true }, `${name} search`)
        await click('recommend', tab)
      }
      let frames = 0
      let turns = 0
      let phase = 0
      for (; frames < 60 && (await tab.locator('.teach[data-kind]').count()); frames++) {
        const kind = await tab.locator('.teach').getAttribute('data-kind')
        const now = Number(await tab.locator('.teach-copy').getAttribute('data-phase'))
        // In the last layer the next lesson follows without a search.
        if (now < phase) break
        phase = now
        assert.deepEqual(
          await fits(tab),
          { page: true, wide: true, clear: true },
          `${name} frame ${frames} (${kind})`,
        )
        if (kind === 'ask') {
          // Whichever answer is right, the feedback has to fit as well.
          for (let i = 0; i < 3 && !(await tab.locator('.teach-choices .correct').count()); i++) {
            await click(`teach-answer-${i}`, tab)
            assert.deepEqual(await fits(tab), { page: true, wide: true, clear: true }, `${name} answer ${i}`)
          }
          await click('teach-next', tab)
        } else if (kind === 'demo') {
          await click('teach-try', tab)
          assert.deepEqual(await fits(tab), { page: true, wide: true, clear: true }, `${name} demo`)
          await click('teach-next', tab)
        } else if (kind === 'turn') {
          turns++
          await click('advance', tab)
        } else await click('teach-next', tab)
      }
      assert.ok(frames > 5 && turns > 0 && phase === 5, `${name}: ${frames} frames, ${turns} turns`)
    } finally {
      await tab.close()
    }
  }
})

test('a whole solve, lesson after lesson: search, learn, turn, and the cube ends up solved', async () => {
  const tab = await open(cubes.cross, { language: 'de' })
  try {
    await tab.evaluate(() => {
      const canvas = document.createElement('canvas')
      const context = canvas.getContext('2d')
      setInterval(() => context.fillRect(0, 0, 50, 50), 100)
      window.streams = []
      navigator.mediaDevices.getUserMedia = async () => {
        const stream = canvas.captureStream(10)
        window.streams.push(stream)
        return stream
      }
    })
    await click('live', tab)
    await click('tricks', tab)
    const steps = new Set()
    let lessons = 0
    let moves = 0
    for (let step = 0; step < 3000 && !(await tab.locator('.trophy').count()); step++) {
      assert.ok(
        await tab.evaluate(() => {
          const stream = document.querySelector('.live-feed video')?.srcObject
          const watching = document.querySelector('.live-panel')?.dataset.phase === 'watch'
          return (
            stream?.active &&
            stream === window.streams[0] &&
            watching === !document.querySelector('.teach[data-kind=turn]')
          )
        }),
        `camera and recognition at step ${step}`,
      )
      if (await button('hunt-go', tab).count()) {
        steps.add(await tab.locator('.teach-copy h2').innerText())
        await click('hunt-go', tab)
      } else if (await button('recommend', tab).count()) {
        lessons++
        await click('recommend', tab)
      } else {
        const kind = await tab.locator('.teach').getAttribute('data-kind')
        if (kind === 'ask') {
          for (let i = 0; !(await tab.locator('.teach-choices .correct').count()); i++)
            await click(`teach-answer-${i}`, tab)
          await click('teach-next', tab)
        } else if (kind === 'demo') {
          await click('teach-try', tab)
          await click('teach-next', tab)
        } else if (kind === 'turn') {
          moves++
          await click('advance', tab)
        } else await click('teach-next', tab)
      }
    }
    assert.equal(await tab.locator('.trophy').count(), 1)
    assert.equal(await tab.evaluate(() => localStorage.progress), undefined)
    assert.deepEqual(await tab.evaluate(() => window.streams.map((s) => s.active)), [false])
    assert.deepEqual([...steps], ['Weißes Kreuz', 'Weiße Ecken', 'Mittlere Reihe'])
    assert.ok(lessons >= 12 && moves > 60, `${lessons} searches, ${moves} turns`)
    // Tricks recognized at the first try are remembered, the last layer's as well.
    const known = await tab.evaluate(() => JSON.parse(localStorage.learned))
    assert.ok(known.includes('twists') && known.length > 3, known.join())
  } finally {
    await tab.close()
  }
})
