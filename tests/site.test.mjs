import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { setupRotation, sweep } from './rotation.mjs'

let server, browser, page
const errors = []
const button = (a) => page.locator(`[data-action="${a}"]`).first()
const click = (a) => button(a).click()
const colorOrder = 'URFDLB'
const scramble = 'LDDRUFRFFLLLFRBUFFFRUDFDRDRDRBBDURLLBUUULLDUFBBURBLDBB'

before(async () => {
  server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
  await server.listen()
  browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || 'chrome',
    args: ['--enable-unsafe-swiftshader', '--mute-audio'],
  })
  // These tests cover the plain trick screens. The lessons that explain a
  // trick step by step have their own file (teach.test.mjs).
  const newPage = browser.newPage.bind(browser)
  browser.newPage = async (options) => {
    const tab = await newPage(options)
    await tab.addInitScript(() => (localStorage.explain ??= 'false'))
    return tab
  }
  page = await browser.newPage({ viewport: { width: 820, height: 1180 }, locale: 'en-US' })
  page.setDefaultTimeout(5000)
  page.on('pageerror', (e) => errors.push(e))
  await page.addInitScript(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 360
    const pen = canvas.getContext('2d')
    window.face = ''
    window.snapshot = (face) => {
      window.face = face
      draw()
      window.face = ''
      return canvas.toDataURL()
    }
    const palette = (window.palette = {
      U: '#f8f6f7',
      R: '#de2135',
      F: '#07bd73',
      D: '#f7df1c',
      L: '#f17818',
      B: '#104fc6',
    })
    function draw() {
      pen.fillStyle = '#353746'
      pen.fillRect(0, 0, 360, 360)
      ;[...window.face].forEach((letter, i) => {
        pen.fillStyle = palette[letter]
        pen.beginPath()
        pen.roundRect(47 + 90 * (i % 3), 47 + 90 * Math.floor(i / 3), 86, 86, 10)
        pen.fill()
      })
    }
    setInterval(draw, 50)
    window.cameras = []
    navigator.mediaDevices.getUserMedia = async ({ video }) => {
      const camera = video.facingMode?.ideal || video.deviceId.exact
      window.cameras.push(camera)
      const stream = canvas.captureStream(20)
      const track = stream.getVideoTracks()[0]
      track.getSettings = () => ({ deviceId: camera, facingMode: camera })
      return stream
    }
    navigator.mediaDevices.enumerateDevices = async () =>
      ['environment', 'user'].map((deviceId) => ({ deviceId, kind: 'videoinput', label: deviceId }))
  })
  await page.goto(server.resolvedUrls.local[0])
})
after(async () => {
  await browser?.close()
  await server?.close()
  assert.deepEqual(errors, [])
})

test('cube styles switch in place, persist and leave the lesson alone', async () => {
  const style = page.locator('#cube-style')
  const canvas = page.locator('#model canvas')
  await click('solver')
  assert.equal(await style.inputValue(), 'simplified')
  const simplified = await canvas.screenshot()
  await style.selectOption('classic')
  const classic = await canvas.screenshot()
  await style.selectOption('speed')
  const speed = await canvas.screenshot()
  assert.ok(!simplified.equals(classic) && !classic.equals(speed) && !speed.equals(simplified))
  await page.reload()
  assert.equal(await style.inputValue(), 'speed')
  await click('home')
  await click('lessons')
  await click('demo')
  await click('play')
  const move = await page.locator('.goal').elementHandle()
  const original = await canvas.elementHandle()
  for (const id of ['classic', 'speed', 'simplified']) {
    await style.selectOption(id)
    assert.ok(await move.evaluate((el) => el.isConnected))
    assert.ok(await original.evaluate((el) => el.isConnected))
  }
  await click('home')
})

test('detailed cubes block the view through a seam, even mid-turn', async () => {
  await page.evaluate(async () => {
    const { Cube } = await import('/src/cube.ts')
    const { solved } = await import('/src/engine.ts')
    for (const style of ['classic', 'speed']) {
      const cube = new Cube(document.createElement('div'), style)
      const { renderer, camera, pivot } = cube
      const gl = renderer.getContext()
      renderer.setSize(128, 128, false)
      cube.show(solved, { move: 'R' })
      // Look straight down the gap where four pieces meet, not at a sticker.
      camera.position.set(0.5, 0.5, 13)
      for (const elapsed of [0, 1525]) {
        cube.draw(cube.start + elapsed)
        cube.guide.visible = false
        pivot.rotation.set(0, 0, 0)
        camera.clearViewOffset()
        camera.fov = 4
        camera.updateProjectionMatrix()
        renderer.render(cube.scene, camera)
        const pixels = new Uint8Array(128 * 128 * 4)
        gl.readPixels(0, 0, 128, 128, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
        for (let i = 3; i < pixels.length; i += 4) {
          if (pixels[i] !== 255) throw Error(`${style} has a transparent gap at ${elapsed}ms`)
        }
      }
      cube.dispose()
    }
  })
})

test('bilingual lesson, explanation, replay, and finish', async () => {
  await page.locator('#language').selectOption('de')
  assert.match(await page.locator('h1').textContent(), /heute/)
  await click('lessons')
  await click('demo')
  await click('play')
  await click('why')
  assert.ok(await page.locator('.note').innerText())
  await click('result')
  await click('play')
  await page.locator('#language').selectOption('en')
  for (let i = 0; i < 15 && (await button('advance').count()); i++) {
    await click('advance')
    if (await button('play').count()) await click('play')
  }
  assert.match(await page.locator('h2').innerText(), /You did it/i)
  await click('home')
})

test('lesson controls stay put across turns, explanations, and milestones', async () => {
  const bounds = () => page.locator('.step-buttons .primary').boundingBox()
  for (const [width, height] of [
    [1280, 800],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height })
    await click('lessons')
    await click('demo')
    const ready = await bounds()
    await click('play')
    await click('why')
    assert.deepEqual(await bounds(), ready)
    await click('result')
    assert.deepEqual(await bounds(), ready)
    for (let i = 0; i < 15 && !(await button('long-demo').count()); i++) {
      await page.keyboard.press('ArrowRight')
      assert.deepEqual(await bounds(), ready)
    }
    await click('home')
  }
  await page.setViewportSize({ width: 820, height: 1180 })
})

test('teaching mode keeps explanations beside the cube as the lesson advances', async () => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await click('lessons')
  await click('demo')
  await click('teaching')
  await click('play')
  const note = page.locator('.note')
  const cube = await page.locator('.stage').boundingBox()
  assert.ok((await note.boundingBox()).x > cube.x + cube.width)
  const pos = await button('advance').boundingBox()
  await click('advance')
  assert.ok(await note.innerText())
  assert.deepEqual(await button('advance').boundingBox(), pos)
  await click('home')
  await page.reload()
  await click('lessons')
  await click('demo')
  await click('play')
  assert.ok(await note.isVisible())
  await click('teaching')
  assert.equal(await note.count(), 0)
  await click('home')
  await page.setViewportSize({ width: 820, height: 1180 })
})

test('optional transcript follows moves, respects highlighting and remembers settings', async () => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await click('lessons')
  await click('demo')
  const pane = page.locator('.transcript')
  assert.equal(await pane.count(), 0)
  await click('notation')
  await click('play')
  const active = pane.locator('[aria-current=step]')
  const list = pane.locator('ol')
  const highlight = pane.locator('input')
  const code = () => active.locator('code').innerText()
  const bg = () => active.locator('button').evaluate((el) => getComputedStyle(el).backgroundColor)
  const first = await code()
  const step = await button('advance').boundingBox()
  assert.ok((await pane.boundingBox()).x > step.x + step.width)
  assert.match(first, /^[URFDLB]['2]?$/)
  assert.equal(first, await page.locator('.goal code').innerText())
  assert.ok((await active.innerText()).includes(await page.locator('h2').innerText()))
  const blue = await bg()
  await page.keyboard.press('ArrowRight')
  assert.notEqual(await code(), first)
  assert.deepEqual(await button('advance').boundingBox(), step)
  await page.keyboard.press('ArrowLeft')
  assert.equal(await code(), first)
  await page.locator('#language').selectOption('de')
  assert.match(await active.innerText(), /Dreh/i)
  await highlight.uncheck()
  assert.notEqual(await bg(), blue)
  await page.reload()
  await click('lessons')
  await click('demo')
  assert.ok(await pane.isVisible())
  assert.ok(!(await highlight.isChecked()))
  await page.locator('#language').selectOption('en')
  await click('play')
  while (await button('advance').count()) {
    await click('advance')
    if (await button('play').count()) await click('play')
  }
  assert.equal(await active.count(), 0)
  await click('long-demo')
  await click('play')
  await list.evaluate((el) => (el.scrollTop = 500))
  await click('advance')
  assert.equal(await list.evaluate((el) => el.scrollTop), 500)
  await highlight.check()
  assert.equal(await list.evaluate((el) => el.scrollTop), 0)
  for (let i = 0; i < 15; i++) await page.keyboard.press('ArrowRight')
  assert.ok(await list.evaluate((el) => el.scrollTop > 0))
  assert.ok(
    await active.evaluate((el) => {
      const r = el.getBoundingClientRect(),
        l = el.parentElement.getBoundingClientRect()
      return r.top >= l.top && r.bottom <= l.bottom
    }),
  )
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(await page.evaluate(() => document.body.scrollWidth <= document.documentElement.clientWidth))
  await click('notation')
  assert.equal(await pane.count(), 0)
  await click('home')
  await page.setViewportSize({ width: 820, height: 1180 })
})

test('lesson keys step once, go back, and respect focused controls', async () => {
  await click('lessons')
  await click('demo')
  await page.keyboard.press('Space')
  const heading = () => page.locator('h2').innerText()
  const first = await heading()
  const phases = page.locator('.phase-list li')
  assert.equal(await phases.count(), 7)
  assert.equal(await phases.first().getAttribute('aria-current'), 'step')
  assert.ok(await button('advance').isVisible())
  await page.keyboard.down('ArrowRight')
  const second = await heading()
  assert.notEqual(second, first)
  await page.keyboard.down('ArrowRight')
  await page.keyboard.up('ArrowRight')
  assert.equal(await heading(), second)
  await page.keyboard.press('ArrowLeft')
  assert.equal(await heading(), first)
  await button('why').focus()
  await page.keyboard.press('Space')
  assert.ok(await page.locator('.note').isVisible())
  await page.keyboard.press('Space')
  assert.equal(await heading(), first) // Close the preview without confirming a move.
  await page.keyboard.press('Space')
  assert.equal(await heading(), second)
  for (let i = 0; i < 15 && !(await button('long-demo').count()); i++) {
    await page.keyboard.press('ArrowRight')
  }
  assert.match(await heading(), /You did it/)
  assert.equal(await page.locator('.phase-list .complete').count(), 7)
  await page.keyboard.press('ArrowLeft')
  assert.equal(await page.locator('.phase-list [aria-current]').count(), 1)
  assert.ok(await button('advance').isVisible())
  await click('home')
})

test('manual colors: randomize all six sides, keep the draft and teach the displayed cube', async () => {
  await page.setViewportSize({ width: 390, height: 844 })
  await click('solver')
  await click('manual')
  await click('paint-R')
  await click('square-0')
  await click('randomize')
  const colors = () =>
    page.locator('.faces .grid i').evaluateAll((cells) => cells.map((c) => c.style.getPropertyValue('--c')))
  const first = await colors()
  assert.equal(first.length, 54)
  assert.ok(await button('solve').isEnabled())
  await page.locator('#language').selectOption('de')
  assert.match(await button('randomize').innerText(), /Zufallswürfel/i)
  await click('randomize')
  assert.notDeepEqual(await colors(), first)
  await click('review-back')
  assert.match(await button('square-0').getAttribute('aria-label'), /Rot/)
  await click('undo')
  assert.match(await button('square-0').getAttribute('aria-label'), /Leer/)
  await page.locator('#language').selectOption('en')
  await click('randomize')
  const shown = await colors()
  await click('solve')
  const expected = await page.evaluate(async () => {
    const { solved, side } = await import('/src/engine.ts')
    const { COLORS } = await import('/src/palette.ts')
    const { start } = JSON.parse(localStorage.progress)
    if (start === solved) throw Error('Expected a scramble')
    return [...'FRBLUD'].flatMap((f) => [...side(start, f)].map((c) => COLORS[c]))
  })
  assert.deepEqual(shown, expected)
  await click('tricks')
  assert.ok(await page.locator('.trick-card').count())
  await click('home')
  await page.setViewportSize({ width: 820, height: 1180 })
})

test('manual colors, invalid cube, correction and validation', async () => {
  await click('lessons')
  await click('manual')
  for (const f of 'FRBLUD') {
    await click('fill')
    if (f === 'F') {
      await click('paint-R')
      await click('square-0')
    }
    await click('paint-next')
  }
  assert.ok(await button('solve').isDisabled())
  await click('edit-F')
  await click('square-0')
  await click('paint-next')
  await click('solve')
  assert.match(await page.locator('h2').innerText(), /You did it/i)
  await click('home')
})

const present = (state, f) => {
  const offset = colorOrder.indexOf(f) * 9
  return page.evaluate((face) => (window.face = face), state.slice(offset, offset + 9))
}

async function checkMirror(tab, mirrored) {
  await tab.locator(`[data-action=mirror][aria-pressed=${mirrored}]:enabled`).waitFor()
  const transforms = await tab
    .locator('.feed > :is(video,svg), .live-feed > :is(video,svg)')
    .evaluateAll((els) => els.map((el) => new DOMMatrix(getComputedStyle(el).transform).a))
  assert.deepEqual(transforms, mirrored ? [-1, -1] : [1, 1])
}

test('worker and live camera: choose device, auto-scan, persist, replan after several wrong turns', async () => {
  await click('solver')
  await click('scan')
  await page.locator('#cameras').waitFor()
  await checkMirror(page, false)
  await click('flip')
  await checkMirror(page, true)
  await click('mirror')
  await checkMirror(page, false)
  await page.locator('#cameras').selectOption('environment')
  await checkMirror(page, false)
  await click('mirror')
  await checkMirror(page, true)
  await click('flip')
  await checkMirror(page, false)
  await click('flip')
  await checkMirror(page, true)
  assert.deepEqual(await page.evaluate(() => window.cameras), [
    'environment',
    'user',
    'environment',
    'user',
    'environment',
  ])
  // Even with a mirrored preview the scanner must recover the original cube.
  for (const f of 'BLUFDR') {
    await present(scramble, f)
    if (f !== 'R') await page.locator(`[data-side=${f}].saved`).waitFor()
  }
  await click('solve')
  const saved = () => page.evaluate(() => JSON.parse(localStorage.progress))
  assert.equal((await saved()).start, scramble)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Space')
  await page.reload()
  await click('resume')
  await click('play')
  assert.equal((await saved()).index, 1)
  await page.evaluate(() => (window.face = ''))
  await click('check')
  // Don't bail out on a single unexpected face, or infer the rest of the
  // cube from one plausible mistake. Keep collecting until all six are in.
  assert.match(await page.locator('#prompt').innerText(), /Start on any side/i)
  const wrong = await page.evaluate(async (state) => {
    const engine = await (await import('/src/engine.ts')).createEngine()
    return engine.apply(state, "L U R' F2")
  }, scramble)
  for (const f of 'RBFDUL') {
    await present(wrong, f)
    if (f !== 'L') await page.locator(`[data-side=${f}].saved`).waitFor()
  }
  assert.match(await button('accept').innerText(), /Make a new plan/i)
  assert.equal((await saved()).start, scramble)
  await click('accept')
  assert.equal((await saved()).start, wrong)
})

async function sendPhotos(state) {
  const files = []
  for (const [i, f] of [...'DLBLUFR'].entries()) {
    const offset = colorOrder.indexOf(f) * 9
    let side = state.slice(offset, offset + 9)
    for (let n = 0; n < i % 4; n++) side = [6, 3, 0, 7, 4, 1, 8, 5, 2].map((j) => side[j]).join('')
    const photo = await page.evaluate((face) => window.snapshot(face), side)
    files.push({
      name: `${i}.png`,
      mimeType: 'image/png',
      buffer: Buffer.from(photo.split(',')[1], 'base64'),
    })
  }
  await page.locator('#photo').setInputFiles(files)
}

test('photo input: shuffled views, duplicates, and arbitrary quarter-turns', async () => {
  await click('home')
  await click('solver')
  await click('scan')
  await sendPhotos(scramble)
  await click('solve')
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.progress).start), scramble)
})

