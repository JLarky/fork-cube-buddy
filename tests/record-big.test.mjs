import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { createServer } from 'vite'

// Filming how somebody solves a big cube, with Chrome's own fake camera and
// microphone, so that the files are real ones.
let server, browser, url
const shots = process.env.SHOTS

before(async () => {
  server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
  await server.listen()
  url = server.resolvedUrls.local[0]
  browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || 'chrome',
    args: [
      '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--mute-audio',
      '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
    ],
  })
})
after(async () => {
  await browser?.close()
  await server?.close()
})

async function open(n, { viewport = { width: 1440, height: 900 }, ...options } = {}) {
  const page = await browser.newPage({ viewport, locale: 'en-US', ...options })
  page.setDefaultTimeout(8000)
  const errors = []
  const files = []
  page.on('pageerror', (e) => errors.push(e))
  page.on('download', (d) => files.push(d))
  await page.route('**/src/big-search.ts*', (r) =>
    r.fulfill({
      contentType: 'text/javascript',
      body: `export const solvable = (n) => n === 5 || n === 7
        export const searchBig = () => () => {}
        export const countBig = () => () => {}`,
    }),
  )
  await page.addInitScript(() => {
    let seed = 0x6d2b79f5
    Math.random = () => {
      seed = (seed + 0x6d2b79f5) | 0
      let value = seed
      value = Math.imul(value ^ (value >>> 15), value | 1)
      value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296
    }
    window.asked = []
    const media = navigator.mediaDevices
    const real = media.getUserMedia.bind(media)
    media.getUserMedia = async (wanted) => {
      window.asked.push(wanted.audio)
      if (window.refuse?.(wanted)) throw new DOMException('no', 'NotAllowedError')
      return (window.stream = await real(wanted))
    }
  })
  const click = (a) => page.locator(`[data-action="${a}"]`).first().click()
  const title = () => page.locator('.film-text h2').innerText()
  const titled = (text) => page.locator('.film-text h2', { hasText: text }).waitFor()
  const saved = async () => {
    await titled('Saved!')
    const names = await page.locator('.film-files span').allInnerTexts()
    while (files.length < names.length) await page.waitForEvent('download')
    assert.deepEqual(files.map((f) => f.suggestedFilename()).sort(), [...names].sort())
    const notes = files.find((f) => f.suggestedFilename().endsWith('.json'))
    return JSON.parse(await readFile(await notes.path(), 'utf8'))
  }
  await page.goto(url)
  await click(`size-${n}`)
  await click('solver')
  await click('manual')
  await click('randomize')
  const state = await page.locator('.big-state').innerText()
  return { page, files, errors, click, title, titled, saved, state }
}
const ready = (page) => page.locator('[data-action=film-start]:not(:disabled)').waitFor()

// Play a saved file: its size, and whether something can be heard.
async function play(page, file) {
  const data = (await readFile(await file.path())).toString('base64')
  return page.evaluate(async (data) => {
    const video = document.createElement('video')
    video.src = URL.createObjectURL(await (await fetch(`data:video/webm;base64,${data}`)).blob())
    await video.play()
    await new Promise((done) => setTimeout(done, 400))
    const { currentTime: time } = video
    // The length is only known at the end.
    video.currentTime = 1e6
    await new Promise((done) => (video.onseeked = done))
    return { length: video.currentTime, size: [video.videoWidth, video.videoHeight], time, sound: video.webkitAudioDecodedByteCount > 0 }
  }, data)
}

