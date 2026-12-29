import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'
import { createServer, runnerImport } from 'vite'

// Re-scan in a 5x5 or 7x7 lesson and shuffle, as the learner does it: Live and a
// recording are on, and all of it stays on this page. Real photos of all six
// sides go through the camera.
globalThis.localStorage = { language: 'en' }
const load = async (file) => (await runnerImport(`./src/${file}.ts`, { configFile: false })).module
const { centers, PLAN } = await load('learn/centers')
const { turnBig } = await load('big-moves')
const { turnFixed } = await load('shuffle-hold')
const { regrip } = await load('learn/grips')
const { gradeBig } = await load('big-grade')
const shots = process.env.SHOTS
let server, browser, url

before(async () => {
  server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
  await server.listen()
  url = server.resolvedUrls.local[0]
  browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || 'chrome',
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--mute-audio'],
  })
})
after(async () => {
  await browser?.close()
  await server?.close()
})

const fixture = async (n) => (await readFile(new URL(`./fixtures/big/${n}/state.txt`, import.meta.url), 'utf8')).trim()

// Load this address. A new hash alone may send the open page home, and then that is reloaded.
async function enter(page, address) {
  await page.evaluate((address) => history.pushState(null, '', address), address)
  await page.reload()
}

async function open(t, viewport) {
  const page = await browser.newPage({ viewport, locale: 'en-US' })
  t.after(() => page.close())
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e))
  await page.addInitScript(() => {
    localStorage['cameraCheck:environment'] = localStorage['cameraCheck:user'] = '1'
    const canvas = Object.assign(document.createElement('canvas'), { width: 480, height: 480 })
    const pen = canvas.getContext('2d')
    let picture
    window.showPicture = async (url) => {
      const image = new Image()
      if (url) {
        image.src = url
        await image.decode()
      }
      picture = url && image
    }
    setInterval(() => {
      pen.fillStyle = '#8a6a50'
      pen.fillRect(0, 0, 480, 480)
      if (picture) pen.drawImage(picture, 0, 0, 480, 480)
    }, 50)
    window.streams = []
    navigator.mediaDevices.getUserMedia = async () => {
      const stream = canvas.captureStream(20)
      stream.getVideoTracks()[0].getSettings = () => ({ deviceId: 'environment', facingMode: 'environment' })
      window.streams.push(stream)
      return stream
    }
    navigator.mediaDevices.enumerateDevices = async () => []
  })
  const button = (action) => page.locator(`[data-action="${action}"]`).first()
  const rescan = page.locator('.learn-live [data-action=learn-rescan]')
  const card = page.locator('.live-rescan-card')
  const scanning = () => page.waitForSelector('.live-panel[data-phase=rescan]')
  const stopped = async () => {
    await card.waitFor({ state: 'hidden' })
    assert.match(await rescan.innerText(), /Re-scan/)
  }
  // The same document, camera and recording as before.
  const mark = () => page.evaluate(() => {
    window.mark = 'here'
    window.video = document.querySelector('.live-feed video')
  })
  const same = async () => assert.deepEqual(await page.evaluate(() => ({
    mark: window.mark, streams: window.streams.length, track: window.streams[0].getVideoTracks()[0].readyState,
    video: document.querySelector('.live-feed video') === window.video && window.video.srcObject === window.streams[0],
    recording: !!document.querySelector('.record.on'),
  })), { mark: 'here', streams: 1, track: 'live', video: true, recording: true })
  const show = (n, face) => page.evaluate((url) => window.showPicture(url), face && `/tests/fixtures/big/${n}/${face}.jpg`)
  const scan = async (n, sides = 'FRBLUD') => {
    for (const [i, face] of [...sides].entries()) {
      await show(n, face)
      if (face !== 'D') await page.waitForFunction((k) => document.querySelectorAll('.live-rescan-card .filled').length > k, i)
    }
  }
  const record = async () => {
    await page.waitForFunction(() => document.querySelector('.live-feed video')?.readyState >= 2)
    await button('learn-record').click()
    await page.waitForSelector('.record.on')
  }
  // Stop by hand, and read the saved files.
  const save = async () => {
    const movie = page.waitForEvent('download', (f) => /\.(webm|mp4)$/.test(f.suggestedFilename()))
    const notes = page.waitForEvent('download', (f) => f.suggestedFilename().endsWith('.json'))
    await button('learn-record').click()
    assert.ok((await readFile(await (await movie).path())).length > 0)
    const log = JSON.parse(await readFile(await (await notes).path(), 'utf8'))
    await page.locator('.record.on').waitFor({ state: 'hidden' })
    return log
  }
  const hash = () => page.evaluate(() => location.hash)
  return { page, errors, button, rescan, card, scanning, stopped, mark, same, show, scan, record, save, hash }
}

