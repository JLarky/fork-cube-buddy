import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { createServer, runnerImport } from 'vite'
import { faces } from './cube-view.mjs'
import { solidPicture } from './solid-picture.mjs'

// Big cubes end to end: the 5x5 and 7x7 buttons, the camera scan of all six
// sides, the review, fixing a tile, and the state as text. The pictures are
// rendered scrambles:
// a stickered 5x5 and a stickerless 7x7, each side alone at an angle and an
// arbitrary roll, as a camera would see them one after another.
let server, browser, page
const errors = []
const button = (a) => page.locator(`[data-action="${a}"]`).first()
const click = (a) => button(a).click()
const title = () => page.locator('main h2').first().innerText()
const fixture = n => readFile(new URL(`./fixtures/big/${n}/state.txt`, import.meta.url), 'utf8').then(s => s.trim())
const liveCamera = () => page.waitForFunction(() => {
  const video = document.querySelector('.live-feed video')
  return video?.readyState >= 2 && window.cameraTracks.filter(t => t.readyState === 'live').length === 1
})
async function scanFixture(n) {
  await page.waitForSelector('.big-scan .feed video')
  for (const [i, face] of [...'FRBLUD'].entries()) {
    await page.evaluate(url => window.showPicture(url), `/tests/fixtures/big/${n}/${face}.jpg`)
    if (face !== 'D') await page.waitForFunction(k => document.querySelectorAll('.thumbnail.saved').length > k, i)
  }
}

before(async () => {
  server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
  await server.listen()
  browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || 'chrome',
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--mute-audio'],
  })
  page = await browser.newPage({ viewport: { width: 900, height: 1000 }, locale: 'en-US' })
  page.setDefaultTimeout(8000)
  page.on('pageerror', (e) => errors.push(e))
  // A camera that shows whatever picture the test puts up.
  await page.addInitScript(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 480
    const pen = canvas.getContext('2d')
    let picture, at
    // The whole picture, or a small part of a sharper one.
    window.showPicture = async (url, size = 480, place = [0, 0, size]) => {
      const image = new Image()
      image.src = url
      await image.decode()
      if (canvas.width !== size) canvas.width = canvas.height = size
      at = place
      picture = image
    }
    setInterval(() => {
      pen.fillStyle = '#8a6a50'
      pen.fillRect(0, 0, canvas.width, canvas.height)
      pen.imageSmoothingQuality = 'high'
      if (picture) pen.drawImage(picture, at[0], at[1], at[2], at[2])
    }, 50)
    navigator.mediaDevices.getUserMedia = async () => {
      const stream = canvas.captureStream(20)
      const track = stream.getVideoTracks()[0]
      window.cameraTracks ??= []
      window.cameraTracks.push(track)
      track.getSettings = () => ({ deviceId: 'environment', facingMode: 'environment' })
      return stream
    }
    navigator.mediaDevices.enumerateDevices = async () => [
      { deviceId: 'environment', kind: 'videoinput', label: 'environment' },
    ]
  })
  await page.goto(server.resolvedUrls.local[0])
})

