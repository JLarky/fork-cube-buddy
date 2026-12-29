import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'
import { Euler, Quaternion } from 'three'
import { createServer, runnerImport } from 'vite'
import { pose, size } from './live-pictures.mjs'

// The first screen of a big lesson or shuffle with Live on: the colors first,
// then how the camera sees them.
const load = async (file) => (await runnerImport(`./src/${file}.ts`, { configFile: false })).module
const { centers } = await load('learn/centers')
const { turnBig } = await load('big-moves')
const shots = process.env.SHOTS
let server, browser, url

before(async () => {
  server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
  await server.listen()
  url = server.resolvedUrls.local[0]
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome',
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--mute-audio'] })
})
after(async () => {
  await browser?.close()
  await server?.close()
})

const views = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } }
// Nearer than 5.8, or the outline's lens estimate drifts on a still, solved 5x5.
const good = [.5, .66], poor = [.5, .2] // from across: a corner, or nearly one side alone
async function open(t, { viewport = views.desktop, denied = false } = {}) {
  const page = await browser.newPage({ viewport, locale: 'en-US' })
  t.after(() => page.close())
  page.setDefaultTimeout(20000)
  await page.addInitScript(({ size, denied }) => {
    localStorage['cameraCheck:user'] = '1'
    const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size })
    const pen = canvas.getContext('2d')
    setInterval(() => {
      if (window.cubeView) return pen.putImageData(window.cubeView, 0, 0)
      pen.fillStyle = '#444'
      pen.fillRect(0, 0, size, size)
    }, 45)
    // Everything the start screen has said, and since when.
    window.said = []
    new MutationObserver(() => {
      const text = document.querySelector('.setup-hold p')?.textContent
      if (text !== window.said.at(-1)?.text) window.said.push({ text, at: performance.now() })
    }).observe(document, { childList: true, subtree: true, characterData: true })
    navigator.mediaDevices.getUserMedia = async () => {
      if (denied) throw new DOMException('No camera', 'NotFoundError')
      return canvas.captureStream(20)
    }
    navigator.mediaDevices.enumerateDevices = async () => []
  }, { size, denied })
  const show = (n, state, [pitch, yaw]) => page.evaluate(({ image, size }) => {
    window.cubeView = new ImageData(Uint8ClampedArray.from(atob(image), c => c.charCodeAt(0)), size)
  }, { size, image: pose(state, 'UF', n, new Quaternion().setFromEuler(new Euler(pitch, Math.PI - yaw, 0)), 5.5).toString('base64') })
  return {
    page, show, setup: page.locator('.getting-set-up .setup-hold'), cue: page.locator('.setup-hold p'),
    title: page.locator('main h2').first(), press: key => page.keyboard.press(key),
    step: name => page.waitForFunction(name => location.hash.endsWith('/' + name), name),
    turn: i => page.waitForFunction(i => document.querySelector('.shuffle .lesson-steps')?.textContent.includes(`turn ${i} of`), i),
    said: () => page.evaluate(() => window.said),
    shot: name => shots && page.screenshot({ path: `${shots}/setup-${name}.png` }),
  }
}
const lesson = async n => {
  const start = (await readFile(new URL(`./fixtures/big/${n}/state.txt`, import.meta.url), 'utf8')).trim()
  const { hold, states } = centers(start, n)
  return { state: states[0], entry: url + `#learn/${n}x${n}/${hold}/${start}/v5/` }
}
const names = { U: 'White', D: 'Yellow', R: 'Red', L: 'Orange', F: 'Green', B: 'Blue' }
const wanted = (state, n) => {
  const middle = n * n >> 1
  return `${names[state[middle]]} on top, ${names[state[2 * n * n + middle]].toLowerCase()} in front`
}