// Cancel in every way, and nothing but the scan ends. `place` is the step.
async function cancels({ page, rescan, scanning, stopped, same, show }, n, place) {
  const at = await place()
  await show(n)
  for (const cancel of ['button', 'Escape', 'ArrowLeft']) {
    await rescan.click()
    await scanning()
    assert.match(await rescan.innerText(), /Cancel/)
    // Neither skips a step while scanning, wherever the focus is.
    await page.evaluate(() => document.activeElement.blur())
    for (const key of ['Space', 'ArrowRight', 'Enter']) await page.keyboard.press(key)
    assert.equal(await place(), at)
    await scanning()
    if (cancel === 'button') await rescan.click()
    else await page.keyboard.press(cancel)
    await stopped()
    assert.equal(await place(), at, cancel)
    await same()
  }
  // The key that began the scan is still down.
  await rescan.focus()
  await page.keyboard.down('Enter')
  await scanning()
  await page.keyboard.down('Enter')
  await page.keyboard.down('Enter')
  await scanning()
  await page.keyboard.up('Enter')
  await page.keyboard.press('Escape')
  await stopped()
  assert.equal(await place(), at)
}

const checkLog = (log, n, scanned) => {
  const events = log.events.filter((e) => e.rescan)
  assert.deepEqual(events.map((e) => e.rescan), [...Array(4).fill(['started', 'cancelled']).flat(), 'started', 'accepted'])
  assert.equal(events.at(-1).scanned, scanned)
  assert.equal(events.at(-1).palette.length, 6)
  assert.ok(log.seconds > events.at(-1).time, 'it ran on after the scan')
  assert.equal(log.log.n, n)
  assert.ok(log.log.frames.some((f) => f.afterScan))
}

const views = { 5: { width: 1000, height: 700 }, 7: { width: 390, height: 844 } }
for (const n of [5, 7]) test(`Switch cameras without losing a ${n}x${n} re-scan`, async t => {
  const { page, button, rescan, scanning, show, hash, errors } = await open(t, views[n])
  const start = await fixture(n), { hold } = centers(start, n)
  const address = `#learn/${n}x${n}/${hold}/${start}/${PLAN}/1`
  await page.goto(url + address)
  await button('learn-live').click()
  await rescan.click()
  await scanning()
  await show(n, 'F')
  const sides = page.locator('.live-rescan-card .filled')
  await sides.first().waitFor()
  const before = await page.evaluate(() => window.streams.length)
  await button('learn-flip').click()
  await page.waitForFunction(before => window.streams.length === before + 1, before)
  await scanning()
  assert.equal(await sides.count(), 1)
  assert.equal(await hash(), address)
  assert.equal(await page.locator('.getting-set-up').count(), 0)
  assert.deepEqual(errors, [])
})