test('striped 3x3 asks for the deciding edge, in either language, and accepts one photo', async () => {
  await page.goto(server.resolvedUrls.local[0])
  await click('solver')
  await click('scan')
  const moves = 'L2 R2'
  await page.evaluate(setupRotation, { scramble: moves })
  const [state, pair] = await page.evaluate(async (moves) => {
    const { solved } = await import('/src/engine.ts')
    const { frame } = window.renderRotation({ pitch: 43, roll: 7, size: 210 })
    const c = document.createElement('canvas')
    c.width = c.height = 360
    c.getContext('2d').putImageData(frame, 0, 0)
    return [window.rotationEngine.apply(solved, moves), c.toDataURL()]
  }, moves)
  await sendPhotos(state)
  await page.locator('.mini-view.both').waitFor()
  assert.match(await page.locator('#prompt').innerText(), /white and green centers/)
  assert.equal(await page.locator('.thumbnail.asked').count(), 2)
  assert.equal(await button('review-scan').count(), 0)
  await page.locator('#language').selectOption('de')
  assert.match(await page.locator('#prompt').innerText(), /Weiß und Grün/)
  await page.locator('#language').selectOption('en')
  await page.locator('#photo').setInputFiles({
    name: 'edge.png',
    mimeType: 'image/png',
    buffer: Buffer.from(pair.split(',')[1], 'base64'),
  })
  await click('solve')
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.progress).start), state)
})

test('fast solve skips lessons, saves the verified moves and resumes the same route', async () => {
  await click('home')
  await click('lessons')
  await click('demo')
  await click('fast')
  await button('play').waitFor()
  assert.match(await page.locator('.goal').innerText(), /Shortest solution · 5 turns/i)
  await click('play')
  assert.match(await page.locator('.goal').innerText(), /Fast solve/i)
  assert.match(await page.locator('.progress + small').innerText(), /1 of 5/i)
  assert.equal(await page.locator('.phase-list').count(), 0)
  await click('home')
  await click('solver')
  await click('scan')
  await sendPhotos(scramble)
  await click('fast')
  await click('notation')
  await click('play')
  const saved = () => page.evaluate(() => JSON.parse(localStorage.progress))
  const { start, route } = await saved()
  assert.equal(start, scramble)
  const moves = route.moves.split(' ')
  assert.ok(moves.length > 0 && moves.length <= 20)
  assert.deepEqual(await page.locator('.transcript code').allInnerTexts(), moves)
  await click('advance')
  await page.reload()
  await click('resume')
  await click('play')
  assert.equal(await page.locator('.goal code').innerText(), moves[1])
  assert.deepEqual((await saved()).route, route)
  await click('notation')
  for (let i = 1; i < moves.length; i++) await click('advance')
  assert.match(await page.locator('h2').innerText(), /You did it/i)
  assert.equal(await page.evaluate(() => localStorage.progress), undefined)
})

test('Fast solve replaces a six-turn shortcut with a proven five-turn route and remembers it', async () => {
  await click('home')
  const start = await page.evaluate(async () => {
    const { createEngine, solved } = await import('/src/engine.ts')
    const engine = await createEngine()
    return engine.apply(solved, "F' U F2 U2 D2")
  })
  await click('solver')
  await click('scan')
  await sendPhotos(start)
  await click('fast')
  await button('play').waitFor()
  assert.match(await page.locator('.goal').innerText(), /Shortest solution · 5 turns/i)
  const saved = await page.evaluate(() => JSON.parse(localStorage.progress))
  assert.equal(saved.start, start)
  assert.equal(saved.route.optimal, true)
  assert.equal(saved.route.moves.split(' ').length, 5)
  await page.reload()
  await click('resume')
  await page.locator('#language').selectOption('de')
  assert.match(await page.locator('.goal').innerText(), /Kürzeste Lösung · 5 Züge/i)
  await page.locator('#language').selectOption('en')
})

test('hard scrambles fall back to verified moves without claiming optimality', async () => {
  const result = await page.evaluate(async () => {
    const { createEngine, solved } = await import('/src/engine.ts')
    const { search } = await import('/src/search.ts')
    const engine = await createEngine()
    const start = engine.apply(solved, "U R2 L' D B2 D2 F R' U2 L D2 F2 B L' R D' F' L")
    let callbacks = 0
    const cancel = search(start, solved, () => callbacks++)
    cancel()
    const route = await new Promise((resolve) => search(start, solved, resolve))
    return { callbacks, optimal: route.optimal, valid: engine.apply(start, route.moves) === solved }
  })
  assert.deepEqual(result, { callbacks: 0, optimal: false, valid: true })
})

test('all home patterns work in both directions and finish with the right goal', async () => {
  await click('home')
  const saved = () => page.evaluate(() => JSON.parse(localStorage.progress))
  const solved = [...colorOrder].map((c) => c.repeat(9)).join('')
  const goals = new Set()
  const ids = [
    'stripes', 'checkerboard', 'plusMinus',
    'spots', 'hi', 'tetris',
    'anaconda', 'cube', 'crosses',
    'tripleCube', 'giftBox', 'superflip',
  ]
  for (const id of ids) {
    await click('patterns')
    const card = button('pattern-' + id)
    assert.equal(await card.locator('svg rect').count(), 27)
    await card.click()
    const { start, route } = await saved()
    assert.equal(start, solved)
    assert.equal(route.pattern, id)
    assert.notEqual(route.target, solved)
    goals.add(route.target)
    await click('home')
    await click('patterns')
    await click('patterns-pattern')
    await card.click()
    const undo = await saved()
    assert.equal(undo.start, route.target)
    assert.equal(undo.route.target, solved)
    await click('home')
  }
  assert.equal(goals.size, ids.length)
  await click('patterns')
  await click('pattern-checkerboard')
  await click('notation')
  await page.locator('#language').selectOption('de')
  assert.match(await page.locator('.transcript strong').innerText(), /Schachbrett/i)
  await click('notation')
  await page.locator('#language').selectOption('en')
  await click('play')
  for (let i = 0; i < 6; i++) await click('advance')
  assert.match(await page.locator('.lesson-copy p').innerText(), /Checkerboard/i)
  await click('fast')
  await button('play').waitFor()
  assert.equal((await saved()).route.target, solved)
})

test('patterns from a scan retain the cube, palette and goal across mistakes', async () => {
  await click('home')
  await click('solver')
  await click('scan')
  await sendPhotos(scramble)
  await click('patterns')
  assert.equal(await button('patterns-pattern').count(), 0)
  await click('patterns-back')
  await click('patterns')
  await click('pattern-spots')
  await click('play')
  const saved = () => page.evaluate(() => JSON.parse(localStorage.progress))
  const { start, route, palette } = await saved()
  assert.equal(start, scramble)
  assert.equal(route.pattern, 'spots')
  assert.deepEqual(palette[0], [248, 246, 247])
  assert.ok(route.moves.split(' ').length <= 22)
  for (let i = 0; i < 54; i += 9) {
    const face = route.target.slice(i, i + 9)
    assert.equal(new Set(face.slice(0, 4) + face.slice(5)).size, 1)
    assert.notEqual(face[0], face[4])
  }
  await click('check')
  const wrong = await page.evaluate(async (state) => {
    const engine = await (await import('/src/engine.ts')).createEngine()
    return engine.apply(state, "L U R' F2")
  }, scramble)
  await sendPhotos(wrong)
  await click('accept')
  await button('play').waitFor()
  const replan = await saved()
  assert.equal(replan.start, wrong)
  assert.equal(replan.route.target, route.target)
  assert.deepEqual(replan.palette, palette)
  await page.reload()
  await click('resume')
  assert.match(await page.locator('.goal').innerText(), /Six spots/i)
  await click('home')
  await click('patterns')
  await click('patterns-scan')
  await sendPhotos(scramble)
  assert.match(await button('patterns').innerText(), /Pick a pattern/i)
  await click('patterns')
  await button('pattern-checkerboard').waitFor()
})

test('dim sticker colors brighten for display but the original measurements survive', async () => {
  await click('home')
  await page.evaluate(() =>
    Object.assign(window.palette, {
      U: '#bebbba',
      R: '#a01f2b',
      F: '#0b8e58',
      D: '#c0ab1f',
      L: '#eb752b',
      B: '#237aac',
    }),
  )
  await click('solver')
  await click('scan')
  await sendPhotos(scramble)
  await button('solve').waitFor()
  const center = (f) =>
    button(`edit-${f}`)
      .locator('.grid i:nth-child(5)')
      .evaluate((el) => getComputedStyle(el).backgroundColor.match(/\d+/g).map(Number))
  const white = await center('U')
  assert.ok(Math.min(...white) >= 245)
  const blue = await center('B')
  assert.ok(blue[2] > 200 && blue[2] > blue[1] && blue[1] > blue[0])
  assert.ok((await center('L'))[1] > (await center('R'))[1] + 50)
  await click('solve')
  const { start, palette } = await page.evaluate(() => JSON.parse(localStorage.progress))
  assert.equal(start, scramble)
  assert.deepEqual(palette[0], [190, 187, 186])
  assert.deepEqual(palette[5], [35, 122, 172])
  await page.reload()
  await click('resume')
  assert.equal(
    await page
      .locator('.orientation .dot')
      .first()
      .evaluate((el) => getComputedStyle(el).backgroundColor),
    `rgb(${white.join(', ')})`,
  )
})

