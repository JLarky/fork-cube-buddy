import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'
import { createServer, runnerImport } from 'vite'
import { camera, faces, see } from './cube-view.mjs'
import { across } from './live-pictures.mjs'

globalThis.localStorage = { language: 'en' }
const load = async file => (await runnerImport('./src/' + file + '.ts', { configFile: false })).module
const { turnBig } = await load('big-moves')
const { turnFixed } = await load('shuffle-hold')
const { centers } = await load('learn/centers')
const { defaultPalette } = await load('palette')
const paints = Object.fromEntries([...faces].map((face, i) => [face, defaultPalette[i]]))
const solved = n => [...faces].map(face => face.repeat(n ** 2)).join('')
const scanned5 = (await readFile(new URL('./fixtures/big/5/state.txt', import.meta.url), 'utf8')).trim()
const scanned7 = (await readFile(new URL('./fixtures/big/7/state.txt', import.meta.url), 'utf8')).trim()
let server, browser, url

before(async () => {
  server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
  await server.listen()
  url = server.resolvedUrls.local[0]
  browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || 'chromium',
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--mute-audio'],
  })
})
after(async () => {
  try { await browser?.close() }
  finally { await server?.close() }
})

async function open(t, hash, progress, cameras = 1) {
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 900, height: 820 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  t.after(async () => {
    await page.close()
    assert.deepEqual(errors, [])
  })
  await page.addInitScript(({ progress, cameras }) => {
    if (progress) {
      localStorage.size = '5'
      localStorage.progress ??= JSON.stringify(progress)
    }
    localStorage['cameraCheck:environment'] = localStorage['cameraCheck:user'] = '1'
    const canvas = Object.assign(document.createElement('canvas'), { width: 480, height: 480 })
    const pen = canvas.getContext('2d')
    let image, pixels
    window.showFace = async src => {
      if (!src) { image = undefined; return }
      const picture = new Image()
      picture.src = src
      await picture.decode()
      image = picture
    }
    window.showPixels = data => {
      pixels = new ImageData(Uint8ClampedArray.from(atob(data), c => c.charCodeAt(0)), canvas.width)
    }
    setInterval(() => {
      if (pixels) return pen.putImageData(pixels, 0, 0)
      pen.fillStyle = '#8a6a50'
      pen.fillRect(0, 0, 480, 480)
      if (image) pen.drawImage(image, 0, 0, 480, 480)
    }, 50)
    const devices = [
      { deviceId: 'user', facingMode: 'user', kind: 'videoinput', label: 'front' },
      ...cameras > 1 ? [{ deviceId: 'environment', facingMode: 'environment', kind: 'videoinput', label: 'back' }] : [],
    ]
    window.streams = []
    navigator.mediaDevices.getUserMedia = async constraints => {
      const video = constraints?.video
      const facing = typeof video === 'object' ? video.facingMode?.ideal ?? video.facingMode : undefined
      const id = typeof video === 'object' ? video.deviceId?.exact ?? video.deviceId : undefined
      const device = devices.find(item => item.deviceId === id) ?? devices.find(item => item.facingMode === facing) ?? devices[0]
      const stream = canvas.captureStream(20)
      stream.getVideoTracks()[0].getSettings = () => device
      window.streams.push(stream)
      return stream
    }
    navigator.mediaDevices.enumerateDevices = async () => devices
  }, { progress, cameras })
  await page.goto(url + hash, { waitUntil: 'domcontentloaded' })
  const button = action => page.locator(`[data-action="${action}"]`).first()
  await page.locator('main > *').first().waitFor()
  await page.evaluate(async () => {
    const { Live } = await import('/src/learn/live.ts')
    const show = Live.prototype.show
    Live.prototype.show = function (...args) {
      window.coach = this
      return show.apply(this, args)
    }
  })
  const live = async (toggle = 'learn-live') => {
    if (await button(toggle).getAttribute('aria-pressed') !== 'true') await button(toggle).click()
    await page.waitForFunction(() => window.coach?.video.readyState >= 2 &&
      window.coach.video.srcObject?.active && window.coach.reader.screen)
  }
  return { page, button, live, hash: () => page.evaluate(() => location.hash),
    press: key => page.keyboard.press(key), click: action => button(action).click() }
}

// Camera and UI stay mounted. Inject the same labelled tiles that the big
// outline reader delivers, spaced by capture time instead of wall time.
function showBox(page, state, keys = []) {
  return page.evaluate(({ box, keys }) => {
    const live = window.coach
    const screen = live.reader.screen
    const at = Math.max(performance.now(), (live.frames.at(-1)?.at ?? 0) + 100)
    for (let i = 0; i <= 25 && live.reader.screen === screen; i++) {
      live.observe({ at: at + 100 * i, full: [], box })
    }
    const results = [location.hash]
    for (const key of keys) {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
      results.push(location.hash)
    }
    return results
  }, { box: turnBig(state, 'y2'), keys })
}