for (const n of [5, 7]) for (const onPlan of [true, false]) {
  const what = onPlan ? 'a cube of this lesson' : 'another cube'
  test(`Re-scan in a ${n}x${n} lesson stays on the page and records on: ${what}`, async (t) => {
    const own = await open(t, views[n]), { page, errors, button, rescan, scanning, mark, same, scan, record, save, hash } = own
    const scanned = await fixture(n)
    const was = centers(onPlan ? scanned : turnBig(scanned, 'R'), n), now = centers(scanned, n)
    const link = (plan, step) => `#learn/${n}x${n}/${plan.hold}/${plan.start}/${PLAN}/${step}`
    const first = link(was, onPlan ? '0' : '4')
    await page.goto(url + first)
    await page.waitForSelector('.white-line')
    await button('learn-live').click()
    await record()
    await mark()
    const count = await page.evaluate(() => history.length)
    await cancels(own, n, hash)
    await rescan.click()
    await scanning()
    await scan(n)
    await page.locator('.live-status', { hasText: 'Cube updated. Continuing with' }).waitFor({ timeout: 40000 })
    if (shots) await page.screenshot({ path: `${shots}/rescan-lesson-${n}-${onPlan}.png` })
    assert.equal(await hash(), onPlan ? first : link(now, 'hold'))
    assert.equal(await page.evaluate(() => history.length), count, 'no new page')
    await same()
    assert.equal(await page.locator('.getting-set-up').count(), 0, 'no first hold again')
    await page.keyboard.press('Space')
    await page.waitForFunction((hash) => location.hash === hash, link(now, onPlan ? '1' : '0'))
    await page.locator('.live-status', { hasText: 'Cube updated' }).waitFor({ state: 'hidden' })
    await same()
    checkLog(await save(), n, scanned)
    assert.equal(await button('learn-live').getAttribute('aria-pressed'), 'true')
    if (!onPlan) {
      // Back past the start leads to the lesson before the scan.
      for (const step of [link(now, 'hold'), first]) {
        await page.keyboard.press('ArrowLeft')
        await page.waitForFunction((hash) => location.hash === hash, step)
      }
    }
    assert.deepEqual(errors, [])
  })

  test(`Re-scan in a ${n}x${n} shuffle stays on the page and records on: ${onPlan ? 'a cube of this shuffle' : 'another cube'}`, async (t) => {
    const own = await open(t, views[n]), { page, errors, button, rescan, scanning, mark, same, scan, record, save, hash } = own
    const scanned = await fixture(n), moves = ['R', 'F', 'U']
    const start = turnFixed(scanned, onPlan ? "R'" : 'L'), index = onPlan ? 0 : 2
    const progress = {
      start, index, practice: false, corrections: { moves: ['B'], returning: true },
      route: { moves: moves.join(' '), target: moves.reduce(turnFixed, start), hold: 'UR', shuffle: true },
    }
    await page.goto(url)
    await page.evaluate((progress) => (localStorage.progress = JSON.stringify(progress)), progress)
    await enter(page, url + `#${n}x${n}/solve`)
    await page.waitForSelector('.shuffle')
    if (await button('live').getAttribute('aria-pressed') !== 'true') await button('live').click()
    const words = () => page.locator('.lesson-steps').innerText()
    const saved = () => page.evaluate(() => JSON.parse(localStorage.progress))
    await record()
    await mark()
    const address = await hash()
    await cancels(own, n, async () => await words() + JSON.stringify((await saved()).corrections))
    await rescan.click()
    await scanning()
    await scan(n)
    await page.locator('.live-status', { hasText: `Cube updated. Continuing at turn ${onPlan ? 2 : 3}.` }).waitFor({ timeout: 40000 })
    if (shots) await page.screenshot({ path: `${shots}/rescan-shuffle-${n}-${onPlan}.png` })
    assert.equal(await hash(), address)
    await same()
    assert.equal(await page.locator('.getting-set-up').count(), 0)
    const after = await saved()
    assert.equal(after.corrections, undefined)
    if (onPlan) {
      assert.equal(after.index, 1)
      assert.equal(after.route.moves, progress.route.moves)
    } else {
      assert.equal(after.start, scanned)
      assert.equal(after.route.offset, index)
      assert.equal(after.route.moves.split(' ')[0], 'U')
      const end = after.route.moves.split(' ').filter((m) => !/^[xyz]/.test(m)).reduce(turnFixed, scanned)
      assert.equal(end, after.route.target)
      assert.equal(gradeBig(end, n).grade, 'well')
    }
    assert.match(await words(), new RegExp(`turn ${onPlan ? 2 : 3} of `))
    await page.keyboard.press('Space')
    assert.match(await words(), new RegExp(`turn ${onPlan ? 3 : 4} of `))
    await page.locator('.live-status', { hasText: 'Cube updated' }).waitFor({ state: 'hidden' })
    await same()
    checkLog(await save(), n, scanned)
    assert.deepEqual(errors, [])
  })
}

