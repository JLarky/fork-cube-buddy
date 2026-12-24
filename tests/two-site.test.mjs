import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { readdir } from 'node:fs/promises'
import { chromium } from 'playwright'
import { createServer } from 'vite'

// The 2x2 mode end to end: size switch, manual colors, shortest solutions,
// patterns, scanning from photos and Live, all with the cube held any way.
let server, browser, page, renderer
const errors = []
const button = (a) => page.locator(`[data-action="${a}"]`).first()
const click = (a) => button(a).click()
const title = () => page.locator('main h2').first().innerText()
const progress = () => page.evaluate(() => JSON.parse(localStorage.progress ?? 'null'))
const engine = (method, ...args) =>
  page.evaluate(
    async ([method, args]) => {
      const { createEngine } = await import('/src/engine.ts')
      window.engine ??= await createEngine()
      return window.engine[method](...args)
    },
    [method, args],
  )

before(async () => {
  server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
  await server.listen()
  browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || 'chrome',
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--mute-audio'],
  })
  page = await browser.newPage({ viewport: { width: 900, height: 1000 }, locale: 'en-US' })
  page.setDefaultTimeout(6000)
  page.on('pageerror', (e) => errors.push(e))
  // A camera that shows whatever picture the test puts up.
  await page.addInitScript(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 480
    const pen = canvas.getContext('2d')
    let picture
    window.showPicture = async (url) => {
      const image = new Image()
      image.src = url
      await image.decode()
      picture = image
    }
    setInterval(() => {
      pen.fillStyle = '#8a6a50'
      pen.fillRect(0, 0, 480, 480)
      if (picture) pen.drawImage(picture, 0, 0, 480, 480)
    }, 50)
    navigator.mediaDevices.getUserMedia = async () => {
      const stream = canvas.captureStream(20)
      const track = stream.getVideoTracks()[0]
      track.getSettings = () => ({ deviceId: 'environment', facingMode: 'environment' })
      return stream
    }
    navigator.mediaDevices.enumerateDevices = async () => [
      { deviceId: 'environment', kind: 'videoinput', label: 'environment' },
    ]
  })
  await page.goto(server.resolvedUrls.local[0])
  // Pictures of the 3D model stand in for photos of a real cube.
  renderer = await browser.newPage({ viewport: { width: 600, height: 600 } })
  await renderer.goto(server.resolvedUrls.local[0] + '#2x2')
  await renderer.evaluate(async () => {
    const { Cube } = await import('/src/cube.ts')
    const holder = document.createElement('div')
    holder.id = 'shot'
    holder.style.cssText =
      'position:fixed;left:0;top:0;width:480px;height:480px;z-index:99;background:#8a6a50;padding:60px;box-sizing:border-box'
    document.body.append(holder)
    const model = new Cube(holder)
    window.present = (state) => model.show(state)
  })
})
after(async () => {
  await browser?.close()
  await server?.close()
  assert.deepEqual(errors, [])
})

async function picture(state) {
  await renderer.evaluate((s) => window.present(s), state)
  await renderer.waitForTimeout(700)
  return renderer.locator('#shot').screenshot()
}