async function enter3({ page, click }, start) {
  await click('manual')
  for (const face of 'FRBLUD') {
    const offset = 9 * faces.indexOf(face)
    const tiles = start.slice(offset, offset + 9)
    await page.locator('.editor .board').waitFor()
    await page.evaluate(({ face, tiles }) => {
      const click = action => document.querySelector(`[data-action="${action}"]`).click()
      click('paint-' + face)
      click('fill')
      for (const [i, color] of [...tiles].entries()) {
        if (color === face || i === 4) continue
        click('paint-' + color)
        click('square-' + i)
      }
    }, { face, tiles })
    await click('paint-next')
  }
  await page.locator('.review').waitFor()
}

test('enter a 3x3, enable Live, and play the lesson with Space and arrows', { timeout: 25000 }, async t => {
  const app = await open(t, '#learn')
  const { page, live, press, hash } = app
  const start = turnBig(solved(3), 'F2')
  await enter3(app, start)
  await press('ArrowRight')
  await page.locator('[data-lesson-step]').waitFor()
  assert.ok((await hash()).includes(start))
  await live()
  const complete = page.locator('[data-lesson-step].complete')
  for (let i = 0; !(await complete.count()); i++) {
    assert.ok(i < 40, await hash())
    const before = await page.evaluate(() => {
      window.previousStep = document.querySelector('[data-lesson-step]')
      return location.hash
    })
    await press(i % 2 ? 'ArrowRight' : 'Space')
    assert.equal(await page.evaluate(() => window.previousStep.isConnected), false, before)
  }
  const end = await hash()
  await press('ArrowLeft')
  assert.notEqual(await hash(), end)
  assert.ok((await hash()).startsWith('#learn/'))
})

test('scan a 5x5, follow a Live turn, and finish the centers lesson with keys', { timeout: 35000 }, async t => {
  const { page, click, live, press, hash } = await open(t, '#learn/5x5')
  await click('scan')
  const thumbnails = page.locator('.thumbnail.saved')
  for (const [i, face] of [...'FRBLUD'].entries()) {
    await page.evaluate(face => window.showFace(`/tests/fixtures/big/5/${face}.jpg`), face)
    if (face !== 'D') await thumbnails.nth(i).waitFor()
  }
  await page.locator('.big-review').waitFor()
  assert.equal(await page.locator('.big-state').innerText(), scanned5)
  await click('big-learn')
  await live()
  // The last scanner image no longer represents the lesson's camera view.
  await page.evaluate(() => window.showFace())
  const plan = centers(scanned5, 5)
  const prefix = `#learn/5x5/${plan.hold}/${plan.start}/v5/`
  assert.equal(await hash(), prefix + 'hold')

  await press('Space')
  assert.equal(await hash(), prefix + '0')
  await press('ArrowRight')
  assert.equal(await hash(), prefix + '1')
  await press('ArrowLeft')
  assert.equal(await hash(), prefix + '0')
  await press('ArrowRight')
  assert.equal(await hash(), prefix + '1')

  const after = plan.states[2]
  await showBox(page, after)
  assert.equal(await hash(), prefix + '2')
  await press('ArrowLeft')
  assert.equal(await hash(), prefix + '1')
  await press('ArrowRight')
  assert.equal(await hash(), prefix + '2')
  for (let i = 3; i < plan.moves.length; i++) {
    await press(i % 2 ? 'ArrowRight' : 'Space')
    assert.equal(await hash(), prefix + i)
  }
  await press('Space')
  assert.equal(await hash(), prefix + 'centers')
})

test('scan a 7x7, turn Live on, and follow one centers turn', { timeout: 45000 }, async t => {
  const { page, click, live, press, hash } = await open(t, '#learn/7x7')
  await click('scan')
  const thumbnails = page.locator('.thumbnail.saved')
  for (const [i, face] of [...'FRBLUD'].entries()) {
    await page.evaluate(face => window.showFace(`/tests/fixtures/big/7/${face}.jpg`), face)
    if (face !== 'D') await thumbnails.nth(i).waitFor()
  }
  await page.locator('.big-review').waitFor()
  assert.equal(await page.locator('.big-state').innerText(), scanned7)
  await click('big-learn')
  await live()
  await page.evaluate(() => window.showFace())
  const plan = centers(scanned7, 7)
  const prefix = `#learn/7x7/${plan.hold}/${plan.start}/v5/`
  assert.equal(await hash(), prefix + 'hold')
  await press('Space')
  assert.equal(await hash(), prefix + '0')
  let step = 0
  while (plan.steps[step]?.goal === 'find' || plan.steps[step]?.goal === 'grip') {
    await press('ArrowRight')
    step++
    assert.equal(await hash(), prefix + step)
  }
  await showBox(page, plan.states[step + 1])
  assert.equal(await hash(), prefix + (step + 1))
})