test('a pink cube keeps its measured palette through review, resume, language and checks', async () => {
  await click('home')
  await page.evaluate(() => {
    window.palette.U = '#fc9fb3'
  })
  await click('solver')
  await click('scan')
  await sendPhotos(scramble)
  await button('solve').waitFor()
  const pink = 'rgb(252, 159, 179)'
  const color = (selector) =>
    page
      .locator(selector)
      .first()
      .evaluate((e) => getComputedStyle(e).backgroundColor)
  assert.equal(await color('[data-action=edit-U] .grid i:nth-child(5)'), pink)
  assert.equal(await button('edit-U').getAttribute('aria-label'), 'Pink')
  await click('edit-U')
  assert.equal(await color('[data-action=paint-U]'), pink)
  await click('paint-next')
  await click('solve')
  assert.equal(await color('.orientation .dot'), pink)
  assert.match(await page.locator('.phase-list').innerText(), /Pink cross/i)
  const saved = () => page.evaluate(() => JSON.parse(localStorage.progress))
  assert.equal((await saved()).start, scramble)
  assert.deepEqual((await saved()).palette[0], [252, 159, 179])
  await page.reload()
  await click('resume')
  await page.locator('#language').selectOption('de')
  assert.match(await page.locator('.orientation').innerText(), /Pink oben/i)
  assert.equal(await color('.orientation .dot'), pink)
  await page.locator('#language').selectOption('en')
  await click('play')
  await click('check')
  await page.evaluate(() => {
    window.palette.U = '#f499ad'
  })
  await sendPhotos(scramble)
  await button('accept').waitFor()
  assert.match(await page.locator('h2').innerText(), /That matches/i)
  await click('accept')
  assert.equal(await color('.orientation .dot'), pink)
  await click('home')
  await click('lessons')
  await click('demo')
  assert.match(await page.locator('.orientation').innerText(), /White on top/i)
  await click('home')
  await page.reload()
})

test('nonstandard opposite pairs can be recovered from a scrambled cube', async () => {
  await click('home')
  await page.evaluate(() =>
    Object.assign(window.palette, { F: '#8824d7', B: '#de2135', R: '#07bd73', L: '#ef54aa' }),
  )
  await click('solver')
  await click('scan')
  await sendPhotos(scramble)
  await button('solve').waitFor()
  await click('solve')
  const { start, palette } = await page.evaluate(() => JSON.parse(localStorage.progress))
  assert.ok(palette.some((c) => c.join(',') === '239,84,170'))
  assert.ok(palette.some((c) => c.join(',') === '136,36,215'))
  // The chosen orientation can differ from our test rig. Check every
  // sticker against the physical face of that color, allowing only roll.
  const original = await page.evaluate(() => window.palette)
  const key = palette.map((rgb) => Object.values(original).indexOf('#' + Buffer.from(rgb).toString('hex')))
  const labels = Object.keys(original)
  const physical = [...start].map((f) => labels[key[colorOrder.indexOf(f)]]).join('')
  for (let i = 0; i < 6; i++) {
    const scan = physical.slice(i * 9, i * 9 + 9)
    const offset = colorOrder.indexOf(scan[4]) * 9
    let side = scramble.slice(offset, offset + 9)
    for (let roll = 0; roll < 3 && side !== scan; roll++)
      side = [6, 3, 0, 7, 4, 1, 8, 5, 2].map((j) => side[j]).join('')
    assert.equal(scan, side)
  }
  await click('home')
  await page.reload()
})

test('check: resume a distant step without replacing the original lesson', async () => {
  await click('home')
  await click('solver')
  await click('scan')
  await sendPhotos(scramble)
  await click('solve')
  const [next, later] = await page.evaluate(async (start) => {
    const engine = await (await import('/src/engine.ts')).createEngine()
    const { plan } = await import('/src/lessons.ts')
    const { timeline } = plan(engine, { start, index: 0, practice: false })
    return [timeline[1], timeline[8]]
  }, scramble)
  await click('play')
  await click('check')
  await sendPhotos(later)
  await button('accept').waitFor()
  assert.match(await page.locator('h2').innerText(), /I found your step/i)
  await click('review-back')
  const saved = () => page.evaluate(() => JSON.parse(localStorage.progress))
  assert.equal((await saved()).index, 0)
  await click('result')
  await click('check')
  await sendPhotos(next)
  await button('accept').waitFor()
  assert.match(await page.locator('h2').innerText(), /You did that turn/i)
  await click('accept')
  assert.equal((await saved()).index, 1)
  await click('play')
  await click('check')
  await sendPhotos(later)
  await click('accept')
  assert.equal((await saved()).start, scramble)
  assert.equal((await saved()).index, 8)
})

test('moving 3D cube: recover six faces through perspective, drift and roll', async () => {
  const moves = "R U2 L F' D2 R' B2 U F L2 D B' R2 U' L D2 F2"
  await page.evaluate(setupRotation, { scramble: moves })
  const result = await page.evaluate(
    async ({ moves, poses }) => {
      const { Tracker } = await import('/src/tracker.ts')
      const { faces, solved } = await import('/src/engine.ts')
      const engine = window.rotationEngine
      const tracker = new Tracker()
      const expected = engine.apply(solved, moves)
      for (const [i, pose] of poses.entries()) {
        const { frame } = window.renderRotation(pose, i)
        tracker.update(engine.detectAll(frame))
        if (Object.keys(tracker.samples).length === 6) {
          const a = engine.assemble(
            [...faces].flatMap((f) => tracker.samples[f]),
            tracker.up,
          )
          if (a.alternatives === 1) return { state: a.state, expected, up: tracker.up }
        }
      }
      return { state: '', expected, up: tracker.up }
    },
    { moves, poses: sweep() },
  )
  assert.equal(result.state, result.expected)
  assert.match(result.up, /[URFDLB]/, 'linked neighboring views')
})

test('two photos from opposite corners capture all six sides', async () => {
  await click('home')
  await click('solver')
  await click('scan')
  const moves = "R U2 L F' D2 R' B2 U F L2 D B' R2 U' L D2 F2"
  await page.evaluate(setupRotation, { scramble: moves })
  const [images, expected] = await page.evaluate(async (moves) => {
    const { solved } = await import('/src/engine.ts')
    const c = document.createElement('canvas')
    c.width = c.height = 360
    const images = [0, 1].map((i) => {
      const { frame } = window.renderRotation(
        { yaw: -35 + i * 180, pitch: i ? -35 : 35, roll: 15, size: 200 },
        i,
      )
      c.getContext('2d').putImageData(frame, 0, 0)
      return c.toDataURL()
    })
    return [images, window.rotationEngine.apply(solved, moves)]
  }, moves)
  const files = images.map((img, i) => ({
    name: `${i}.png`,
    mimeType: 'image/png',
    buffer: Buffer.from(img.split(',')[1], 'base64'),
  }))
  await page.locator('#photo').setInputFiles(files)
  await click('solve')
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.progress).start), expected)
  await click('play')
  await click('check')
  await page.locator('#photo').setInputFiles(files[1])
  await page.locator('.collection[data-count="3"]').waitFor()
  assert.equal(await button('accept').count(), 0)
  await page.locator('.thumbnail.saved').first().click()
  await page.locator('.collection[data-count="2"]').waitFor()
  await page.locator('#photo').setInputFiles(files)
  await button('accept').waitFor()
  assert.match(await page.locator('h2').innerText(), /That matches/i)
  await click('accept')
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.progress).index), 0)
})

test('nearly solved cube needs a shared edge to disambiguate roll', async () => {
  await page.evaluate(setupRotation, { scramble: 'R' })
  const result = await page.evaluate(async () => {
    const { Tracker } = await import('/src/tracker.ts')
    const { faces, solved } = await import('/src/engine.ts')
    const engine = window.rotationEngine
    const tracker = new Tracker()
    const read = () =>
      engine.assemble(
        [...faces].flatMap((f) => tracker.samples[f]),
        tracker.up,
      )
    for (const [i, [yaw, pitch]] of [
      [0, 0],
      [-90, 0],
      [-180, 0],
      [-270, 0],
      [0, 90],
      [0, -90],
    ].entries()) {
      const { frame } = window.renderRotation({ yaw, pitch, roll: i * 90, size: 210 }, i)
      tracker.update(engine.detectAll(frame), true)
    }
    const before = read()
    const { frame } = window.renderRotation({ yaw: -42, pitch: 2, roll: 7, size: 216 })
    tracker.update(engine.detectAll(frame), true)
    return { before, after: read(), expected: engine.apply(solved, 'R') }
  })
  assert.equal(result.before.alternatives, 2)
  assert.equal(result.after.alternatives, 1)
  assert.equal(result.after.state, result.expected)
})

test('both generated packs match the current script and every clip decodes', async () => {
  const checked = await page.evaluate(async () => {
    const { lines } = await import('/src/lines.ts')
    const audio = new OfflineAudioContext(1, 1, 24000)
    const results = []
    for (const [i, lang] of ['en', 'de'].entries()) {
      const pack = await (await fetch(`/src/voices/${lang}.bin`)).arrayBuffer()
      const end = new Uint8Array(pack).indexOf(10)
      const { index, sha256 } = JSON.parse(new TextDecoder().decode(pack.slice(0, end)))
      const script = Object.values(lines)
        .map((pair) => pair[i])
        .join('\n')
      const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(script))
      const digest = Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('')
      if (sha256 !== digest) throw Error(`Stale ${lang} narration. Run npm run voices.`)
      for (const key of Object.keys(lines)) {
        const [from, to] = index[key]
        const clip = await audio.decodeAudioData(pack.slice(end + 1 + from, end + 1 + to))
        if (clip.duration < 0.25 || !clip.getChannelData(0).some((x) => Math.abs(x) > 0.05))
          throw Error(`${lang}: ${key}`)
      }
      results.push(Object.keys(index).length)
    }
    return results
  })
  assert.ok(checked[0] >= 100)
  assert.equal(checked[0], checked[1])
})

test('recordings play without system voices and cancel on new moves, mute or language switch', async () => {
  const tab = await browser.newPage({ locale: 'en-US' })
  tab.setDefaultTimeout(5000)
  try {
    await tab.addInitScript(() => {
      Object.defineProperty(window, 'speechSynthesis', { value: undefined })
      window.played = []
      const src = AudioBufferSourceNode.prototype
      const start = src.start,
        stop = src.stop
      src.start = function (at) {
        this.entry = { at, duration: this.buffer.duration, stopped: false }
        window.played.push(this.entry)
        start.call(this, at)
      }
      src.stop = function () {
        this.entry.stopped = true
        stop.call(this)
      }
    })
    const files = []
    tab.on('request', (req) => {
      const match = new URL(req.url()).pathname.match(/\/(en|de)\.bin$/)
      if (match && req.resourceType() === 'fetch') files.push(match[1])
    })
    const tap = (action) => tab.locator(`[data-action=${action}]`).first().click()
    const played = (n) => tab.waitForFunction((count) => window.played.length === count, n)
    await tab.goto(server.resolvedUrls.local[0])
    await tap('lessons')
    await tap('demo')
    assert.deepEqual(files, [])
    await tap('sound')
    await played(1)
    await tap('play')
    await played(3)
    const [intro, stage, turn] = await tab.evaluate(() => window.played)
    assert.ok(intro.stopped)
    assert.ok(turn.at >= stage.at + stage.duration)
    await tab.locator('#language').selectOption('de')
    await played(5)
    await tap('why')
    await played(6)
    await tap('sound')
    assert.ok(await tab.evaluate(() => window.played.every((clip) => clip.stopped)))
    assert.deepEqual(files, ['en', 'de'])
  } finally {
    await tab.close()
  }
})

test('fallback speech waits for German, uses regional voices and drops stale requests', async () => {
  const tab = await browser.newPage({ locale: 'en-US' })
  try {
    await tab.addInitScript(() => {
      Object.defineProperty(window, 'AudioContext', { value: undefined })
      const synth = new EventTarget()
      const english = { lang: 'en-US', default: true }
      let voices = [english]
      window.spoken = []
      window.loadVoices = (...languages) => {
        voices = [english, ...languages.map((lang) => ({ lang }))]
        synth.dispatchEvent(new Event('voiceschanged'))
      }
      synth.getVoices = () => voices
      synth.cancel = () => {}
      synth.speak = (u) => window.spoken.push([u.voice?.lang, u.lang, u.text])
      Object.defineProperty(window, 'speechSynthesis', { value: synth })
      window.SpeechSynthesisUtterance = class {
        constructor(text) {
          this.text = text
        }
      }
    })
    await tab.goto(server.resolvedUrls.local[0])
    const select = (language) => tab.locator('#language').selectOption(language)
    const tap = (action) => tab.locator(`[data-action=${action}]`).click()
    await select('de')
    await tap('sound')
    await tap('lessons')
    await tap('demo')
    assert.deepEqual(await tab.evaluate(() => window.spoken), [])
    await tab.evaluate(() => window.loadVoices('de_AT'))
    const first = await tab.evaluate(() => window.spoken)
    assert.equal(first.length, 1)
    assert.deepEqual(first[0].slice(0, 2), ['de_AT', 'de-AT'])
    assert.match(first[0][2], /Bildschirm/)
    await tab.evaluate(() => window.loadVoices('de-AT', 'de-DE'))
    await tap('play')
    await tab.evaluate(() => window.loadVoices())
    await tap('why')
    await select('en')
    await tab.evaluate(() => window.loadVoices('de-DE'))
    assert.deepEqual(await tab.evaluate(() => window.spoken.map(([voice]) => voice)), [
      'de_AT',
      'de-DE',
      'en-US',
    ])
    await tab.evaluate(() => window.loadVoices())
    await select('de')
    await tab.getByText('Keine deutsche Stimme verfügbar.').waitFor({ timeout: 4000 })
    assert.equal(await tab.evaluate(() => window.spoken.length), 3)
  } finally {
    await tab.close()
  }
})