test('Space leads through all three parts, each in its own file with sound', async () => {
  const { page, files, errors, click, title, titled, saved, state } = await open(5)
  // It doesn't take the place of the main button.
  assert.equal(await page.locator('.work .primary:not(:disabled)').first().getAttribute('data-action'), 'big-solve')
  assert.deepEqual(await page.evaluate(() => window.asked), [])
  await click('big-record')
  await ready(page)
  assert.match(page.url(), /#5x5\/record$/)
  assert.deepEqual(await page.evaluate(() => window.asked), [true])
  // The mirror works as in the scanner, and Space still goes on after a click.
  await click('mirror')
  await page.keyboard.press('Space')
  await titled('Centers')
  assert.ok(await page.locator('.film-sign').isVisible())
  assert.match(await page.locator('.film-text').innerText(), /Say what you’re looking for and why\. Pause briefly after each group of turns\./)
  assert.match(await page.locator('.film-text').innerText(), /Show all six sides, then press Space/)
  // Pressed twice by mistake: still the first part.
  await page.keyboard.press('Space')
  assert.equal(await title(), 'Centers')
  await page.waitForTimeout(1300)
  if (shots) {
    await page.screenshot({ path: `${shots}/wide.png` })
  }
  await page.keyboard.press('Space')
  await titled('Edges')
  // Another language in the middle of it changes only the words.
  await page.selectOption('#language', 'de')
  assert.equal(await title(), 'Kanten')
  await page.selectOption('#language', 'en')
  await page.waitForTimeout(1300)
  assert.ok(await page.locator('.film .feed video').evaluate((v) => !v.paused))
  await page.keyboard.press('ArrowRight')
  await titled('3x3 part')
  await page.waitForTimeout(1300)
  await page.keyboard.press('Space')
  const notes = await saved()
  if (shots) await page.screenshot({ path: `${shots}/saved.png` })

  assert.equal(notes.size, 5)
  assert.equal(notes.state, state)
  assert.equal(notes.from, 'entered')
  assert.equal(notes.sound, true)
  assert.deepEqual(notes.video, { width: 1920, height: 1080 })
  assert.ok(notes.app)
  assert.deepEqual(notes.parts.map((p) => p.part), ['centers', 'edges', '3x3'])
  for (const [i, { part, file, start, end }] of notes.parts.entries()) {
    assert.match(file, new RegExp(`^solve-5x5-\\d{4}-\\d\\d-\\d\\dT\\d\\d-\\d\\d-\\d\\d-${i + 1}-${part}\\.webm$`))
    // No gap between two files.
    if (i) assert.ok(start < notes.parts[i - 1].end, `${start} ${notes.parts[i - 1].end}`)
    const seen = await play(page, files.find((f) => f.suggestedFilename() === file))
    assert.deepEqual(seen.size, [1920, 1080])
    assert.ok(seen.time > 0 && seen.sound)
    // The notes give the time of each picture.
    assert.ok(Math.abs(seen.length - (end - start)) < 0.3, `${seen.length} s, not ${start} to ${end}`)
  }
  // The camera and the microphone are off, and Space goes back to the cube.
  assert.ok(await page.evaluate(() => window.stream.getTracks().every((t) => t.readyState === 'ended')))
  const again = page.waitForEvent('download')
  await click('film-file-0')
  await again
  await page.keyboard.press('Space')
  assert.equal(await page.locator('.big-state').innerText(), state)
  assert.deepEqual(errors, [])
  await page.close()
})

test('without a microphone, and never lost: Escape, Stop, Back and a lost camera', async () => {
  const { page, files, errors, click, titled, saved, state } = await open(7, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  await page.evaluate(() => { window.refuse = () => true })
  await click('big-record')
  await titled('I can’t open the camera.')
  await page.evaluate(() => { window.refuse = (wanted) => wanted.audio })
  await page.keyboard.press('Space')
  await ready(page)
  assert.match(await page.locator('.film-silent').innerText(), /without sound/)
  await page.keyboard.press('Space')
  await titled('Centers')
  await page.waitForTimeout(1200)
  if (shots) await page.screenshot({ path: `${shots}/phone.png` })
  // Neither Escape nor ← ends it. Space goes on.
  for (const key of ['Escape', 'ArrowLeft']) {
    await page.keyboard.press(key)
    await titled('Stop recording?')
    assert.ok(await page.locator('.film-sign').isVisible())
    await page.keyboard.press('Space')
    await titled('Centers')
  }
  // Five minutes later the same part goes on in another file.
  await page.evaluate(() => {
    const real = performance.now.bind(performance)
    performance.now = () => real() + 300_000
  })
  await page.waitForTimeout(1500)
  await click('film-stop')
  const notes = await saved()
  assert.equal(notes.state, state)
  assert.equal(notes.sound, false)
  assert.deepEqual(notes.parts.map((p) => p.file.slice(-13)), ['1-centers.webm', '2-centers.webm'].map((s) => s.slice(-13)))
  assert.equal((await play(page, files[0])).sound, false)

  // The browser's own Back in the middle of a recording.
  await page.keyboard.press('Space')
  await click('big-record')
  await ready(page)
  await page.keyboard.press('Space')
  await titled('Centers')
  await page.waitForTimeout(1200)
  const count = files.length
  await page.goBack()
  await page.waitForSelector('.big-review')
  while (files.length < count + 2) await page.waitForEvent('download')
  // Its files can still be had here.
  await click('big-record')
  await ready(page)
  await page.locator('.film summary').click()
  assert.equal(await page.locator('.film-files button').count(), 2)

  files.length = 0
  await page.keyboard.press('ArrowRight')
  await titled('Centers')
  await page.waitForTimeout(1200)
  await page.evaluate(() => {
    const [track] = window.stream.getVideoTracks()
    track.stop()
    track.dispatchEvent(new Event('ended'))
  })
  assert.equal((await saved()).parts.length, 1)
  assert.match(await page.locator('.film-text').innerText(), /camera stopped/)
  assert.deepEqual(errors, [])
  await page.close()
})

test('from a finished shuffle, and back to it', async () => {
  const { page, errors, click, titled, saved } = await open(7)
  await click('shuffle')
  await page.waitForSelector('[data-action=play]')
  const route = await page.evaluate(() => {
    const saved = JSON.parse(localStorage.progress)
    saved.index = saved.route.moves.split(' ').length - 1
    localStorage.progress = JSON.stringify(saved)
    return saved.route
  })
  const started = await page.evaluate(() => JSON.parse(localStorage.progress).start)
  await page.goto(`${url}#7x7`)
  await page.reload()
  await click('resume')
  await page.keyboard.press('Space')
  await page.keyboard.press('Space')
  await page.locator('h2', { hasText: 'Shuffled!' }).waitFor()
  assert.equal(await page.locator('.step-buttons .primary').getAttribute('data-action'), 'fast')
  if (shots) await page.screenshot({ path: `${shots}/shuffled.png` })
  await click('record-shuffled')
  await ready(page)
  await page.keyboard.press('ArrowLeft')
  await page.locator('h2', { hasText: 'Shuffled!' }).waitFor()
  await click('record-shuffled')
  await ready(page)
  if (shots) await page.screenshot({ path: `${shots}/ready.png` })
  await page.keyboard.press('Space')
  await titled('Centers')
  await page.waitForTimeout(1200)
  await click('film-stop')
  const notes = await saved()
  assert.equal(notes.state, route.target)
  assert.equal(notes.from, 'shuffle')
  // The turns as they were shown, from the hold they began in, lead to this cube.
  // Wide ones across the middle take the hold along.
  assert.equal(notes.hold, 'UF')
  const replayed = await page.evaluate(async ({ start, turns, target }) => {
    const { turnBig } = await import('/src/big-moves.ts'), { steady } = await import('/src/learn/big-visibility.ts')
    return steady(turnBig(start, ...turns.split(' ')), target)
  }, { start: started, turns: notes.turns, target: route.target })
  assert.equal(replayed, route.target)
  assert.equal(notes.turns.split(' ').length, route.moves.split(' ').length)
  await page.keyboard.press('Space')
  await page.locator('h2', { hasText: 'Shuffled!' }).waitFor()
  assert.deepEqual(errors, [])
  await page.close()
})

test('Forward after leaving a recording does not reopen the camera or microphone', async () => {
  const { page, click, state } = await open(5)
  await click('big-record')
  await ready(page)
  await page.goBack()
  await page.waitForSelector('.big-review')
  await page.goForward()
  await page.waitForFunction(() => location.hash.endsWith('/review'))
  assert.equal(await page.locator('.big-state').innerText(), state)
  assert.deepEqual(await page.evaluate(() => window.asked), [true])
  await page.close()
})

test('a recorder that refuses to start releases the camera and lets the user leave', async () => {
  const { page, click, titled, errors } = await open(5)
  await click('big-record')
  await ready(page)
  await page.evaluate(() => {
    MediaRecorder.prototype.start = () => { throw new DOMException('Encoder unavailable', 'NotSupportedError') }
  })
  await page.keyboard.press('Space')
  await titled('Recording failed.')
  assert.ok(await page.evaluate(() => window.stream.getTracks().every(t => t.readyState === 'ended')))
  await page.keyboard.press('ArrowRight')
  await page.waitForSelector('.big-review')
  assert.deepEqual(errors, [])
  await page.close()
})

test('if the next recorder fails, the first file can still be saved', async () => {
  const { page, click, titled, saved, errors } = await open(7)
  await click('big-record')
  await ready(page)
  await click('film-start')
  await titled('Centers')
  await page.evaluate(() => {
    MediaRecorder.prototype.start = () => { throw new DOMException('Busy', 'NotSupportedError') }
  })
  await page.waitForTimeout(1200)
  await page.keyboard.press('ArrowRight')
  assert.deepEqual((await saved()).parts.map(p => p.part), ['centers'])
  assert.ok(await page.evaluate(() => window.stream.getTracks().every(t => t.readyState === 'ended')))
  assert.deepEqual(errors, [])
  await page.close()
})

test('the recording controls fit a short phone even with the microphone warning', async () => {
  const { page, click } = await open(7, { viewport: { width: 360, height: 640 }, locale: 'de-DE', hasTouch: true, isMobile: true })
  await page.evaluate(() => { window.refuse = wanted => wanted.audio })
  const visible = (selector = '.film .primary') => page.locator(selector).evaluate(async button => {
    await document.fonts.ready
    const { top, bottom, left, right } = button.getBoundingClientRect()
    return top >= 0 && bottom <= innerHeight && button.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2))
  })
  assert.ok(await visible('[data-action=big-record]'))
  await click('big-edit-F')
  assert.ok(await visible('.big-edit .primary'))
  await page.keyboard.press('ArrowRight')
  await click('big-record')
  await ready(page)
  assert.ok(await visible())
  await page.keyboard.press('Space')
  await page.waitForSelector('[data-action=film-next]')
  assert.ok(await visible())
  await click('film-stop')
  await page.close()
})