function route(start, moves, index) {
  return { start, index, practice: false, route: { moves: moves.join(' '),
    target: moves.reduce(turnFixed, start), shuffle: true, learn: '', hold: 'UF' } }
}
const saved = page => page.evaluate(() => JSON.parse(localStorage.progress ?? 'null'))

test('a generated 3x3 Learn shuffle reaches its advertised target', { timeout: 25000 }, async t => {
  const app = await open(t, '#learn')
  const start = turnBig(solved(3), 'F2')
  await enter3(app, start)
  await app.page.evaluate(() => {
    let seed = 17
    Math.random = () => (seed = seed * 48271 % 2147483647) / 2147483647
  })
  await app.click('shuffle')
  await app.page.locator('[data-lesson-step].shuffle [data-action=advance]').waitFor()
  const progress = await saved(app.page)
  assert.equal(progress.start, start)
  const moves = progress.route.moves.split(' ').filter(move => !/^[xyz]/.test(move))
  assert.equal(moves.length, 24)
  assert.equal(turnBig(start, ...moves), progress.route.target)
})

test('Live rejects a wrong 5x5 shuffle turn, then follows the right moves to the target', { timeout: 25000 }, async t => {
  const progress = route(scanned5, ['R', 'F2', 'U'], 1)
  const { page, live } = await open(t, '#5x5/solve', progress)
  await live('live')
  const first = turnFixed(scanned5, 'R')
  await showBox(page, turnBig(first, 'F'))
  assert.equal((await saved(page)).index, 1)
  const corrected = turnBig(first, 'F2')
  await showBox(page, corrected)
  assert.equal((await saved(page)).index, 2)
  const picture = across(turnBig(corrected, 'U'), 5).toString('base64')
  await page.evaluate(picture => window.showPixels(picture), picture)
  await page.locator('[data-action=learn-mixed]').waitFor()
  assert.equal(await saved(page), null)
})

test('re-scan blocks step keys and resumes a matching shuffle on the same page and video', { timeout: 25000 }, async t => {
  const progress = route(turnFixed(scanned5, "R'"), ['R', 'F', 'U'], 2)
  const { page, button, live, click, press, hash } = await open(t, '#5x5/solve', progress)
  await live('live')
  const address = await hash()
  await page.evaluate(() => {
    window.originalVideo = window.coach.video
    window.originalStream = window.coach.video.srcObject
  })
  const scan = page.locator('.live-panel[data-phase=rescan]')
  const samePage = async () => {
    assert.equal(await hash(), address)
    assert.ok(await page.evaluate(() => window.coach.video === window.originalVideo &&
      window.coach.video.srcObject === window.originalStream && window.originalStream.active))
  }
  await click('learn-rescan')
  await scan.waitFor()
  for (const key of ['Space', 'ArrowRight']) await press(key)
  assert.equal((await saved(page)).index, 2)
  await press('ArrowLeft')
  await scan.waitFor({ state: 'hidden' })
  await samePage()

  await button('learn-rescan').focus()
  await page.keyboard.down('Enter')
  try {
    await scan.waitFor()
    await page.keyboard.down('Enter')
    assert.equal(await button('learn-rescan').getAttribute('aria-pressed'), 'true')
  } finally {
    await page.keyboard.up('Enter')
  }
  const grids = [...'FRBLUD'].map((face, i) =>
    see(camera({ [face]: 1 }, i / 3), scanned5, face, paints, { outer: 1.2 }))
  await page.evaluate(grids => {
    const live = window.coach, start = performance.now()
    grids.forEach((grid, i) => {
      for (let k = 0; k < 3; k++)
        live.observe({ at: start + 150 * i + 50 * k, full: [grid] })
    })
  }, grids)
  await scan.waitFor({ state: 'hidden' })
  await samePage()
  const after = await saved(page)
  assert.equal(after.index, 1)
  assert.equal(after.route.target, progress.route.target)
})

test('switch cameras during a recorded lesson re-scan without leaving', { timeout: 25000 }, async t => {
  const plan = centers(scanned5, 5)
  const address = `#learn/5x5/${plan.hold}/${plan.start}/v5/1`
  const { page, click, live, hash } = await open(t, address, undefined, 2)
  await live()
  await click('learn-record')
  await page.locator('.record.on').waitFor()
  await click('learn-rescan')
  const scan = page.locator('.live-panel[data-phase=rescan]')
  await scan.waitFor()
  await page.evaluate(() => window.showFace('/tests/fixtures/big/5/F.jpg'))
  const sides = page.locator('.live-rescan-card .filled')
  await sides.first().waitFor()
  const before = await page.evaluate(() => window.streams.length)
  await click('learn-flip')
  await page.waitForFunction(before => window.streams.length === before + 1, before)
  await scan.waitFor()
  assert.equal(await hash(), address)
  assert.equal(await sides.count(), 1)
  assert.ok(await page.evaluate(() => window.coach.video.srcObject?.active))
  assert.equal(await page.locator('[data-action=learn-live]').getAttribute('aria-pressed'), 'true')
})