test('hands-on practice sets up each challenge, hides the answer and returns to solved', async () => {
  await click('home')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.evaluate((start) => {
    localStorage.progress = JSON.stringify({ start, index: 3, practice: false })
  }, scramble)
  const saved = await page.evaluate(() => localStorage.progress)
  await click('lessons')
  await click('practice')
  const mixes = ['R', 'R U', "R' D R", "R U R' U'", "R' D R U F", "R B' L U2 D F2 R U' L2 B D2"]
  for (const [i, mix] of mixes.entries()) {
    const card = button('drill-' + i)
    assert.equal(await card.locator('svg rect').count(), 27)
    await card.click()
    assert.match(await page.locator('.lesson-copy p').innerText(), /solved cube/i)
    if ((await button('notation').getAttribute('aria-pressed')) === 'false') await click('notation')
    const moves = mix.split(' ')
    assert.deepEqual(await page.locator('.transcript code').allInnerTexts(), moves)
    await click('play')
    for (const move of moves) {
      assert.match(await page.locator('.goal').innerText(), /Mix your cube/i)
      assert.equal(await page.locator('.goal code').innerText(), move)
      await page.keyboard.press('ArrowRight')
    }
    await page.keyboard.press('ArrowLeft')
    assert.equal(await page.locator('.goal code').innerText(), moves.at(-1))
    await click('advance')
    await page.keyboard.press('Space')
    assert.equal(await page.locator('h2').innerText(), 'Your turn!')
    assert.equal(await page.locator('.transcript, .goal code, [data-action=advance]').count(), 0)
    await click('hint')
    await page.locator('#language').selectOption('de')
    assert.match(await page.locator('h2').innerText(), /Tipp/i)
    assert.ok(
      await page.evaluate(
        () =>
          document.body.scrollWidth <= innerWidth &&
          document.querySelector('.lesson-footer').getBoundingClientRect().bottom <= innerHeight,
      ),
    )
    await page.locator('#language').selectOption('en')
    await click('reveal')
    assert.match(await page.locator('.goal').innerText(), /Solve it/i)
    const answer = await page.locator('.transcript code').allInnerTexts()
    assert.equal(answer.length, moves.length)
    assert.ok(
      await page.evaluate(
        async (seq) => {
          const { createEngine, solved } = await import('/src/engine.ts')
          return (await createEngine()).apply(solved, seq) === solved
        },
        [mix, ...answer].join(' '),
      ),
    )
    for (const move of answer) {
      assert.equal(await page.locator('.goal code').innerText(), move)
      await click('advance')
    }
    await click('practice')
  }
  await click('drill-0')
  await click('notation')
  await click('play')
  await click('advance')
  await click('solved-it')
  await click('repeat-drill')
  assert.match(await page.locator('.goal').innerText(), /Mix your cube/i)
  assert.equal(await page.evaluate(() => localStorage.progress), saved)
  await click('home')
  await page.setViewportSize({ width: 820, height: 1180 })
  await page.evaluate(() => localStorage.removeItem('progress'))
})

test('practice uses a scan to reach the selected position and can verify the child’s solve', async () => {
  await click('home')
  await page.reload()
  const saved = await page.evaluate(() => localStorage.progress)
  await click('lessons')
  await click('practice')
  await click('drill-4')
  await click('check')
  await sendPhotos(scramble)
  await button('accept').waitFor()
  assert.match(await page.locator('h2').innerText(), /set it up/i)
  await click('accept')
  await button('play').waitFor()
  if ((await button('notation').getAttribute('aria-pressed')) === 'false') await click('notation')
  const moves = await page.locator('.transcript code').allInnerTexts()
  const [target, solved] = await page.evaluate(
    async ({ scramble, moves }) => {
      const { createEngine, solved } = await import('/src/engine.ts')
      return [(await createEngine()).apply(scramble, moves.join(' ')), solved]
    },
    { scramble, moves },
  )
  assert.equal(target, 'UUUUUUBLDLBBURRURRLFFLFRFDRUFBDDDFFDFFDLLDDBRLLLBBBBRR')
  await click('play')
  await click('check')
  await sendPhotos(target)
  await button('accept').waitFor()
  assert.match(await page.locator('h2').innerText(), /Ready!/i)
  await click('accept')
  assert.equal(await page.locator('h2').innerText(), 'Your turn!')
  await click('check')
  await sendPhotos(solved)
  await button('accept').waitFor()
  assert.match(await page.locator('h2').innerText(), /You solved it/i)
  await click('accept')
  assert.equal(await button('repeat-drill').count(), 1)
  assert.equal(await page.evaluate(() => localStorage.progress), saved)
})

test('coach ties the trick to the correct turns, previews the goal and never advances on preview', async () => {
  await click('home')
  await page.evaluate(() => {
    localStorage.teaching = 'true'
    localStorage.notation = 'true'
    localStorage.language = 'en'
    localStorage.progress = JSON.stringify({
      start: 'UUUUUUUULFRRFRRURRFFDFFDLLFDDRDDDFFDLLLLLLDBBBBBBBBBRR',
      index: 0,
      practice: false,
    })
  })
  await page.reload()
  await click('resume')
  await click('play')
  const card = page.locator('.reason .trick-name')
  const transcript = page.locator('.transcript')
  assert.match(await card.innerText(), /Insert a corner/i)
  assert.match(await button('explain-guided').innerText(), /Left Trigger/i)
  assert.match(await page.locator('.reason .note').innerText(), /which side/i)
  assert.equal(await transcript.locator('.trick-name').innerText(), await card.innerText())
  assert.deepEqual(await transcript.locator('[data-trick=insert] code').allInnerTexts(), ["R'", "D'", 'R'])
  await click('advance')
  assert.match(await page.locator('.note').innerText(), /slide the corner/i)
  assert.equal(await card.locator('i.now:nth-child(2)').count(), 1)
  const saved = await page.evaluate(() => localStorage.progress)
  await click('goal')
  assert.equal(await button('advance').count(), 0)
  assert.equal(
    await page
      .locator('.target-face .grid i')
      .evaluateAll((nodes) => new Set(nodes.map((n) => n.style.getPropertyValue('--c'))).size),
    1,
  )
  assert.equal(await transcript.locator('[aria-current] code').innerText(), "D'")
  await page.keyboard.press('ArrowRight')
  assert.equal(await page.evaluate(() => localStorage.progress), saved)
  assert.equal(await page.locator('.goal code').innerText(), "D'")
  await page.locator('#language').selectOption('de')
  assert.match(await card.innerText(), /Ecke einsetzen/i)
  assert.equal(await transcript.locator('.trick-name').innerText(), await card.innerText())
  await click('advance')
  assert.match(await page.locator('.note').innerText(), /Seite zurück/i)
  await click('teaching')
  assert.equal(await button('goal').count(), 0)
  await click('home')
  await click('lessons')
  await click('demo')
  await click('fast')
  await button('play').waitFor()
  assert.equal(await button('teaching').count(), 0)
  assert.equal(await transcript.locator('.trick-name, .guided-name').count(), 0)
  await click('play')
  assert.equal(await button('explain-guided').count(), 0)
  await click('notation')
  await page.locator('#language').selectOption('en')
  await click('home')
})

test('named groups cover solver lessons, including mirrored insertions, setups and repeated twists', async () => {
  const { names, insertions, flips, rounds } = await page.evaluate(async () => {
    const { createEngine, solved } = await import('/src/engine.ts')
    const { plan, trickLesson } = await import('/src/lessons.ts')
    const { coachCue, cueText } = await import('/src/coach.ts')
    const { pieceLocation } = await import('/src/cube.ts')
    const engine = await createEngine()
    const names = new Set(),
      insertions = new Set(),
      flips = new Set(),
      rounds = new Set()
    let state = solved,
      seed = 88
    for (let i = 0; i < 60; i++) {
      for (let j = 0; j < 20; j++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        state = engine.apply(state, 'URFDLB'[(seed >>> 8) % 6] + ['', "'", '2'][(seed >>> 16) % 3])
      }
      const { turns, timeline } = plan(engine, { start: state, index: 0, practice: false })
      for (const [index, turn] of turns.entries()) {
        const { beat, step, total, move, piece, goal } = turn
        if (!cueText(goal) || !cueText(coachCue(beat, step, turns[index - 1]?.stage !== turn.stage)))
          throw Error('Missing coach text')
        if (beat.number > step || beat.length - beat.number > total - step)
          throw Error('Group crosses lesson')
        if (step === 1) {
          const { guided } = turn
          if (!guided && goal !== 'white_edge') throw Error(`Missing trick for ${goal}`)
          if (guided) {
            const example = trickLesson(guided).moves
            const group = turns.slice(index, index + total)
            if (group.some((t) => t.guided !== guided || t.move !== t.local || t.trick))
              throw Error('Changed grip')
            if (engine.apply(timeline[index], example) !== timeline[index + total]) throw Error(guided.id)
            if (goal !== 'middle_edge' && group.map((t) => t.move).join(' ') !== example)
              throw Error(guided.id)
          }
        }
        if (beat.number !== 1) continue
        names.add(beat.trick)
        const moves = turns.slice(index, index + beat.length).map((t) => t.move)
        if (beat.trick === 'insert') {
          if (pieceLocation(timeline[index], piece)[0] !== move[0]) throw Error('Wrong insert')
          insertions.add(move)
        }
        if (beat.trick === 'flip') flips.add(beat.intro)
        if (beat.trick === 'twist') {
          if (moves.join(' ') !== "L' U' L U") throw Error('Wrong twist')
          rounds.add(beat.round)
        }
      }
    }
    return { names: [...names], insertions: [...insertions], flips: [...flips], rounds: [...rounds] }
  })
  assert.equal(names.length, 12)
  assert.equal(insertions.length, 8)
  assert.equal(flips.length, 3)
  assert.equal(rounds.length, 6)
})

