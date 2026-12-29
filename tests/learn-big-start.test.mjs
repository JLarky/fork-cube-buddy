import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'
import { createServer, runnerImport } from 'vite'

// The way into the lessons for big cubes, from the start page and back.
const { centers } = (await runnerImport('./src/learn/centers.ts', { configFile: false })).module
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

for (const n of [5, 7])
  test(`Learn v2 for a ${n}x${n}: from its tile to the lesson, and on after a reload`, async () => {
    const page = await browser.newPage({ viewport: n === 5 ? { width: 1200, height: 860 } : { width: 390, height: 844 }, locale: 'en-US' })
    page.setDefaultTimeout(8000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e))
    const press = (key) => page.keyboard.press(key)
    const click = (action) => page.locator(`[data-action="${action}"]`).first().click()
    const at = (end) => page.waitForFunction((end) => location.hash.endsWith(end), end)
    const main = () => page.locator('main .primary:visible').innerText()
    const shot = async (name) => shots && (await page.waitForTimeout(500), await page.screenshot({ path: `${shots}/start-${n}-${name}.png` }))
    const home = `learn/${n}x${n}`

    await page.goto(url + `#${n}x${n}`)
    assert.match(await page.locator('.destinations').innerText(), /Solve my cube[^]*Find a short solution[^]*Learn v2[^]*New lessons, in progress/i)
    await shot('home')
    await click('learn')
    await at('#' + home)
    assert.match(await main(), /Scan my cube/i)
    assert.match(await page.locator('.hero').innerText(), /all six centers/)
    // Space scans. There and back leaves one stop, not three.
    await press('Space')
    await page.waitForSelector('.big-scan')
    await at(home + '/scan')
    await press('ArrowLeft')
    await at('#' + home)
    await press('ArrowLeft')
    await page.waitForSelector('.welcome')
    await click('learn')

    await click('manual')
    await at(home + '/review')
    await click('randomize')
    assert.match(await main(), /Use this cube/i)
    assert.equal(await page.locator('[data-action=big-solve]').count(), 0)
    await shot('review')
    // Fixing a side comes back to the same review.
    await click('big-edit-F')
    await press('Space')
    await at(home + '/review')
    const start = await page.locator('.big-state').innerText()
    await press('Space')
    await at('/hold')
    await press('ArrowLeft')
    await at(home + '/review')
    assert.equal(await page.locator('.big-state').innerText(), start)
    await press('ArrowLeft')
    await at('#' + home)
    assert.match(await main(), /Continue: white center/i)
    await shot('continue')
    await press('Space')
    await at('/hold')
    await press('Space')
    await press('ArrowRight')
    await at('/1')
    const lesson = page.url()
    await page.reload()
    await page.waitForSelector('.white-line')
    assert.equal(page.url(), lesson)

    // From the start page after a reload, and with the browser's own buttons.
    await page.goto(url + `#${n}x${n}`)
    await page.reload()
    await click('learn')
    await at('#' + home)
    await page.reload()
    // The name of the step comes as soon as there was time for the plan: up to ten seconds on a 7x7 here.
    await page.getByText(/Continue: white center/i).waitFor({ timeout: 40000 })
    await page.goBack()
    await page.waitForSelector('.welcome')
    await page.goForward()
    await page.waitForSelector('.hero')
    await press('Space')
    await page.waitForSelector('.white-line')
    assert.equal(page.url(), lesson)
    await page.goBack()
    await page.waitForSelector('.hero')
    await page.goForward()
    await page.waitForSelector('.white-line')

    // A re-scan keeps the step and address while the camera collects sides.
    await page.evaluate(() => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 480, height: 480 })
      navigator.mediaDevices.getUserMedia = async () => canvas.captureStream()
    })
    await click('learn-live')
    await click('learn-rescan')
    await page.waitForSelector('.live-rescan-card')
    assert.equal(page.url(), lesson)
    await press('ArrowLeft')
    await page.waitForSelector('.live-rescan-card', { state: 'hidden' })
    assert.equal(page.url(), lesson)

    // If the next camera cannot open, Re-scan leads to the color editor.
    await page.evaluate(() => {
      navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Denied', 'NotAllowedError') }
    })
    await click('learn-flip')
    await page.waitForSelector('.live-panel[data-phase=failed]')
    await click('learn-rescan')
    await page.waitForSelector('.big-review')
    await press('ArrowLeft')
    await page.waitForSelector('.white-line')
    assert.equal(page.url(), lesson)

    // At the end nothing happens by itself. Space solves the rest.
    const plan = centers(start, n)
    await page.goto(url + `#${home}/${plan.hold}/${start}/v5/centers`)
    await page.waitForSelector('[data-action=line-review]')
    assert.match(await main(), /Solve the rest/i)
    await shot('end')
    await page.waitForTimeout(600)
    await press('Space')
    await at(`#${n}x${n}/search`)
    await press('ArrowLeft')
    await at(`#${n}x${n}/review`)
    assert.equal(await page.locator('.big-state').innerText(), plan.result)
    // This is the solver's review: it leads to the lesson only on request.
    assert.equal(await page.locator('.mix-card [data-action=big-solve]').count(), 1)
    await click('big-learn')
    await at('/hold')
    await press('ArrowLeft')
    await at(`#${n}x${n}/review`)
    await page.locator('.mix-card').waitFor()
    await press('ArrowLeft')
    await at(`#${n}x${n}/solver`)

    // After a shuffle, too.
    await page.evaluate(({ start, n }) => {
      localStorage.language = 'de'
      localStorage.progress = JSON.stringify({ start, practice: false, index: 0, route: { moves: "U U'", target: start, shuffle: true } })
    }, { start, n })
    await page.goto(url + `#${n}x${n}`)
    await page.reload()
    await shot('home-de')
    await click('resume')
    await press('Space')
    await press('Space')
    await shot('shuffled')
    await click('learn-mixed')
    // The shuffle ends in the usual hold: some lessons go straight on from there.
    await at(plan.hold === 'UF' ? '/0' : '/hold')
    await page.goto(url + '#' + home)
    await page.waitForSelector('.hero')
    assert.match(await main(), /Weiter: Mitte in Wei(ß|ss)/i)
    await shot('continue-de')
    await page.goto(url + `#${home}/UF/nonsense/hold`)
    await page.waitForSelector('.hero')
    assert.match(await page.locator('.hero').innerText(), /Link .* stimmt nicht/)
    assert.deepEqual(errors, [])
    await page.close()
  })