test('the size switch persists, changes the home page and the address', async () => {
  await click('size-2')
  assert.match(page.url(), /#2x2$/)
  assert.match(await page.locator('.welcome .fine').innerText(), /3\.7 million/i)
  assert.equal(await page.locator('.destination').count(), 2)
  await page.reload()
  assert.equal(await button('size-2').getAttribute('aria-pressed'), 'true')
  // 3x3-only pages switch back.
  await page.goto(server.resolvedUrls.local[0] + '#library')
  await page.reload()
  assert.equal(await page.evaluate(() => localStorage.size), '3')
  await page.goto(server.resolvedUrls.local[0] + '#2x2/solver')
  await page.reload()
  await button('scan').waitFor()
  assert.match(page.url(), /#2x2\/solver$/)
})

test('a random cube is solved in the fewest turns, held any way', async () => {
  await page.goto(server.resolvedUrls.local[0] + '#2x2/solver')
  await click('manual')
  await click('randomize')
  assert.equal(await page.locator('.faces .grid i').count(), 24)
  await click('fast')
  const first = await progress()
  assert.equal(first.start.length, 24)
  const solved = await engine('apply', first.start, first.route.moves)
  assert.ok((await engine('rotations', '' + 'UUUURRRRFFFFDDDDLLLLBBBB')).includes(solved))
  // A different grip gives a new plan for the same cube.
  await click('regrip-y')
  const turned = await progress()
  assert.notEqual(turned.start, first.start)
  assert.ok((await engine('rotations', first.start)).includes(turned.start))
  assert.equal(turned.route.moves.split(' ').length, first.route.moves.split(' ').length)
  await click('play')
  for (const _ of turned.route.moves.split(' ')) await click('advance')
  assert.match(await title(), /did it/i)
  assert.equal(await progress(), null)
})

test('patterns: make one from solved and undo it from the pattern', async () => {
  await page.goto(server.resolvedUrls.local[0] + '#2x2/patterns')
  await click('pattern-checkerboard')
  const made = await progress()
  assert.ok((await engine('rotations', '' + 'UUUURRRRFFFFDDDDLLLLBBBB')).includes(made.start))
  const goal = await engine('apply', 'UUUURRRRFFFFDDDDLLLLBBBB', 'U2 R2 U2 F2')
  assert.ok((await engine('rotations', goal)).includes(made.route.target))
  await page.goto(server.resolvedUrls.local[0] + '#2x2/patterns/undo')
  await click('pattern-checkerboard')
  const undo = await progress()
  assert.ok((await engine('rotations', goal)).includes(undo.start))
  assert.ok((await engine('rotations', 'UUUURRRRFFFFDDDDLLLLBBBB')).includes(undo.route.target))
})

// Turning the whole cube from corner to corner, like a person would.
const walk = ['', 'y', 'y', 'y', 'x', 'y', 'y', 'y']

test('scan from photos: any corner first, held like the last photo', async () => {
  const cube = await engine('apply', 'UUUURRRRFFFFDDDDLLLLBBBB', "R U2 F' R U' F2 R")
  let state = await engine('apply', cube, 'x2 y')
  const files = [],
    states = []
  for (const [i, turn] of walk.entries()) {
    if (turn) state = await engine('apply', state, turn)
    states.push(state)
    files.push({ name: `${i}.png`, mimeType: 'image/png', buffer: await picture(state) })
  }
  await page.goto(server.resolvedUrls.local[0] + '#2x2/solver')
  await click('scan')
  await page.locator('.scan.two').waitFor()
  let last = -1
  for (const [i, file] of files.entries()) {
    await page.locator('#photo').setInputFiles(file)
    await page.waitForTimeout(400)
    last = i
    if (await button('fast').count()) break
  }
  assert.match(await title(), /your cube/i)
  await click('fast')
  // Held exactly as in the last picture: no regrip needed.
  assert.ok(last >= 3)
  assert.equal((await progress()).start, states[last])
})

test('scan with the camera while the cube turns from corner to corner', async () => {
  const cube = await engine('apply', 'UUUURRRRFFFFDDDDLLLLBBBB', "F R' U2 R F' U")
  let state = cube
  const pictures = []
  for (const turn of walk) {
    if (turn) state = await engine('apply', state, turn)
    pictures.push(['data:image/png;base64,' + (await picture(state)).toString('base64'), state])
  }
  await page.goto(server.resolvedUrls.local[0] + '#2x2/patterns')
  await click('patterns-scan')
  let held
  for (const [url, state] of pictures) {
    await page.evaluate((url) => window.showPicture(url), url)
    held = state
    await page.waitForTimeout(900)
    if (await button('patterns').count()) break
  }
  assert.match(await title(), /your cube/i)
  await click('patterns')
  await click('pattern-checkerboard')
  assert.equal((await progress()).start, held)
})

test('Live follows each turn with the cube held another way', async () => {
  const start = await engine('apply', 'UUUURRRRFFFFDDDDLLLLBBBB', "R U2 F' R U'")
  const moves = await engine('two', start, 'UUUURRRRFFFFDDDDLLLLBBBB')
  const pictures = []
  let state = start
  for (const move of ['', ...moves.split(' ')]) {
    if (move) state = await engine('apply', state, move)
    // Hold it tipped and turned: the turns still count.
    const shot = await picture(await engine('apply', state, 'x y'))
    pictures.push('data:image/png;base64,' + shot.toString('base64'))
  }
  await page.evaluate(
    ([start, moves, end]) => {
      localStorage.progress = JSON.stringify({ start, practice: false, index: 0, route: { moves, target: end, optimal: true } })
    },
    [start, moves, state],
  )
  await page.goto(server.resolvedUrls.local[0] + '#2x2')
  await page.reload()
  await page.evaluate((url) => window.showPicture(url), pictures[0])
  await click('resume')
  await click('play')
  await click('live')
  await page.locator('.live-panel .live-arrow').waitFor()
  for (const [i, url] of pictures.slice(1).entries()) {
    await page.evaluate((url) => window.showPicture(url), url)
    if (i < pictures.length - 2)
      await page.waitForFunction((i) => JSON.parse(localStorage.progress).index === i, i + 1)
  }
  await page.waitForFunction(() => /did it/i.test(document.querySelector('main h2')?.textContent ?? ''))
})

test('Live starts a shuffle once the cube is held like the picture, and a solution only by hand', async () => {
  const start = await engine('apply', 'UUUURRRRFFFFDDDDLLLLBBBB', "R U2 F' R U'")
  const moves = "F U' R2 U"
  const target = await engine('apply', start, moves)
  const show = async (state) => page.evaluate((url) => window.showPicture(url), 'data:image/png;base64,' + (await picture(state)).toString('base64'))
  for (const shuffle of [true, undefined]) {
    await page.evaluate((progress) => (localStorage.progress = JSON.stringify(progress)), { start, practice: false, index: 0, route: { moves, target, shuffle } })
    await page.goto(server.resolvedUrls.local[0] + '#2x2')
    await page.reload()
    await show(await engine('apply', start, 'x y'))
    await click('resume')
    await button('play').waitFor()
    assert.equal(await button('live').count(), shuffle ? 1 : 0)
    if (!shuffle) continue
    await click('live')
    await page.waitForTimeout(1500)
    await button('play').waitFor()
    await show(start)
    await button('advance').waitFor()
    await page.locator('.live-panel .live-arrow').waitFor()
    await show(await engine('apply', start, 'F'))
    await page.waitForFunction(() => JSON.parse(localStorage.progress).index === 1)
  }
})

test('the corner detector finds the photographed cubes and nothing in clutter', async () => {
  const dir = new URL('./fixtures/two/', import.meta.url)
  const names = (await readdir(dir)).filter((n) => n.endsWith('.jpg'))
  const found = await page.evaluate(async (names) => {
    const { createEngine } = await import('/src/engine.ts')
    const engine = await createEngine()
    const out = {}
    for (const name of names) {
      const bitmap = await createImageBitmap(await (await fetch(`/tests/fixtures/two/${name}`)).blob())
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 480
      canvas.getContext('2d').drawImage(bitmap, 0, 0, 480, 480)
      const corners = engine.detectCorner(canvas.getContext('2d').getImageData(0, 0, 480, 480))
      out[name] = corners.map((c) => c.faces.filter((f) => f.colors.some((x) => x.some(Boolean))).length)
    }
    return out
  }, names)
  for (const [name, corners] of Object.entries(found)) {
    if (name.startsWith('clutter')) assert.deepEqual(corners, [], name)
    else assert.ok(corners.length && corners[0] >= 2, `${name}: ${corners}`)
  }
})

// Real recordings of a person turning a stickerless 2x2 between their
// hands: faces seen edge-on, fingers, motion blur and clipped highlights
// from a laptop camera (turning), pale pastel colors close up from a phone
// (turning2), a palm as orange as the stickers and a white side in shadow
// (turning3).
// Frames per second of each recording.
const recordings = { turning: 5, turning2: 10, turning3: 5 }
for (const [folder, fps] of Object.entries(recordings))
test(`a recording of a turning cube scans to the right cube from any start (${folder})`, async () => {
  const dir = new URL(`./fixtures/two/${folder}/`, import.meta.url)
  const names = (await readdir(dir)).filter((n) => n.endsWith('.jpg')).sort()
  const truth = 'BDBLBBRFRUUUFFRLLUFLRDDD'
  const results = await page.evaluate(
    async ({ names, truth, folder, fps }) => {
      const { createEngine } = await import('/src/engine.ts')
      const { Collector } = await import('/src/two.ts')
      const engine = await createEngine()
      const frames = []
      for (const name of names) {
        const bitmap = await createImageBitmap(await (await fetch(`/tests/fixtures/two/${folder}/${name}`)).blob())
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = 480
        canvas.getContext('2d').drawImage(bitmap, 0, 0)
        frames.push(engine.detectCorner(canvas.getContext('2d').getImageData(0, 0, 480, 480)))
      }
      const out = []
      // Start anywhere in the recording, as the camera would.
      for (let start = 0; start < frames.length; start += 6) {
        const collector = new Collector()
        let seen = '',
          done
        for (let i = 0; i < frames.length && !done; i++) {
          if (!collector.add(frames[(start + i) % frames.length], (i * 1000) / fps)) continue
          const result = collector.result(engine)
          if (result.valid && seen === result.key) done = { seconds: i / fps, right: engine.rotations(truth).includes(result.state) }
          seen = result.key
        }
        out.push(done ?? { seconds: Infinity, right: false })
      }
      return out
    },
    { names, truth, folder, fps },
  )
  for (const { seconds, right } of results) {
    assert.ok(right)
    assert.ok(seconds < 8, `${seconds}s`)
  }
})