test('Live uses a full video stream: regrip, correction, camera changes and hands-free completion', async () => {
  const tab = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'en-US' })
  tab.on('pageerror', (e) => errors.push(e))
  tab.setDefaultTimeout(6000)
  const tap = (a) => tab.locator(`[data-action=${a}]`).first().click()
  const phase = (name) => tab.locator(`.live-panel[data-phase=${name}]`).waitFor()
  const index = () => tab.evaluate(() => JSON.parse(localStorage.progress).index)
  const show = (moves, x = 32, pitch = 28, yaw = -39, roll = 5) =>
    tab.evaluate((args) => window.present(...args), [moves, x, pitch, yaw, roll])
  try {
    await tab.addInitScript(() => {
      localStorage.teaching = 'true'
      localStorage.progress = JSON.stringify({
        start: 'UUUUUUUULFRRFRRURRFFDFFDLLFDDRDDDFFDLLLLLLDBBBBBBBBBRR',
        index: 0,
        practice: false,
      })
    })
    await tab.goto(server.resolvedUrls.local[0])
    await tap('resume')
    await tab.evaluate(setupRotation)
    await tab.evaluate(() => {
      const start = JSON.parse(localStorage.progress).start
      const canvas = document.createElement('canvas')
      canvas.width = 360
      canvas.height = 270
      const pen = canvas.getContext('2d')
      window.presentSmall = () => {
        pen.fillStyle = '#242424'
        pen.fillRect(0, 0, 360, 270)
        const paints = { F: '#07bd73', D: '#f7df1c', L: '#f17818' }
        ;[...start.slice(18, 27)].forEach((letter, i) => {
          pen.fillStyle = paints[letter]
          pen.beginPath()
          pen.roundRect(192 + 14 * (i % 3), 115 + 14 * Math.floor(i / 3), 12, 12, 2)
          pen.fill()
        })
      }
      window.present = (moves, x, pitch, yaw, roll) => {
        window.setRotationState(window.rotationEngine.apply(start, moves))
        const { frame } = window.renderRotation({ x, pitch, yaw, roll, size: 144 })
        pen.putImageData(frame, 0, -45)
      }
      setInterval(() => pen.drawImage(canvas, 0, 0), 60)
      window.tracks = []
      // WebKit's live-stream mediaTime can stay at zero as new frames arrive.
      const request = HTMLVideoElement.prototype.requestVideoFrameCallback
      HTMLVideoElement.prototype.requestVideoFrameCallback = function (callback) {
        return request.call(this, (time, frame) => callback(time, { ...frame, mediaTime: 0 }))
      }
      navigator.mediaDevices.getUserMedia = async () => {
        const stream = canvas.captureStream(20)
        window.tracks.push(stream.getVideoTracks()[0])
        return stream
      }
    })
    // The camera missed the start, but the result is unambiguous. Catch up
    // once without requiring a manual confirmation or a repeated turn.
    await show("R'")
    const toggle = tab.locator('.lesson-options [data-action=live]')
    assert.equal(await toggle.getAttribute('aria-pressed'), 'false')
    assert.equal(await toggle.getAttribute('aria-label'), 'Live mode')
    await tap('live')
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true')
    await phase('watch')
    // The camera sees the result on the grip screen, but this isn't a turn yet.
    await tab.waitForFunction(() => document.querySelector('.live-feed video')?.currentTime > 0.8)
    assert.equal(await index(), 0)
    await tap('play')
    assert.ok(await tab.locator('[data-action=advance]').isVisible())
    assert.match(await tab.locator('h2').innerText(), /right side down/i)
    await tab.waitForFunction(() => JSON.parse(localStorage.progress).index === 1)
    await phase('ready')
    assert.match(await tab.locator('.live-reward').innerText(), /Got it!/i)
    await tab.waitForTimeout(700)
    assert.equal(await index(), 1)
    // Back up. A manual confirmation should also anchor the next step,
    // but must not claim a camera match.
    await tap('prev')
    await tab.waitForTimeout(900)
    await phase('start')
    assert.equal(await index(), 0)
    await tap('advance')
    await phase('ready')
    assert.equal(await tab.locator('.live-reward').count(), 0)
    await tap('prev')
    // A small front face is below the full-frame lattice threshold. Its
    // right column must land at the original position, not at 2x zoom.
    await tab.evaluate(() => window.presentSmall())
    await phase('ready')
    const box = await tab.locator('.live-arrow polygon').evaluate((el) => {
      const { x, width } = el.getBBox()
      return { x, width }
    })
    assert.ok(Math.abs(box.x - 291) < 5 && Math.abs(box.width - 17) < 5, JSON.stringify(box))
    assert.equal(await tab.locator('.live-feed').evaluate((el) => getComputedStyle(el).transform), 'none')
    await show('')
    await phase('ready')
    await tab.waitForSelector('.live-feed .live-arrow')
    assert.equal(await tab.locator('.live-strip i').count(), 3)
    assert.equal(await tab.locator('.live-status').innerText(), 'Target colors')
    await tap('live-replay')
    await phase('ready')
    assert.equal(await tab.evaluate(() => window.tracks.length), 1)
    assert.equal(await index(), 0)
    await show('', -63, 25, 40, 11)
    await tab.waitForTimeout(650)
    assert.equal(await tab.locator('.live-feed').evaluate((el) => getComputedStyle(el).transform), 'none')
    assert.equal(await index(), 0)
    await checkMirror(tab, false)
    await tap('live-flip')
    await show('')
    await phase('ready')
    // Synthetic tracks omit facingMode: fall back to the requested facing.
    await checkMirror(tab, true)
    await tap('mirror')
    await checkMirror(tab, false)
    await phase('ready')
    assert.deepEqual(await tab.evaluate(() => window.tracks.map((t) => t.readyState)), ['ended', 'live'])
    // Jumping the transcript clears the previous observation, not the camera.
    await tap('notation')
    await tap('jump-1')
    await tap('jump-0')
    await tap('notation')
    await phase('ready')
    await show('U')
    await phase('undo')
    await checkMirror(tab, false)
    await tap('mirror')
    await checkMirror(tab, true)
    assert.match(await tab.locator('h2').innerText(), /top to the right/i)
    assert.equal(await index(), 0)
    await show('')
    await phase('ready')
    const liveBounds = () => tab.locator('.stage, .step-buttons, .live-panel').evaluateAll((els) =>
      els.map((el) => [el.offsetLeft, el.offsetTop, el.offsetWidth, el.offsetHeight]),
    )
    const playing = await liveBounds()
    await tap('goal')
    assert.equal(await tab.locator('[data-action=live]').count(), 1)
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true')
    assert.deepEqual(await liveBounds(), playing)
    assert.equal(await tab.evaluate(() => window.tracks.at(-1).readyState), 'live')
    await phase('watch')
    await show("R'")
    await tab.waitForTimeout(900)
    assert.equal(await index(), 0)
    await show('')
    await tap('play')
    await phase('ready')
    assert.equal(await tab.evaluate(() => window.tracks.length), 2) // only the explicit camera flip
    // A turn and a natural regrip, not a simultaneous corner scan.
    await show("R'", 64, 0, 0, 0)
    await tab.waitForTimeout(2100)
    assert.equal(await index(), 0)
    assert.doesNotMatch(await tab.locator('.live-status').innerText(), /show|center|tilt/i)
    await show("R'", -25, 89, 0, 0)
    await tab.waitForFunction(() => JSON.parse(localStorage.progress).index === 1)
    assert.match(await tab.locator('.live-reward').innerText(), /Got it!/i)
    await tab.waitForTimeout(600)
    assert.equal(await index(), 1)
    await show("R' D'", -38)
    await tab.waitForFunction(() => JSON.parse(localStorage.progress).index === 2)
    await show("R' D' R")
    await tab.locator('.trophy').waitFor()
    assert.ok(
      await tab.evaluate(
        () => !localStorage.progress && window.tracks.every((t) => t.readyState === 'ended'),
      ),
    )

    // In the two-turn Stripes pattern either direction is a valid start to L2.
    await tap('home')
    await tap('patterns')
    await tap('pattern-stripes')
    await tap('play')
    const solved = "R' D' R"
    await show(solved)
    await tap('live')
    await phase('ready')
    await show(solved + " L'")
    await phase('half')
    assert.match(await tab.locator('h2').innerText(), /left side up/i)
    assert.equal(await index(), 0)
    await show(solved + ' L2')
    await tab.waitForFunction(() => JSON.parse(localStorage.progress).index === 1)
    assert.match(await tab.locator('h2').innerText(), /right side up, twice/i)
    await tap('live')
    assert.equal(await toggle.getAttribute('aria-pressed'), 'false')
    assert.equal(await tab.evaluate(() => window.tracks.at(-1).readyState), 'ended')
  } finally {
    await tab.close()
  }
})

test('Live stays optional when the camera is unavailable or the page is hidden', async () => {
  await click('home')
  await click('lessons')
  await click('practice')
  await click('drill-0')
  await click('play')
  await page.evaluate(() => {
    const camera = navigator.mediaDevices.getUserMedia
    navigator.mediaDevices.getUserMedia = async () => {
      navigator.mediaDevices.getUserMedia = camera
      throw new DOMException('Denied', 'NotAllowedError')
    }
  })
  await click('live')
  await button('live-retry').waitFor()
  await button('advance').waitFor()
  await click('live-retry')
  await page.waitForFunction(() => document.querySelector('.live-panel video')?.srcObject?.active)
  assert.ok(
    await page.evaluate(() => {
      const stream = document.querySelector('.live-panel video').srcObject
      Object.defineProperty(document, 'hidden', { value: true, configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
      delete document.hidden
      return !stream.active && !document.querySelector('.live-panel')
    }),
  )
  await click('advance')
  assert.match(await page.locator('h2').innerText(), /Your turn/i)
  await click('home')
})

const cornerChoice = 'LUDUUURUBLRBLRBRLUDFDDFFFRBDFUDDDUBFBLFDLBLFLRBULBRRRF'
const lastChoice = 'UUUUUUUUURRRRRRDLRFFFFFFLBRDDFDDDFDDLLLLLLLFBBBBBBBBRD'

async function pickFrom(start) {
  await page.evaluate((start) => {
    localStorage.language = 'en'
    localStorage.notation = 'false'
    localStorage.progress = JSON.stringify({ start, index: 0, practice: false })
  }, start)
  await page.reload()
  await click('resume')
  await click('tricks')
}

test('turn colors: directions and double turns match across languages, headings and move lists', async () => {
  await page.evaluate(() => {
    localStorage.notation = 'true'
    localStorage.language = 'en'
  })
  await page.reload()
  await click('patterns')
  await click('pattern-checkerboard')
  const color = (selector) => page.locator(selector).evaluate((el) => getComputedStyle(el).color)
  await click('jump-4') // F2
  const green = await color('h2 .turn-right')
  const blue = await color('h2 .turn-twice')
  const red = await color('[data-action=jump-1] .turn-left')
  assert.equal(new Set([green, blue, red]).size, 3)
  assert.equal(await page.locator('h2 .turn-right').innerText(), 'clockwise')
  assert.equal(await page.locator('h2 .turn-twice').innerText(), 'twice')
  assert.equal(await page.locator('.transcript .turn-twice').count(), 6)
  await page.locator('#language').selectOption('de')
  assert.equal(await page.locator('h2 .turn-right').innerText(), 'im Uhrzeigersinn')
  assert.equal(await page.locator('h2 .turn-twice').innerText(), 'zweimal')
  assert.equal(await color('.transcript [aria-current] .turn-twice'), blue)
  assert.equal(await color('[data-action=jump-0] .turn-right'), green)
  await click('jump-2')
  assert.equal(await page.locator('h2 .turn-left').innerText(), 'links')
  assert.equal(await color('h2 .turn-left'), red)
  await click('home')
  await click('patterns')
  await click('patterns-pattern')
  await click('pattern-spots')
  await click('jump-3') // F'
  assert.equal(await page.locator('h2 .turn-left').innerText(), 'gegen den Uhrzeigersinn')
  assert.equal(await color('h2 .turn-left'), red)
  await page.locator('#language').selectOption('en')
  assert.equal(await page.locator('h2 .turn-left').innerText(), 'counterclockwise')
  assert.equal(await page.locator('h2 .turn-right').count(), 0)
  await click('home')
})

test('transcript: jump forward and back in Six spots, stop Live and resume at the chosen turn', async () => {
  await page.setViewportSize({ width: 393, height: 852 })
  await page.evaluate(() => {
    localStorage.language = 'de'
    localStorage.notation = 'true'
  })
  await page.reload()
  await click('patterns')
  await click('pattern-spots')
  const list = page.locator('.transcript')
  const saved = () => page.evaluate(() => JSON.parse(localStorage.progress))
  const rows = list.locator('li button')
  assert.equal(await rows.count(), 8)
  await rows.nth(5).locator('code').click()
  assert.equal((await saved()).index, 5)
  assert.equal(await page.locator('.goal code').innerText(), "B'")
  assert.match(await list.locator('h3').innerText(), /6 \/ 8/i)
  await click('result')
  await rows.nth(1).click()
  assert.equal((await saved()).index, 1)
  assert.equal(await list.locator('[aria-current] code').innerText(), "D'")
  assert.match(await page.locator('h2').innerText(), /untere Reihe nach links/i)
  await click('live')
  await page.waitForFunction(() => document.querySelector('.live-panel video')?.srcObject?.active)
  const track = await page.evaluateHandle(
    () => document.querySelector('.live-panel video').srcObject.getVideoTracks()[0],
  )
  await rows.last().click()
  assert.equal(await track.evaluate((t) => t.readyState), 'ended')
  assert.equal((await saved()).index, 7)
  await page.reload()
  await click('resume')
  assert.match(await list.locator('h3').innerText(), /8 \/ 8/i)
  await rows.first().click()
  await click('advance')
  assert.equal((await saved()).index, 1)
  await click('home')
})

test('guided solve names the trick even without coaching, and its example never moves the playhead', async () => {
  await page.evaluate(() => {
    localStorage.teaching = 'false'
  })
  await pickFrom(cornerChoice)
  await click('guided')
  await click('play')
  const active = button('explain-guided')
  assert.match(await active.innerText(), /Tip the corner/i)
  assert.equal(await active.locator('b').innerText(), 'Setup')
  await click('advance')
  assert.equal(await active.locator('b').innerText(), '1/7')
  await click('notation')
  const shown = () => page.locator('.goal code').innerText()
  assert.equal(await shown(), "B'")
  await click('why')
  assert.ok(await page.locator('.reason .note').isVisible())
  await click('play')
  const saved = await page.evaluate(() => localStorage.progress)
  await active.click()
  assert.match(await page.locator('.example-grip').innerText(), /Keep yours still/i)
  assert.deepEqual(await page.locator('.example-moves code').allInnerTexts(), [
    "L'",
    'U2',
    'L',
    'U',
    "L'",
    "U'",
    'L',
  ])
  await click('example-3')
  await page.locator('#language').selectOption('de')
  await click('close-example')
  assert.equal(await page.evaluate(() => localStorage.progress), saved)
  assert.match(await active.innerText(), /Ecke kippen/i)
  assert.equal(await shown(), "B'")
  await click('jump-24')
  assert.match(await active.innerText(), /Ecke befreien/i)
  assert.equal(await page.locator('.transcript [aria-current] .guided-name').innerText(), 'Ecke befreien')
  await click('prev')
  assert.equal(await active.locator('b').innerText(), '7/7')
  await click('home')
})

test('tricks: explain and scrub the reusable move before choosing or mid-trick without advancing', async () => {
  await pickFrom(cornerChoice)
  assert.match(await button('family-tip_corner').innerText(), /fewer turns/i)
  await click('family-burger_right')
  await click('why')
  assert.equal(await page.locator('.trick-guide h2').innerText(), 'Right Trigger')
  assert.match(await page.locator('.name-note').innerText(), /Burger/i)
  assert.match(await page.locator('.trick-guide').innerText(), /right hand/i)
  await click('close-example')
  await click('piece-URF')
  const saved = () => page.evaluate(() => localStorage.progress)
  const start = await saved()
  await click('why')
  assert.deepEqual(await page.locator('.trick-guide h3').allTextContents(), [
    'Why this trick?',
    'How to spot it',
    'How it goes',
  ])
  const example = page.locator('.example-moves')
  const move = () => example.locator('[aria-current=step]').innerText()
  assert.deepEqual(await example.locator('code').allInnerTexts(), ['R', 'U', "R'"])
  assert.equal(await page.locator('.example-setup .turn-right').innerText(), 'right')
  assert.equal(await page.locator('.trick-guide .instructions .turn-left').innerText(), 'left')
  await example.locator('button').last().click()
  assert.equal(await move(), "R'")
  await page.keyboard.press('ArrowLeft')
  assert.equal(await move(), 'U')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  assert.match(await page.locator('.example-controls').innerText(), /After the trick/i)
  await click('close-example')
  assert.equal(await saved(), start)
  await click('begin-trick')
  await click('advance')
  await click('advance')
  const mid = await saved()
  assert.equal(JSON.parse(mid).index, 2)
  await click('why')
  await page.locator('#language').selectOption('de')
  assert.match(await page.locator('.trick-guide').innerText(), /So erkennst du ihn/i)
  assert.equal(await page.locator('.trick-guide h2').innerText(), 'Burger rechts')
  assert.match(await page.locator('.name-note').innerText(), /Right Trigger/i)
  await page.keyboard.press('ArrowRight')
  assert.equal(await move(), 'R')
  assert.equal(await page.locator('.example-controls .turn-right').innerText(), 'rechte')
  assert.equal(
    await example.locator('button').first().getAttribute('aria-label'),
    '1. Dreh die rechte Seite nach oben.',
  )
  await click('close-example')
  assert.equal(await saved(), mid)
  assert.match(await page.locator('h2').innerText(), /obere Reihe nach links/i)
  await click('home')
})

test('tricks: selection only changes outlines, never the sticker colors', async () => {
  const counts = await page.evaluate(async (state) => {
    const { Cube } = await import('/src/cube.ts')
    const cube = new Cube(document.createElement('div'))
    const attrs = cube.blocks.geometry.attributes
    const paints = () => ['paintX', 'paintY', 'paintZ'].flatMap((key) => [...attrs[key].array])
    cube.show(state)
    const normal = paints()
    const counts = [{ selectable: ['URF', 'UBR'] }, { piece: 'URF' }, {}].map((options) => {
      cube.show(state, options)
      if (paints().some((c, i) => c !== normal[i])) throw Error('Sticker paint changed')
      return attrs.border.array.filter((w) => w > 0).length
    })
    cube.dispose()
    return counts
  }, cornerChoice)
  assert.deepEqual(counts, [2, 4, 0]) // two choices, one corner + three centers, no marks
})

test('tricks: tap a cubie, branch, resume in the chosen grip and physically undo', async () => {
  await page.setViewportSize({ width: 390, height: 844 })
  await pickFrom(cornerChoice)
  const saved = () => page.evaluate(() => JSON.parse(localStorage.progress))
  const canvas = page.locator('#model canvas')
  const box = await canvas.boundingBox()
  const x = box.x + box.width * 0.5,
    y = box.y + box.height * 0.42
  // Dragging from an eligible corner must not select it. Tap the red
  // sticker of the upper front right corner after resetting the view.
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 80, y + 10)
  await page.mouse.up()
  assert.equal(await page.locator('.trick-card').count(), 4)
  await click('reset-view')
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  )
  await page.mouse.click(x, y)
  assert.equal(await page.locator('.trick-card').count(), 2)
  await click('family-tip_corner')
  await click('outcome')
  assert.equal((await saved()).lessons, undefined)
  await click('outcome')
  await click('all-tricks')
  await click('family-burger_triple')
  assert.equal(await page.locator('.target-list button').count(), 2)
  await click('piece-UBR')
  await click('begin-trick')
  const { lessons } = await saved()
  assert.equal(lessons[0].piece, 'UBR')
  assert.equal(lessons[0].trick.id, 'burger_triple')
  const moves = lessons[0].moves.split(' ')
  await click('advance')
  assert.equal(await button('tricks').count(), 0)
  const grip = await page.locator('.orientation').innerText()
  await page.reload()
  await click('resume')
  assert.equal(await page.locator('.orientation').innerText(), grip)
  await click('play')
  await click('notation')
  const local = [lessons[0].trick.setup, lessons[0].trick.moves].filter(Boolean).join(' ').split(' ')
  assert.deepEqual((await page.locator('.transcript code').allInnerTexts()).slice(0, moves.length), local)
  await click('notation')
  for (let i = 1; i < moves.length; i++) await click('advance')
  assert.equal((await saved()).choosing, true)
  await page.reload()
  await click('resume')
  await click('undo-trick')
  await click('begin-trick')
  for (const _ of moves) await click('advance')
  await click('guided')
  const progress = await saved()
  assert.equal(progress.index, moves.length * 2)
  assert.deepEqual(progress.lessons[0], lessons[0])
  assert.equal(progress.lessons[1].trick.id, 'undo')
  assert.equal(progress.lessons[2].trick, undefined)
  assert.equal(
    await page.evaluate(async (progress) => {
      const { createEngine } = await import('/src/engine.ts')
      const { plan } = await import('/src/lessons.ts')
      return plan(await createEngine(), progress).timeline[progress.index]
    }, progress),
    cornerChoice,
  )
})