for (const [n, layout] of [[5, 'desktop'], [7, 'phone']]) {
  test(`a ${n}x${n} lesson asks for the colors first and the camera second`, async (t) => {
    const { page, show, setup, cue, title, step, said, shot } = await open(t, { viewport: views[layout] })
    const { state, entry } = await lesson(n), colors = wanted(state, n)
    await page.goto(entry + 'hold')
    await title.waitFor()
    assert.equal(await setup.count(), 0, 'only with Live')
    await page.locator('[data-action=learn-live]').click()
    await setup.waitFor()
    assert.equal(await title.innerText(), colors)
    assert.equal(await cue.innerText(), colors)
    await shot(`${n}-empty`)

    // A perfect corner with the wrong colors, held for longer than a poor angle needs.
    for (const turn of ["y'", 'x2']) {
      await show(n, turnBig(state, turn), good)
      await page.waitForTimeout(5500)
      assert.equal(await cue.innerText(), colors, turn)
      assert.ok(page.url().endsWith('/hold'), turn)
      assert.equal(await page.locator('.hands.right').count(), 0, turn)
    }
    await shot(`${n}-wrong`)
    assert.ok((await said()).every(s => s.text !== 'Looks good!'))

    // The right colors from a poor angle: a tip, and then it goes on anyway.
    await show(n, state, poor)
    await page.waitForFunction(() => document.querySelector('.setup-hold p')?.textContent === 'Turn a corner toward the camera.')
    await shot(`${n}-poor`)
    await step('0')
    const all = await said(), from = all[all.findLastIndex(s => s.text === colors) + 1].at // since then the colors were right
    const took = all.findLast(s => !s.text).at - from
    assert.ok(took > 3000 && took < 12000, `${took} ms`)
    assert.equal(await setup.count(), 0)
  })

  test(`a ${n}x${n} lesson goes on from a good hold after a second`, async (t) => {
    const { page, show, setup, press, step, said, shot } = await open(t, { viewport: views[layout] })
    const { state, entry } = await lesson(n)
    await page.goto(entry + 'hold')
    await page.locator('[data-action=learn-live]').click()
    await setup.waitFor()
    await show(n, state, good)
    await page.waitForSelector('.hands.right')
    await shot(`${n}-good`)
    await step('0')
    const all = await said(), at = all.findLast(s => s.text === 'Looks good!').at
    const took = all.findLast(s => !s.text).at - at
    assert.ok(took > 700 && took < 3500, `${took} ms`)
    // Only at the start of the lesson, and not on the way back.
    await press('ArrowLeft')
    await step('hold')
    assert.equal(await setup.count(), 0)
    await page.goto(entry + '1')
    await page.waitForSelector('.live-panel')
    assert.equal(await setup.count(), 0)
  })

  test(`a ${n}x${n} shuffle starts with the same screen`, async (t) => {
    const { page, show, setup, cue, title, press, turn, said } = await open(t, { viewport: views[layout] })
    await page.goto(url + `#${n}x${n}`)
    const card = page.locator('[data-action=shuffle-solved]')
    const solved = [...'URFDLB'].map(f => f.repeat(n * n)).join('')
    await card.click()
    await setup.waitFor()
    assert.equal(await title.innerText(), 'White on top, green in front')
    // Neither from a corner nor from high up, where whole sides tell more than the outline.
    for (const view of [good, [.75, 0]]) for (const turn of ["y'", 'y2', 'x2']) {
      await show(n, turnBig(solved, turn), view)
      await page.waitForTimeout(5500)
      assert.equal(await cue.innerText(), 'White on top, green in front', `${turn} ${view}`)
    }
    assert.ok((await said()).every(s => s.text !== 'Looks good!'))
    await show(n, solved, good)
    await setup.waitFor({ state: 'detached' })
    await turn(1)
    assert.ok((await said()).some(s => s.text === 'Looks good!'))
    await press('Space')
    await turn(2)
    assert.equal(await setup.count(), 0)
  })
}

test('Space and the right arrow pass the start screen, the left arrow leaves it', async (t) => {
  const { page, setup, press, step, turn } = await open(t)
  const { entry } = await lesson(5)
  await page.goto(entry + 'hold')
  await page.locator('[data-action=learn-live]').click()
  for (const key of ['Space', 'ArrowRight']) {
    await setup.waitFor()
    await press(key)
    await step('0')
    assert.equal(await setup.count(), 0)
    await page.goto(url)
    await page.goto(entry + 'hold')
  }
  await setup.waitFor()
  await press('ArrowLeft')
  await page.waitForSelector('.big-review')

  await page.goto(url + '#5x5')
  const card = page.locator('[data-action=shuffle-solved]')
  for (const key of ['Space', 'ArrowRight']) {
    await card.click()
    await setup.waitFor()
    await press(key)
    await setup.waitFor({ state: 'detached' })
    await turn(1)
    await press(key)
    await turn(2)
    await press('ArrowLeft')
    await turn(1)
    assert.equal(await setup.count(), 0)
    await page.goto(url + '#5x5')
    await page.reload()
  }
  await card.click()
  await setup.waitFor()
  await press('ArrowLeft')
  await card.waitFor()
})

test('without a camera there is no start screen, and Space goes on', async (t) => {
  const { page, setup, press, step, turn } = await open(t, { denied: true })
  const { entry } = await lesson(5)
  const failed = () => page.locator('.live-panel[data-phase=failed]').waitFor()
  await page.goto(entry + 'hold')
  await page.locator('[data-action=learn-live]').click()
  await failed()
  assert.equal(await setup.count(), 0)
  assert.match(await page.locator('.live-status').innerText(), /No camera/)
  await press('Space')
  await step('0')
  await page.goto(url + '#5x5')
  await page.locator('[data-action=shuffle-solved]').click()
  await failed()
  assert.equal(await setup.count(), 0)
  await turn(1)
  await press('Space')
  await turn(2)
})