for (const [n, onPlan] of [[5, true], [7, false]]) {
  test(`a ${n}x${n} lesson resumes after scanning ${onPlan ? 'a planned cube' : 'a different cube'}`, async () => {
    const [{ centers, PLAN }, { turnBig }] = await Promise.all([
      runnerImport('./src/learn/centers.ts', { configFile: false }).then(r => r.module),
      runnerImport('./src/big-moves.ts', { configFile: false }).then(r => r.module),
    ])
    const scanned = await fixture(n)
    const before = centers(onPlan ? scanned : turnBig(scanned, 'R'), n)
    const after = centers(scanned, n)
    const link = (p, step) => `#learn/${n}x${n}/${p.hold}/${p.start}/${PLAN}/${step}`
    const first = link(before, '4')
    await page.setViewportSize(n === 5 ? { width: 390, height: 844 } : { width: 1000, height: 585 })
    await page.goto(server.resolvedUrls.local[0] + first)
    await page.waitForSelector('.white-line')
    if (await button('learn-live').getAttribute('aria-pressed') === 'false') await click('learn-live')
    for (const key of ['Escape', 'ArrowLeft']) {
      await click('learn-rescan')
      await page.waitForSelector('.big-scan video')
      await page.keyboard.press(key)
      await page.waitForFunction(hash => location.hash === hash, first)
      assert.equal(await button('learn-live').getAttribute('aria-pressed'), 'true')
    }
    await click('learn-rescan')
    await scanFixture(n)
    await page.waitForFunction(hash => location.hash === hash, link(after, onPlan ? '1' : 'hold'), { timeout: 30000 })
    assert.equal(await page.locator('.big-review').count(), 0)
    assert.equal(await button('learn-live').getAttribute('aria-pressed'), 'true')
    await liveCamera()
    assert.match(await page.locator('.white-line small[role=status]').innerText(), /I know your cube again/)
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/lesson-rescan-${n}.png` })
    if (!onPlan) {
      await page.keyboard.press('ArrowLeft')
      await page.waitForFunction(hash => location.hash === hash, first)
    }
    await page.setViewportSize({ width: 900, height: 1000 })
  })
}
after(async () => {
  await browser?.close()
  await server?.close()
  assert.deepEqual(errors, [])
})

for (const [n, onPlan] of [[5, true], [7, false]]) {
  test(`a ${n}x${n} shuffle accepts ${onPlan ? 'a planned cube from review' : 'a different cube and extends the remaining turns'}`, async () => {
    const { turnFixed } = (await runnerImport('./src/shuffle-hold.ts', { configFile: false })).module
    const { gradeBig } = (await runnerImport('./src/big-grade.ts', { configFile: false })).module
    const scanned = await fixture(n)
    const start = turnFixed(scanned, onPlan ? "R'" : 'L')
    const moves = ['R', 'F', 'U']
    const route = { moves: moves.join(' '), target: moves.reduce(turnFixed, start), hold: 'UR', shuffle: true }
    const index = onPlan ? 0 : 2
    const before = { start, index, route, practice: false, corrections: { moves: ['B'], returning: true } }
    const solve = server.resolvedUrls.local[0] + `#${n}x${n}/solve`
    await page.setViewportSize(n === 5 ? { width: 390, height: 844 } : { width: 1000, height: 585 })
    await page.goto(server.resolvedUrls.local[0])
    await page.evaluate(progress => localStorage.progress = JSON.stringify(progress), before)
    await page.goto(solve)
    await page.waitForSelector('.shuffle')
    const saved = () => page.evaluate(() => JSON.parse(localStorage.progress))
    await click('learn-rescan')
    await page.waitForSelector('.big-scan')
    await page.keyboard.press('ArrowLeft')
    await page.waitForSelector('.shuffle')
    assert.deepEqual((await saved()).corrections, before.corrections)
    // A reload during the scan can recover the saved shuffle.
    await click('learn-rescan')
    await page.reload()
    await click('resume')
    await page.waitForSelector('.shuffle')
    if (onPlan) {
      // Exercise the scanner's uncertain result without relying on a camera misread.
      await page.evaluate(async () => {
        const { BigSetup } = await import('/src/big.ts')
        const narrow = BigSetup.prototype.narrow
        BigSetup.prototype.narrow = function (draft) {
          const result = narrow.call(this, draft)
          return result.alternatives === 1 ? { ...result, uncertain: 'F' } : result
        }
      })
    }
    await click('learn-rescan')
    await scanFixture(n)
    if (onPlan) {
      await click('review-scan')
      await page.waitForSelector('.big-review')
      assert.equal(await page.locator('.big-state').innerText(), scanned)
      await page.keyboard.press('ArrowRight')
    }
    await page.waitForSelector('.shuffle small[role=status]')
    assert.match(await page.locator('.shuffle small[role=status]').innerText(), /I know your cube again/)
    assert.equal(await button('live').getAttribute('aria-pressed'), 'true')
    await liveCamera()
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/shuffle-rescan-${n}.png` })
    const after = await saved()
    assert.equal(after.corrections, undefined)
    if (onPlan) {
      assert.equal(after.index, 1)
      assert.equal(after.route.moves, route.moves)
    } else {
      assert.equal(await title(), 'Hold it like this')
      assert.equal(after.start, scanned)
      assert.equal(after.route.hold, 'UR')
      assert.equal(after.route.offset, index)
      assert.equal(after.route.moves.split(' ')[0], 'U')
      const end = after.route.moves.split(' ').filter(m => !/^[xyz]/.test(m)).reduce(turnFixed, scanned)
      assert.equal(end, after.route.target)
      assert.equal(gradeBig(end, n).grade, 'well')
      await page.keyboard.press('ArrowRight')
      await button('advance').waitFor()
      assert.match(await page.locator('.lesson-steps').innerText(), /turn 3 of /)
    }
    await page.keyboard.press('Space')
    assert.match(await page.locator('.lesson-steps').innerText(), new RegExp(`turn ${onPlan ? 3 : 4} of `))
    await page.setViewportSize({ width: 900, height: 1000 })
  })
}

for (const [n, far] of [[5], [5, true], [7, true], [7]])
  test(`a ${n}x${n} scans side by side to the exact cube${far ? ', held far away' : ''}`, async () => {
    await page.goto(server.resolvedUrls.local[0])
    await click(`size-${n}`)
    assert.match(page.url(), new RegExp(`#${n}x${n}$`))
    await click('solver')
    await click('scan')
    assert.match(page.url(), new RegExp(`#${n}x${n}/scan$`))
    await page.waitForSelector('.big-scan .feed video')
    const truth = (await readFile(new URL(`./fixtures/big/${n}/state.txt`, import.meta.url), 'utf8')).trim()
    // The order of a person turning the cube around, then up and down.
    for (const face of 'FRBLUD') {
      const before = await page.locator('.thumbnail.saved').count()
      await page.evaluate(([url, ...far]) => window.showPicture(url, ...far), [
        `/tests/fixtures/big/${n}/${face}.jpg`,
        ...(far ? [1080, [600, 250, n === 7 ? 240 : 230]] : []),
      ])
      if (face !== 'D') await page.waitForFunction((k) => document.querySelectorAll('.thumbnail.saved').length > k, before)
    }
    await page.waitForSelector('.big-review', { timeout: 15000 })
    assert.equal(await title(), `Your ${n}×${n}`)
    assert.equal(await page.locator('.big-state').innerText(), truth)
    assert.match(await page.locator('.big-review [role=status]').innerText(), /legal cube/i)
    assert.match(page.url(), new RegExp(`#${n}x${n}/review$`))
  })

test('fixing a tile in the review re-checks the cube', async () => {
  // Continues from the 7x7 above. Paint one inner center tile of the green
  // side another color: the counts and the legality check notice.
  const before = await page.locator('.big-state').innerText()
  await click('big-edit-F')
  assert.match(await title(), /green side/i)
  assert.equal(await page.locator('.big-edit .board button').count(), 49)
  assert.ok(await page.locator('.big-edit .board button.mid').isDisabled())
  const tile = 8 // row 1, column 1: an x-center
  const current = before[2 * 49 + tile]
  const other = current === 'U' ? 'D' : 'U'
  await click(`big-paint-${other}`)
  await click(`big-cell-${tile}`)
  await click('big-review')
  const after = await page.locator('.big-state').innerText()
  assert.equal(after, before.slice(0, 2 * 49 + tile) + other + before.slice(2 * 49 + tile + 1))
  assert.match(await page.locator('.big-review [role=status]').innerText(), /can’t be a real cube/i)
  assert.ok(await button('big-solve').isDisabled())
  // Put it back.
  await click('big-edit-F')
  await click(`big-paint-${current}`)
  await click(`big-cell-${tile}`)
  await click('big-review')
  assert.equal(await page.locator('.big-state').innerText(), before)
})

test('the scanned 7x7 plays a real worker solution through both stages', async () => {
  const press = (key) => page.keyboard.press(key)
  await click('big-solve')
  await page.getByRole('progressbar').waitFor()
  await press('ArrowLeft')
  await page.waitForSelector('.big-review')
  await click('big-solve')
  await button('play').waitFor({ timeout: 120_000 })
  const { route } = await page.evaluate(() => JSON.parse(localStorage.progress))
  const moves = route.moves.split(' ')
  assert.equal(route.target, [...'URFDLB'].map(f => f.repeat(49)).join(''))
  // The scan keeps Live on. Then Back first shows how to undo the turn on the cube.
  assert.equal(await button('live').getAttribute('aria-pressed'), 'true')
  const letters = () => page.locator('.turn-letters').innerText()
  const undoes = async (move) => {
    assert.equal(await letters(), (move.endsWith('2') ? move : move.endsWith("'") ? move.slice(0, -1) : move + "'").replace("'", '′'))
    assert.match(await page.locator('.fix').innerText(), /Undo this turn/)
    await press('ArrowRight')
    assert.equal(await letters(), move.replace("'", '′'))
  }
  await press('Space')
  await click('notation')
  assert.deepEqual(await page.locator('.transcript code').allInnerTexts(), moves)
  for (const [depth, word] of [[2, /second (row|layer)/], [3, /third (row|layer)/]]) {
    const i = moves.findIndex(m => m.startsWith(String(depth)) && !m.includes('w'))
    assert.ok(i >= 0)
    await click(`jump-${i}`)
    assert.match(await title(), word)
    await press('ArrowRight')
    await press('ArrowLeft')
    await undoes(moves[i])
  }
  await click(`jump-${route.split - 1}`)
  await press('Space')
  assert.match(await title(), /great work/i)
  await press('ArrowLeft')
  await undoes(moves[route.split - 1])
  await press('ArrowRight')
  await press('Space')
  assert.match(await page.locator('.goal').innerText(), /finish like a 3×3/i)
  await click(`jump-${moves.length - 1}`)
  await press('ArrowRight')
  assert.match(await title(), /you did it/i)
  await press('ArrowLeft')
  await press('Space')
  await press('ArrowRight')
  await page.waitForSelector('.welcome')
})

test('big cubes have three start cards and a separate solver page', async () => {
  const pressed = (n) => button(`size-${n}`).getAttribute('aria-pressed')
  await page.evaluate(() => localStorage.clear())
  await page.goto(server.resolvedUrls.local[0])
  await page.reload()
  await page.waitForSelector('.destination')
  assert.equal(await page.locator('.size-modes button').count(), 4)
  assert.equal(await page.locator('.destination').count(), 5)
  assert.equal(await page.locator('[data-action=resume]').count(), 0, 'nothing is saved')
  for (const n of [5, 7]) {
    await click(`size-${n}`)
    assert.match(page.url(), new RegExp(`#${n}x${n}$`))
    assert.equal(await pressed(n), 'true')
    assert.deepEqual(await page.locator('.destination').evaluateAll(cards => cards.map(c => c.dataset.action)),
      ['solver', 'shuffle-solved', 'learn'])
    assert.equal(await page.locator('.destination svg rect').count(), 3 * 3 * n * n)
    // A link and a reload open it too, without starting the camera.
    await page.reload()
    assert.equal(await pressed(n), 'true')
    await click('solver')
    assert.match(page.url(), new RegExp(`#${n}x${n}/solver$`))
    assert.ok(await page.locator('#model canvas').isVisible())
    assert.equal(await page.locator('.feed').count(), 0)
    await click('scan')
    await page.waitForSelector('.big-scan')
    await click('cancel')
    assert.match(page.url(), new RegExp(`#${n}x${n}/solver$`))
    await click('manual')
    assert.equal(await page.locator('.big-state').innerText(), [...'URFDLB'].map((f) => f.repeat(n * n)).join(''))
    await click('cancel')
    await click('home')
    assert.match(page.url(), new RegExp(`#${n}x${n}$`))
  }
  // Back brings back the cube of the page, not just its address.
  await page.goBack()
  await page.waitForFunction(() => location.hash === '#5x5')
  assert.equal(await pressed(5), 'true')
  await click('size-3')
  assert.equal(await page.locator('.destination').count(), 5)
})

test('big cube home, solver, scan and color editor follow the keyboard', async () => {
  await page.goto(server.resolvedUrls.local[0] + '#7x7')
  await page.waitForSelector('.welcome .destinations.three')
  await page.keyboard.press('Space')
  await button('scan').waitFor()
  await page.keyboard.press('ArrowRight')
  await page.waitForSelector('.big-scan')
  await page.keyboard.press('ArrowLeft')
  await button('manual').waitFor()
  await click('manual')
  for (const key of ['Space', 'ArrowRight', 'ArrowLeft']) {
    await click('big-edit-F')
    await page.keyboard.press(key)
    await page.waitForSelector('.big-review')
  }
  await page.keyboard.press('ArrowLeft')
  await button('manual').waitFor()
  await page.keyboard.press('ArrowLeft')
  await page.waitForSelector('.welcome')
})

test('five solid faces go straight to an editable review with a rescan', async () => {
  await page.goto(server.resolvedUrls.local[0] + '#7x7')
  await page.reload()
  await click('solver')
  await click('scan')
  await page.waitForSelector('.big-scan .feed video')
  // Stickerless 7x7 under even light. Only the small junctions are dark.
  for (const [i, color] of ['#0fa850', '#d3191f', '#1352db', '#f7690e', '#efefe7'].entries()) {
    await page.evaluate(async color => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 480
      const pen = canvas.getContext('2d')
      pen.fillStyle = '#504840'
      pen.fillRect(0, 0, 480, 480)
      pen.fillStyle = color
      pen.fillRect(112, 112, 256, 256)
      pen.fillStyle = '#101010'
      for (let y = 160; y <= 320; y += 32)
        for (let x = 160; x <= 320; x += 32) pen.fillRect(x - 1, y - 1, 3, 3)
      await window.showPicture(canvas.toDataURL())
    }, color)
    if (i < 4) await page.waitForFunction(i => document.querySelectorAll('.thumbnail.saved').length > i, i)
  }
  await page.waitForSelector('.big-review')
  assert.match(await page.locator('.big-review [role=status]').innerText(), /Five sides were solved/)
  assert.equal(await page.locator('.mix-card .primary').getAttribute('data-action'), 'shuffle')
  await click('big-edit-D')
  await click('big-paint-F')
  await click('big-cell-1')
  await click('big-review')
  assert.match(await page.locator('.big-review [role=status]').innerText(), /can’t be a real cube/i)
  await click('big-rescan')
  await page.waitForSelector('.big-scan')
})