test('tricks: choose an achievement, try it independently, compare before continuing', async () => {
  await pickFrom(lastChoice)
  assert.match(await button('family-lrrl').innerText(), /Ub perm/i)
  await click('aim-6')
  assert.equal(await button('family-lrrl').count(), 0)
  await page.locator('#language').selectOption('de')
  assert.match(await button('family-fish').innerText(), /Sune \(Fisch\)/i)
  await click('family-fish')
  await click('own-trick')
  assert.equal(await button('advance').count(), 0)
  await click('compare')
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.progress).index), 0)
  await click('matched')
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.progress).index), 7)
  assert.ok(await button('undo-trick').isVisible())
  await click('home')
})

test('tricks: every named option has coaching, a verified local frame and a solved continuation', async () => {
  const examples = await page.evaluate(async (start) => {
    const { createEngine, solved } = await import('/src/engine.ts')
    const { branch, plan, trickLesson } = await import('/src/lessons.ts')
    const { trickTitle, trickInfo, trickBeat } = await import('/src/trick-copy.ts')
    const { trickExample } = await import('/src/tricks.ts')
    const { language, german } = await import('/src/ui.ts')
    const originalLanguage = german ? 'de' : 'en'
    const examples = {}
    function checkInfo(o) {
      language('en')
      const en = trickInfo(o)
      const english = trickTitle(o.id)
      language('de')
      const de = trickInfo(o)
      examples[o.id] = [o.moves, english, trickTitle(o.id)]
      language(originalLanguage)
      for (const key of ['purpose', 'why', 'spot', 'how']) {
        if (!en[key] || !de[key] || en[key] === de[key]) throw Error(`${o.id}: ${key}`)
      }
    }
    checkInfo({ id: 'undo' })
    const engine = await createEngine()
    let state = start
    for (let trial = 0; trial < 50; trial++) {
      state = engine.apply(state, "R B' L U2 D F2 R U' L2 B D2")
      let cube = state
      for (let n = 0; n < 36 && cube !== solved; n++) {
        const { options } = engine.tricks(cube)
        for (const o of options) {
          const lesson = trickLesson(o)
          if (!trickTitle(o.id)) throw Error(o.id)
          const moves = lesson.moves.split(' ')
          for (let i = 0; i < moves.length; i++) if (!trickBeat(o, i + 1)) throw Error(o.id)
          if (examples[o.id]) continue
          checkInfo(o)
          const end = engine.apply(cube, lesson.moves)
          if (o.finishes !== engine.tricks(end).done[o.stage]) throw Error(o.id)
          const { local: sequence, state: aligned } = trickExample(engine, cube, o, 0)
          if (o.id === 'twists') {
            if (sequence.join(' ') !== "R' D' R D") throw Error(o.id)
          } else {
            const first = moves.length - sequence.length
            if (first && aligned !== engine.apply(cube, moves[0])) throw Error(o.id)
            if (trickExample(engine, cube, o, sequence.length + 1).state !== end) throw Error(o.id)
          }
          const original = plan(engine, { start: cube, index: 0, practice: false })
          const changed = branch(engine, original, o)
          if (changed.timeline.at(-1) !== solved) throw Error(o.id)
          const local = changed.turns
            .slice(0, moves.length)
            .map((t) => t.local)
            .join(' ')
          if (local !== [o.setup, o.moves].filter(Boolean).join(' ')) throw Error(o.id)
        }
        cube = engine.apply(cube, trickLesson(options[(trial + n) % options.length]).moves)
      }
      if (cube !== solved) throw Error('Trick loop')
    }
    return examples
  }, scramble)
  assert.equal(Object.keys(examples).length, 25) // 24 tricks plus undo
  // Match names to actual moves, including mirrors and extra top turns.
  assert.deepEqual(examples.fish, ["R U R' U R U2 R'", 'Sune', 'Sune (Fisch)'])
  assert.deepEqual(examples.fish_mirror, ["L' U' L U' L' U2 L", 'Left Sune', 'L-Sune'])
  assert.deepEqual(examples.edge_swap, ["R U R' U R U2 R' U", 'Sune + U', 'Sune + U'])
  assert.deepEqual(examples.lrrl, ["R' U R' U' R' U' R' U R U R' R'", 'Ub perm', 'Ub-Perm (LRRL)'])
  assert.deepEqual(examples.telephone, ["R U' R D2 R' U R D2 R2", 'Ab perm', 'Ab-Perm (Telefon)'])
  assert.deepEqual(examples.corner_cycle, ["U R U' L' U R' U' L", 'U + Niklas', 'U + Niklas'])
  assert.deepEqual(examples.corner_cycle_inverse, [
    "L' U R U' L U R' U'",
    'Left Niklas + U′',
    'Niklas links + U′',
  ])
})

test('browser history keeps the manual board, picker and example without recording taps or turns', async () => {
  const tab = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'en-US' })
  tab.setDefaultTimeout(4000)
  const control = (a) => tab.locator(`[data-action="${a}"]`).first()
  const tap = (a) => control(a).click()
  try {
    await tab.goto(server.resolvedUrls.local[0] + '#colors')
    await tap('paint-R')
    await tap('square-0')
    await tap('fill')
    await tap('paint-next')
    await tap('randomize')
    await tab.goBack()
    await control('fill').waitFor()
    assert.match(tab.url(), /#colors\/2$/)
    await tab.goBack()
    assert.match(await control('square-0').getAttribute('aria-label'), /Red/)
    await tab.goForward()
    await tab.goForward()
    await control('solve').waitFor()
    await tap('home')
    await tab.evaluate((start) => {
      localStorage.progress = JSON.stringify({ start, index: 0, practice: false })
    }, cornerChoice)
    await tab.reload()
    await tap('resume')
    await tap('tricks')
    await tap('family-burger_right')
    await tap('piece-URF')
    await tap('why')
    const buttons = tab.locator('.example-controls')
    const box = await buttons.boundingBox()
    for (let i = 0; i < 4; i++) {
      await tab.keyboard.press('ArrowRight')
      assert.deepEqual(await buttons.boundingBox(), box)
    }
    await tab.goBack()
    await control('begin-trick').waitFor()
    await tab.goBack()
    await control('piece-URF').waitFor()
    await tab.goForward()
    await tab.goForward()
    assert.match(await buttons.innerText(), /After the trick/i)
    await tap('close-example')
    await tap('begin-trick')
    await tap('advance')
    await tap('advance')
    const saved = await tab.evaluate(() => localStorage.progress)
    await tab.goBack()
    await control('begin-trick').waitFor()
    await tab.goForward()
    await control('advance').waitFor()
    assert.equal(await tab.evaluate(() => localStorage.progress), saved)
    assert.equal(JSON.parse(saved).index, 2)
  } finally {
    await tab.close()
  }
})

test('public anchors reopen the correct list, not the camera or a private lesson', async () => {
  const tab = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'de-DE' })
  tab.setDefaultTimeout(4000)
  const target = (a) => tab.locator(`[data-action="${a}"]`).first()
  try {
    await tab.goto(server.resolvedUrls.local[0] + '#practice')
    await target('drill-1').click()
    await target('play').click()
    await target('advance').click()
    await tab.goBack()
    await target('drill-1').waitFor()
    await target('home').click()
    await target('patterns').click()
    const box = await target('pattern-stripes').boundingBox()
    await target('patterns-pattern').click()
    assert.deepEqual(await target('pattern-stripes').boundingBox(), box)
    await tab.reload()
    assert.equal(await target('patterns-pattern').getAttribute('aria-pressed'), 'true')
    await target('pattern-checkerboard').click()
    await tab.goBack()
    assert.equal(await target('patterns-pattern').getAttribute('aria-pressed'), 'true')
    await tab.goto(server.resolvedUrls.local[0] + '#scan')
    await target('resume').waitFor()
    assert.equal(await tab.locator('video').count(), 0)
  } finally {
    await tab.close()
  }
})

test('all nine paint cells stay square and the board stays put on all six faces', async () => {
  await click('home')
  for (const [width, height] of [
    [320, 650],
    [390, 844],
    [1280, 950],
  ]) {
    await page.setViewportSize({ width, height })
    for (const language of ['en', 'de']) {
      await page.locator('#language').selectOption(language)
      await click('solver')
      await click('manual')
      const boxes = await page.evaluate(() => {
        const box = (el) => {
          const { x, y, width, height } = el.getBoundingClientRect()
          return [x, y, width, height]
        }
        return Array.from({ length: 6 }, () => {
          const layout = Array.from(
            document.querySelectorAll('.board button,.paint-tools,.orientation .dot'),
            box,
          )
          document.querySelector('[data-action=fill]').click()
          document.querySelector('[data-action=paint-next]').click()
          return layout
        })
      })
      for (const row of boxes) {
        assert.deepEqual(row, boxes[0])
        assert.equal(row.length, 12)
        for (const [, , w, h] of row.slice(2, 11))
          assert.ok(Math.abs(w - h) < 0.05, `${width} ${language} ${w}x${h}`)
      }
      await click('home')
    }
  }
  await page.setViewportSize({ width: 820, height: 1180 })
  await page.locator('#language').selectOption('en')
})