test('Re-scan that ends a 5x5 shuffle keeps the recording until it is stopped', async (t) => {
  const own = await open(t, views[5]), { page, errors, button, rescan, scanning, mark, same, scan, record, save } = own
  const target = await fixture(5), start = turnFixed(turnFixed(target, "R'"), "F'") // one turn is done
  await page.goto(url)
  await page.evaluate((progress) => (localStorage.progress = JSON.stringify(progress)),
    { start, index: 1, practice: false, route: { moves: 'F R', target, shuffle: true } })
  await enter(page, url + '#5x5/solve')
  await page.waitForSelector('.shuffle')
  if (await button('live').getAttribute('aria-pressed') !== 'true') await button('live').click()
  await record()
  await mark()
  await rescan.click()
  await scanning()
  await scan(5)
  await page.getByRole('heading', { name: 'Shuffled!' }).waitFor({ timeout: 40000 })
  await same()
  await page.waitForTimeout(600)
  const log = await save()
  assert.equal(log.events.findLast((e) => e.rescan).scanned, target)
  await page.locator('.live-feed video').waitFor({ state: 'detached' })
  assert.deepEqual(errors, [])
})

for (const kind of ['lesson', 'shuffle']) test(`Colors by hand instead of a re-scan: a 5x5 ${kind} goes on from them`, async (t) => {
  const { page, errors, button, rescan, scanning, hash } = await open(t, views[5])
  const scanned = await fixture(5), plan = centers(scanned, 5)
  const at = `#learn/5x5/${plan.hold}/${plan.start}/${PLAN}/2`
  await page.goto(url)
  if (kind === 'shuffle') await page.evaluate((progress) => (localStorage.progress = JSON.stringify(progress)),
    { start: scanned, index: 1, practice: false, route: { moves: 'R F U', target: ['R', 'F', 'U'].reduce(turnFixed, scanned), shuffle: true } })
  await enter(page, url + (kind === 'lesson' ? at : '#5x5/solve'))
  await page.waitForSelector(kind === 'lesson' ? '.white-line' : '.shuffle')
  const live = button(kind === 'lesson' ? 'learn-live' : 'live')
  if (await live.getAttribute('aria-pressed') !== 'true') await live.click()
  const title = await page.locator('main h2').innerText()
  for (const key of ['ArrowLeft', 'Space']) {
    await rescan.click()
    await scanning()
    // The keyboard reaches the link, too.
    await button('learn-enter-current').focus()
    await page.keyboard.press('Enter')
    await page.waitForSelector('.big-review')
    assert.equal(await page.locator('.big-state').innerText(),
      kind === 'lesson' ? turnBig(plan.states[2], ...regrip(plan.states[2], 'U', 'F')) : turnFixed(scanned, 'R'))
    await page.keyboard.press(key) // back without a change, or on with this cube
    await page.waitForFunction((title) => document.querySelector('main h2')?.innerText === title, title)
    if (kind === 'lesson') assert.equal(await hash(), at)
    await page.waitForSelector('.live-panel')
  }
  assert.deepEqual(errors, [])
})