test('two sides that cannot be read never keep the scan waiting', async () => {
  const day = { U: [239, 239, 231], R: [211, 25, 31], F: [15, 168, 80], D: [246, 209, 29], L: [247, 105, 14], B: [19, 82, 219] }
  // One U turn from solved.
  const state = [...faces].map((f) => [...f.repeat(25)]).map((side, i) => {
    const next = { R: 'B', F: 'R', L: 'F', B: 'L' }[faces[i]]
    return next ? next.repeat(5) + side.slice(5).join('') : side.join('')
  }).join('')
  const show = (weights, options) => {
    const { data } = solidPicture(state, weights, day, options)
    return page.evaluate(async (text) => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 480
      const pixels = Uint8ClampedArray.from(atob(text), (c) => c.charCodeAt(0))
      canvas.getContext('2d').putImageData(new ImageData(pixels, 480), 0, 0)
      await window.showPicture(canvas.toDataURL())
    }, Buffer.from(data).toString('base64'))
  }
  const cubes = page.locator('.which button')
  async function sixSides() {
    await page.goto(server.resolvedUrls.local[0] + '#5x5')
    await page.reload()
    await click('solver')
    await click('scan')
    await page.waitForSelector('.big-scan .feed video')
    for (const [i, f] of [...'FRBLUD'].entries()) {
      await show({ [f]: 1 })
      await page.waitForFunction((i) => document.querySelectorAll('.thumbnail.saved').length > i, i)
    }
    assert.equal(await title(), 'Show two sides at once')
    assert.equal(await cubes.count(), 0)
  }
  await sixSides()
  await show({ U: 1, R: 0.8 })
  await page.waitForSelector('.big-review')
  assert.equal(await page.locator('.big-state').innerText(), state)

  await sixSides()
  await page.waitForFunction(() => /I see only one side/.test(document.querySelector('.status').textContent))
  await cubes.first().waitFor({ timeout: 15000 })
  await page.keyboard.press('ArrowLeft')
  await button('scan').waitFor()

  // Space steps in and never picks by itself, not even pressed twice or held.
  await sixSides()
  await cubes.first().waitFor({ timeout: 15000 })
  const focused = () => page.evaluate(() => [...document.querySelectorAll('.which button')].indexOf(document.activeElement))
  const all = await cubes.evaluateAll((list) => list.map((b) => b.dataset.action.slice(6)))
  assert.ok(all.length > 1 && all.length < 5 && all.includes(state), all.length)
  assert.equal(await page.locator('.which h3').innerText(), 'Which one is yours?')
  assert.equal(new Set(await cubes.evaluateAll((list) => list.map((b) => b.innerHTML))).size, all.length)
  assert.equal(await focused(), -1)
  await page.keyboard.down('Space')
  await page.keyboard.down('Space')
  await page.keyboard.up('Space')
  await page.keyboard.press('Space')
  await page.waitForTimeout(100)
  assert.equal(await focused(), 0)
  await page.keyboard.press('ArrowLeft') // steps out again
  assert.equal(await focused(), -1)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  assert.equal(await focused(), 1)
  // The camera keeps looking, and that must not take the focus away.
  await show({ U: 1 })
  await page.waitForTimeout(700)
  assert.equal(await focused(), 1)
  await page.keyboard.press('Space')
  await page.waitForSelector('.big-review')
  assert.equal(await page.locator('.big-state').innerText(), all[1])
  assert.ok(await page.locator('.faces .unsure').count())
  assert.match(await page.locator('.big-review [role=status]').innerText(), /Double-check the marked sides/)
  await page.keyboard.press('ArrowLeft')
  await button('scan').waitFor()

  // While the cubes show, the camera may still find out by itself.
  await sixSides()
  await cubes.first().waitFor({ timeout: 15000 })
  await show({ U: 1, R: 0.8 })
  await page.waitForSelector('.big-review')
  assert.equal(await page.locator('.big-state').innerText(), state)
  assert.equal(await page.locator('.faces .unsure').count(), 0)
})