test('lesson goal, progress, explanation controls and teaching notes stay anchored as copy changes', async () => {
  await click('home')
  await pickFrom(cornerChoice)
  await click('guided')
  await click('play')
  if ((await button('teaching').getAttribute('aria-pressed')) === 'false') await click('teaching')
  if ((await button('notation').getAttribute('aria-pressed')) === 'false') await click('notation')
  for (const [width, height] of [
    [390, 844],
    [1280, 800],
  ]) {
    await page.setViewportSize({ width, height })
    for (const lang of ['en', 'de']) {
      await page.locator('#language').selectOption(lang)
      const positions = await page.evaluate(() => {
        const selectors = [
          '.stage',
          '.goal',
          '.progress',
          '.lesson-copy h2',
          '.reason',
          '.explain button',
          '.step-buttons',
          '.transcript',
        ]
        return [0, 1, 2, 3, 7, 9, 24, 35, 48].map((n) => {
          document.querySelector(`[data-action=jump-${n}]`).click()
          return selectors.map((s) => {
            const { x, y } = document.querySelector(s).getBoundingClientRect()
            return [s, Math.round(x + scrollX), Math.round(y + scrollY)]
          })
        })
      })
      for (const row of positions) assert.deepEqual(row, positions[0], `${lang} ${width}`)
    }
  }
  await click('home')
})

test('standalone trick examples work in every layer without changing the saved cube', async () => {
  const tab = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'en-US' })
  tab.setDefaultTimeout(4000)
  const tap = (a) => tab.locator(`[data-action="${a}"]`).first().click()
  try {
    await tab.goto(server.resolvedUrls.local[0] + '#lessons')
    await tap('library')
    let count = 0
    for (let layer = 0; layer < 3; layer++) {
      await tap(`layer-${layer}`)
      const cards = tab.locator('.library-card')
      for (const card of await cards.all()) {
        await card.click()
        await tap('example-1')
        assert.ok(await tab.locator('.example-moves [aria-current="step"]').innerText())
        await tap('close-example')
        count++
      }
    }
    assert.equal(count, 24)
    await tap('library-lrrl')
    await tab.reload()
    assert.match(await tab.locator('h2').innerText(), /Ub/i)
    await tap('speed/Ub')
    await tab.keyboard.press('ArrowRight')
    assert.match(await tab.locator('.pll-position').innerText(), /^1 \/ 11/i)
    await tab.goBack()
    await tab.locator('[data-action="speed/Ub"]').waitFor()
    assert.equal(await tab.evaluate(() => localStorage.progress), undefined)
  } finally {
    await tab.close()
  }
})

test('PLL selection, playback and training live independently of solve progress', async () => {
  const tab = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'en-US' })
  tab.setDefaultTimeout(5000)
  const control = (a) => tab.locator(`[data-action="${a}"]`).first()
  const tap = (a) => control(a).click()
  const failures = []
  tab.on('pageerror', e => failures.push(e))
  try {
    await tab.goto(server.resolvedUrls.local[0])
    const progress = await tab.evaluate((start) => {
      localStorage.progress = JSON.stringify({ start, index: 3, practice: false })
      return localStorage.progress
    }, scramble)
    await tap('speed')
    assert.equal(await tab.locator('.cfop-step').count(), 4)
    await tap('speed/pll')
    assert.equal(await tab.locator('.pll-card').count(), 21)
    assert.equal(await tab.locator('.pll-card[data-picked=true]').count(), 2)
    await tap('pick-two')
    assert.equal(await tab.locator('.pll-card[data-picked=true]').count(), 6)
    await tap('pick-none')
    assert.ok(await control('pll-recall').isDisabled())
    await tap('pick-H')
    assert.ok(await control('pll-recognize').isDisabled())
    await tap('pick-Z')
    await tap('case-H')
    await tap('pll-learned')
    await tab.reload()
    assert.equal(await control('pll-learned').getAttribute('aria-pressed'), 'true')
    await tap('pll-rate')
    await tap('pll-play')
    await tab.locator('.pll-notation button[aria-current=step][data-action=step-7]').waitFor()
    await tab.getByRole('button', { name: 'Play', exact: true }).waitFor()
    await tap('pll-back')
    assert.equal(await tab.locator('.pll-card[data-picked=true]').count(), 2)
    await tap('pll-recognize')
    // Always answering H guarantees one miss, regardless of shuffle.
    for (let i = 0; i < 2; i++) {
      await tap('train-pick-H')
      await tap('train-next')
    }
    assert.match(await tab.locator('.train-totals').innerText(), /1 \/ 2/i)
    await tap('train-weak')
    await tap('train-pick-Z')
    await tap('train-next')
    assert.match(await tab.locator('.train-totals').innerText(), /1 \/ 1/i)
    await tap('train-exit')
    await tap('pick-learned')
    await tap('pll-recall')
    await tap('train-reveal')
    await tap('train-yes')
    await tap('train-exit')
    await tap('pll-execute')
    await tab.keyboard.press('Space')
    await control('train-stop').waitFor()
    await tab.keyboard.press('Space')
    await tap('train-yes')
    await tap('train-exit')
    await tap('pll-stats')
    assert.equal(await tab.locator('tbody tr').count(), 2)
    await tap('train-tab-execute')
    assert.match(await tab.locator('tbody').innerText(), /H\s+1\/1/i)
    await tap('train-exit')
    await tap('case-Aa')
    await tap('pll-play')
    await tab.goBack()
    await control('case-Aa').waitFor()
    await tab.goForward()
    await tap('pll-back')
    await tap('speed')
    await tap('home')
    assert.equal(await tab.evaluate(() => localStorage.progress), progress)
    assert.deepEqual(failures, [])
  } finally {
    await tab.close()
  }
})

test('PLL video loads only on request, pauses the cube and links to the same chapter offline', async () => {
  const tab = await browser.newPage({ viewport: { width: 320, height: 568 }, locale: 'en-US' })
  tab.setDefaultTimeout(5000)
  const requests = []
  await tab.route(/youtube/, (route) => {
    requests.push(new URL(route.request().url()))
    return route.fulfill({ contentType: 'text/html', body: 'Video' })
  })
  const video = tab.locator('[data-action="pll-video"]')
  const dialog = tab.getByRole('dialog')
  try {
    await tab.goto(server.resolvedUrls.local[0] + '#speed/Ja')
    assert.match(await video.innerText(), /CubeHead on YouTube · 6:53/i)
    await tab.locator('[data-action="pll-play"]').click()
    assert.equal(requests.length, 0)
    await video.click()
    await tab.frameLocator('iframe').getByText('Video').waitFor()
    assert.equal(requests.length, 1)
    assert.equal(requests[0].origin + requests[0].pathname, 'https://www.youtube-nocookie.com/embed/QVXKNAjl_0k')
    assert.equal(requests[0].searchParams.get('start'), '413')
    const link = dialog.getByRole('link')
    assert.equal(await link.getAttribute('href'), 'https://www.youtube.com/watch?v=QVXKNAjl_0k&t=413s')
    const step = await tab.locator('.pll-position').innerText()
    await tab.keyboard.press('ArrowRight')
    assert.ok(await dialog.isVisible())
    await tab.keyboard.press('Escape')
    await tab.locator('iframe').waitFor({ state: 'detached' })
    assert.ok(await video.evaluate((el) => el === document.activeElement))
    assert.equal(await tab.locator('.pll-position').innerText(), step)
    assert.match(await tab.locator('[data-action="pll-play"]').innerText(), /^Play$/i)
    await tab.selectOption('#language', 'de')
    await tab.context().setOffline(true)
    await video.click()
    assert.match(await dialog.innerText(), /3D-Animation funktioniert auch offline/i)
    assert.equal(await tab.locator('iframe').count(), 0)
    assert.equal(await link.getAttribute('href'), 'https://www.youtube.com/watch?v=QVXKNAjl_0k&t=413s')
    await dialog.getByRole('button', { name: 'Schließen' }).click()
    await tab.locator('dialog').waitFor({ state: 'detached' })
  } finally {
    await tab.close()
  }
})

test('CFOP overview names the next stop, and the OLL and F2L sheets play, link and train like PLL', async () => {
  const tab = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'en-US' })
  tab.setDefaultTimeout(5000)
  const control = (a) => tab.locator(`[data-action="${a}"]`).first()
  const tap = (a) => control(a).click()
  const failures = []
  tab.on('pageerror', (e) => failures.push(e))
  const requests = []
  await tab.route(/youtube/, (route) => {
    requests.push(new URL(route.request().url()))
    return route.fulfill({ contentType: 'text/html', body: 'Video' })
  })
  const wide = () => tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
  try {
    await tab.goto(server.resolvedUrls.local[0] + '#speed')
    await tab.waitForSelector('.cfop-step')
    assert.deepEqual((await tab.locator('.cfop-step strong').allInnerTexts()).map((s) => s.toLowerCase()), ['1\ncross', '2\nf2l', '3\noll', '4\npll'])
    assert.match(await tab.locator('.cfop-next .primary').innerText(), /Start with the tutorial/i)
    assert.equal(await control('speed/tutorial').count(), 1)
    // The next stop follows what has been read and learned: PLL, OLL, cross, F2L.
    await tab.evaluate(() => {
      localStorage.pllTutorial = '0 111111'
      localStorage.pllLearned = 'Ub Ua H Z T Y'
    })
    await tab.reload()
    assert.match(await tab.locator('.cfop-next .primary').innerText(), /OLL: the tutorial/i)
    assert.match(await control('speed/pll').innerText(), /6 \/ 21 learned/i)
    await tab.evaluate(() => {
      localStorage.ollTutorial = '0 1111'
      localStorage.ollLearned = 'Line Hook Dot Sune AntiSune DoubleSune Pi Chameleon Kite Headlights'
    })
    await tab.reload()
    assert.match(await tab.locator('.cfop-next .primary').innerText(), /The cross underneath/i)
    assert.ok(await wide())

    await tap('speed/oll')
    assert.equal(await tab.locator('.pll-card').count(), 60)
    assert.deepEqual(await tab.locator('.pll-first .pll-card b').allInnerTexts(), [
      'Line',
      'Hook',
      'Dot',
      'Sune',
      'Anti-Sune',
      'Double Sune',
      'Pi',
      'Chameleon',
      'Kite',
      'Headlights',
    ])
    assert.equal(await tab.locator('.pll-start').count(), 0)
    assert.ok(await wide())
    // OLL pictures know yellow, gray, and corners left open while only edges count.
    const paints = await tab.locator('.pll-card svg rect').evaluateAll((all) => [
      ...new Set(all.map((r) => r.getAttribute('fill'))),
    ])
    assert.equal(paints.length, 2)
    assert.equal(await tab.locator('.pll-card').first().locator('rect[opacity]').count(), 12)
    await tap('case-Chameleon')
    assert.equal(await tab.locator('h2').innerText(), 'Chameleon')
    assert.match(tab.url(), /#speed\/oll\/Chameleon$/)
    assert.match(await control('pll-video').innerText(), /CubeHead on YouTube · 4:26/i)
    await tap('pll-video')
    await tab.frameLocator('iframe').getByText('Video').waitFor()
    assert.equal(requests[0].pathname, '/embed/6PSBaxlBqRg')
    assert.equal(requests[0].searchParams.get('start'), '266')
    await tab.keyboard.press('Escape')
    // Two layers turn together for the small letters, all the way to the end.
    assert.deepEqual(await tab.locator('.pll-notation button').allInnerTexts(), ['r', 'U', "R'", "U'", "r'", 'F', 'R', "F'"])
    await tap('pll-rate')
    await tap('pll-play')
    await tab.locator('.pll-notation button[aria-current=step][data-action=step-8]').waitFor()
    await tab.getByRole('button', { name: 'Play', exact: true }).waitFor()
    await tap('pll-setup')
    assert.equal(await tab.locator('h2').innerText(), 'Set up Chameleon')
    await tap('pll-solved')
    // The solver only turns outer layers. Its way there must end at the pictured case.
    const moves = await tab.locator('.pll-moves').innerText()
    const [actual, goal] = await tab.evaluate(async (moves) => {
      const { createEngine, solved } = await import('/src/engine.ts')
      const { ollCases, ollStart } = await import('/src/oll.ts')
      const { target } = await import('/src/pll.ts')
      const start = ollStart(ollCases.find((c) => c.id === 'Chameleon'))
      return [(await createEngine()).apply(solved, moves), target(start).state]
    }, moves)
    assert.equal(actual, goal)
    await tap('pll-ready')
    assert.match(await tab.locator('main').innerText(), /OLL setup[\s\S]*Chameleon is ready!/i)
    await tap('pll-practice')
    await tap('pll-back')
    await tap('pick-two')
    assert.equal(await tab.locator('.pll-card[data-picked=true]').count(), 10)
    await tap('pll-recognize')
    assert.equal(await tab.locator('.train-panel h2').innerText(), 'Which OLL is this?')
    assert.equal(await control('train-help').count() + (await tab.locator('.train-choices .btn').count()), 5)
    await tab.locator('.train-choices .btn').first().click()
    assert.match(await tab.locator('.train-panel h2').innerText(), /^It’s /i)
    // PLL results keep their names. Other sheets file theirs under the sheet.
    assert.match(await tab.evaluate(() => localStorage.getItem('pllTraining.v1')), /^\{"recognize:oll\/\w+"/)
    await tap('train-exit')

    await tab.goto(server.resolvedUrls.local[0] + '#speed/f2l')
    await tab.waitForSelector('.pll-start')
    assert.equal(await tab.locator('.pll-card').count(), 41)
    assert.equal(await tab.locator('.pll-first .pll-card').count(), 4)
    assert.equal(await tab.locator('.pll-start ol button').count(), 5)
    assert.equal(await control('pll-recognize').count(), 0)
    assert.ok(await wide())
    await tap('case-Easy4')
    assert.equal(await tab.locator('h2').innerText(), 'Easy 4')
    assert.match(await tab.locator('.pll-spot').innerText(), /white facing left/i)
    assert.match(await tab.locator('.reason').innerText(), /Left Trigger[\s\S]*4:08/i)
    await tab.reload()
    await tab.waitForSelector('.pll-notation button')
    assert.deepEqual(await tab.locator('.pll-notation button').allInnerTexts(), ["L'", "U'", 'L'])
    await tab.selectOption('#language', 'de')
    assert.equal(await tab.locator('h2').innerText(), 'Einfach 4')
    assert.match(await tab.locator('.pll-spot').innerText(), /Weiß zeigt nach links/i)
    await tap('pll-recall')
    await tap('train-reveal')
    assert.match(await tab.locator('.train-moves').innerText(), /L' U' L/i)
    assert.ok(await wide())
    assert.deepEqual(failures, [])
  } finally {
    await tab.close()
  }
})

// [address, chapters, steps, where the last step leads]
const courses = [
  ['speed/tutorial', 6, 38, 'speed/Ub'],
  ['speed/oll/tutorial', 4, 21, 'speed/oll/Line'],
  ['speed/f2l/tutorial', 5, 21, 'speed/f2l/Easy3'],
  ['speed/cross', 3, 10, 'speed/f2l'],
]
for (const [address, chapterCount, stepCount, exit] of courses)
test(`CFOP tutorial at ${address}: every step and every answer fits a phone, in both languages`, async () => {
  for (const lang of ['en', 'de']) {
    const tab = await browser.newPage({ viewport: { width: 390, height: 664 }, locale: 'en-US' })
    tab.setDefaultTimeout(5000)
    const failures = []
    tab.on('pageerror', (e) => failures.push(e))
    const control = (a) => tab.locator(`[data-action="${a}"]`).first()
    const tap = (a) => control(a).click()
    const fits = (step) =>
      tab
        .evaluate(() => {
          const nav = document.querySelector('.teach-nav').getBoundingClientRect()
          const copy = [...document.querySelectorAll('.teach-stage > *, .teach-copy > *, .teach-links > *')]
          return {
            page: document.documentElement.scrollHeight <= innerHeight,
            wide: document.documentElement.scrollWidth <= innerWidth,
            clear: copy.every((el) => el.getBoundingClientRect().bottom <= nav.top + 14),
          }
        })
        .then((result) => assert.deepEqual(result, { page: true, wide: true, clear: true }, `${lang} ${step}`))
    try {
      await tab.addInitScript((lang) => (localStorage.language = lang), lang)
      await tab.goto(server.resolvedUrls.local[0] + '#' + address)
      await tab.locator('.pll-course').waitFor()
      await tab.evaluate(() => document.fonts.ready)
      const chapters = new Set()
      let steps = 0
      for (;;) {
        const title = await tab.locator('.pll-course h2').innerText()
        chapters.add(await tab.locator('.teach-phases .now').first().innerText())
        await fits(title)
        if (await control('tutorial-reveal').count()) {
          assert.ok(await control('tutorial-next').isDisabled(), title)
          await tap('tutorial-reveal')
          await fits(title)
        }
        if (await control('tutorial-drill-no').count()) {
          assert.ok(await control('tutorial-next').isDisabled(), title)
          await tap('tutorial-drill-no')
          await fits(title)
          await tap('tutorial-drill-yes')
          await fits(title)
        }
        // Try every answer in turn. Only the right one opens the way on.
        const picks = await tab
          .locator('[data-action^="tutorial-pick-"]')
          .evaluateAll((all) => all.map((el) => el.dataset.action))
        for (const pick of picks) {
          if (await control('tutorial-next').isEnabled()) break
          await tap(pick)
          await fits(`${title} ${pick}`)
        }
        if (picks.length) assert.ok(await tab.locator('.teach-note.good').count(), title)
        steps++
        if (!(await control('tutorial-next').count())) break
        await tap('tutorial-next')
      }
      assert.equal(chapters.size, chapterCount)
      assert.equal(steps, stepCount)
      assert.equal(await control(exit).count(), 1)
      assert.deepEqual(failures, [])
    } finally {
      await tab.close()
    }
  }
})

test('PLL tutorial starts with the idea, lets the learner find, read and answer, and remembers the place', async () => {
  const tab = await browser.newPage({ viewport: { width: 820, height: 1180 }, locale: 'en-US' })
  tab.setDefaultTimeout(5000)
  const control = (a) => tab.locator(`[data-action="${a}"]`).first()
  const tap = (a) => control(a).click()
  const title = () => tab.locator('.pll-course h2').innerText()
  const failures = []
  tab.on('pageerror', (e) => failures.push(e))
  const picture = () =>
    tab.locator('.train-picture').evaluate((el) => ({
      angle: getComputedStyle(el).transform,
      paint: [...el.querySelectorAll('rect')].map((r) => r.getAttribute('fill')),
    }))
  const skip = async (n) => {
    for (let i = 0; i < n; i++) await tap('tutorial-next')
  }
  try {
    await tab.goto(server.resolvedUrls.local[0] + '#speed/pll')
    await tab.waitForSelector('.pll-first .pll-card')
    assert.equal(await tab.locator('.pll-start ol button').count(), 6)
    assert.match(await tab.locator('.pll-start').innerText(), /New here\? Start with the tutorial/i)
    assert.equal(await tab.locator('.pll-first .pll-card').count(), 6)
    assert.deepEqual(await tab.locator('.pll-first .pll-card b').allInnerTexts(), ['Ub', 'Ua', 'H', 'Z', 'T', 'Y'])
    await tap('speed/tutorial')
    assert.equal(await title(), 'Solving without stopping')
    // The opening solve plays by itself and can be watched again.
    await control('tutorial-replay').waitFor({ timeout: 9000 })
    await skip(3)
    // Only the last step changes. The lower layers are solved as before.
    assert.equal(await title(), 'The first two layers stay as they are')
    assert.equal(await tab.locator('.pll-stages .now').count(), 2)
    await skip(2)
    assert.equal(await title(), 'Which pieces are wrong?')
    assert.ok(await control('tutorial-next').isDisabled())
    const box = await tab.locator('#model canvas').boundingBox()
    const seen = new Set()
    sweep: for (let y = 0.2; y < 0.85; y += 0.1) {
      for (let x = 0.2; x < 0.85; x += 0.1) {
        await tab.mouse.click(box.x + box.width * x, box.y + box.height * y)
        if (await tab.locator('.teach-note.good').count()) break sweep
        const note = tab.locator('.teach-note.warn')
        if (await note.count()) seen.add(await note.innerText())
      }
    }
    assert.match(await tab.locator('.teach-note.good').innerText(), /^Yes! It shows .+ but sits above /i)
    assert.ok([...seen].some((note) => /That corner is home|That edge is home|That piece is finished/.test(note)))
    await skip(3)
    assert.equal(await title(), 'Which picture shows this cube?')
    await tap('tutorial-pick-Ua')
    assert.match(await tab.locator('.teach-note.warn').innerText(), /Orange, Red, Orange/i)
    assert.ok(await control('tutorial-next').isDisabled())
    await tap('tutorial-pick-Ub')
    assert.ok(await control('tutorial-next').isEnabled())

    // Leaving keeps the place. The list shows what is done and what comes next.
    await tap('tutorial-exit')
    assert.equal(await tab.locator('.pll-start .done').count(), 1)
    assert.match(await tab.locator('.pll-start .primary').innerText(), /Continue: The last step/i)
    await tap('speed/tutorial')
    assert.equal(await title(), 'Which picture shows this cube?')
    await tap('tutorial-exit')
    await tap('speed/tutorial/3')
    assert.equal(await title(), 'Moves are written in letters')
    await skip(1)
    assert.equal(await tab.locator('.pll-course h2 code').innerText(), 'R')
    await tab.keyboard.press('ArrowRight')
    assert.equal(await tab.locator('.pll-course h2 code').innerText(), 'R′')
    await tab.keyboard.press('ArrowLeft')
    await tap('tutorial-prev')
    await tap('tutorial-skip')
    assert.equal(await title(), 'Your first algorithm: Ub')
    await skip(2)
    // Chunks light up as they are played. Leaving stops the demonstration.
    await tab.locator('.pll-chunks code.now').first().waitFor()
    await tap('tutorial-exit')
    await tab.waitForTimeout(1200)
    assert.deepEqual(failures, [])
    await tap('speed/tutorial')
    assert.equal(await title(), 'Four pairs')
    await skip(3)
    assert.equal(await title(), 'Three times in a row')
    await tap('tutorial-drill-no')
    assert.equal(await control('solver').count(), 1)
    await tap('tutorial-drill-yes')
    assert.match(await tab.locator('.teach-note.good').innerText(), /three times over/i)

    // A chapter opened from the list is where a reload continues.
    await tap('tutorial-exit')
    await tap('speed/tutorial/6')
    await tab.reload()
    assert.equal(await title(), 'One at a time')
    await skip(4)
    assert.equal(await title(), 'You’re ready!')
    await tab.selectOption('#language', 'de')
    assert.equal(await title(), 'Du bist startklar!')
    await tap('tutorial-practice')
    for (let i = 0; i < 6; i++) {
      const before = await picture()
      await tap('train-help')
      assert.deepEqual(await picture(), before)
      assert.match(await tab.locator('.train-panel').innerText(), /Ohne Wertung/i)
      if (await tab.locator('.pll-strip').count()) {
        // The helper repeats exactly the row now at the bottom, including rotation.
        const bottom = await tab.locator('.train-picture g').evaluateAll((groups) =>
          groups
            .sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom)[0]
            .getElementsByTagName('rect')[0]
            .getAttribute('fill'),
        )
        assert.equal(
          await tab
            .locator('.pll-strip .dot')
            .first()
            .evaluate((el) => el.style.getPropertyValue('--c')),
          bottom,
        )
      }
      if (await control('train-align').count()) await tap('train-align')
      await tap('train-next')
    }
    assert.equal(await tab.locator('.train-totals').count(), 0)
    assert.equal(await tab.evaluate(() => localStorage.getItem('pllTraining.v1')), null)
    await tap('train-exit')
    await tap('tutorial-exit')
    // Chapters 1, 3 (skipped), 4 and 6 are read. The others still wait in the list.
    assert.equal(await tab.locator('.pll-start .done').count(), 4)
    await tab.evaluate(() => (localStorage.pllTutorial = '0 111111'))
    await tab.reload()
    assert.equal(await tab.locator('.pll-start').count(), 0)
    assert.match(await tab.locator('.pll-first').innerText(), /Als Nächstes: Ub/i)
    assert.equal(await tab.locator('.pll-card[data-picked=true]').count(), 2)
    await tap('pll-recognize')
    await tap('train-help')
    if (await control('train-align').count()) await tap('train-align')
    await tap('train-next')
    await tap('train-pick-Ua')
    await tap('train-next')
    assert.match(await tab.locator('.train-totals').innerText(), /[01] \/ 1/i)
    assert.deepEqual(failures, [])
  } finally {
    await tab.close()
  }
})

test('PLL setup routes solved and scanned cubes to the pictured case and resumes the timer', async () => {
  await click('home')
  await page.selectOption('#language', 'en')
  await page.setViewportSize({ width: 390, height: 844 })
  const saved = await page.evaluate(() => [localStorage.progress, localStorage.notation])
  await click('speed')
  await click('speed/pll')
  await click('case-V')
  await click('pll-setup')
  await click('pll-manual')
  await click('randomize')
  assert.match(await button('fast').innerText(), /Set up V/i)
  assert.equal(await button('solve').count(), 0)
  await click('review-back')
  await click('paint-back')
  for (const source of ['solved', 'scan']) {
    if (source === 'scan') {
      await click('pll-execute')
      await click('pll-setup')
      await click('pll-scan')
      await sendPhotos(scramble)
      await click('fast')
    } else await click('pll-solved')
    const moves = await page.locator('.pll-moves').innerText()
    const [actual, target] = await page.evaluate(
      async ({ start, moves }) => {
        const { createEngine, solved } = await import('/src/engine.ts')
        const { cases, pllTarget } = await import('/src/pll.ts')
        return [
          (await createEngine()).apply(start || solved, moves),
          pllTarget(cases.find((p) => p.id === 'V')).state,
        ]
      },
      { start: source === 'scan' ? scramble : '', moves },
    )
    assert.equal(actual, target)
    if (source === 'solved') {
      await click('play')
      for (const move of moves.split(' ')) {
        assert.equal(await page.locator('.goal code').innerText(), move)
        await page.keyboard.press('ArrowRight')
      }
    } else await click('pll-ready')
    assert.match(await page.locator('.orientation').innerText(), /Yellow on top/i)
    await click('pll-practice')
    assert.deepEqual(await page.evaluate(() => [localStorage.progress, localStorage.notation]), saved)
  }
  await button('train-start').waitFor()
  assert.equal(await page.locator('.train-setup').count(), 0)
  await page.keyboard.press('Space')
  await button('train-stop').waitFor()
  await click('train-exit')
  await click('home')
})
