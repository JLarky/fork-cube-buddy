import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { createServer, runnerImport } from 'vite'

const { whiteLine } = (await runnerImport('./src/learn/white-line.ts', { configFile: false })).module
let server, browser, page
const errors = []
const press = key => page.keyboard.press(key)
const click = action => page.locator(`[data-action="${action}"]`).first().click()
const state = () => page.locator('.big-state').innerText()
const step = async name => page.waitForFunction(s => location.hash.endsWith('/' + s), name)

before(async () => {
  server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
  await server.listen()
  browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || 'chrome',
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--mute-audio'],
  })
  page = await browser.newPage({ locale: 'en-US' })
  page.setDefaultTimeout(8000)
  page.on('pageerror', error => errors.push(error))
})
after(async () => {
  await browser?.close()
  await server?.close()
  assert.deepEqual(errors, [])
})

for (const n of [5, 7]) {
  test(`Space alone plays the ${n}x${n} lesson from the hold through review`, async () => {
    await page.setViewportSize(n === 5 ? { width: 1440, height: 900 } : { width: 390, height: 844 })
    await page.goto(server.resolvedUrls.local[0] + `#${n}x${n}/solver`)
    await click('manual')
    assert.equal(await page.locator('.big-review .primary').getAttribute('data-action'), 'shuffle')
    await click('big-learn')
    await press('Space')
    await step('done')
    assert.match(await page.locator('.white-line p').innerText(), /already/)
    await press('Space')
    await step('review')

    // Choose a cube that actually needs turns, then play the entire lesson.
    let plan
    do {
      await click('randomize')
      plan = whiteLine(await state(), n)
    } while (!plan.moves.length)
    await click('big-learn')
    const prefix = `#learn/${n}x${n}/${plan.hold}/${plan.start}/`
    assert.ok(page.url().endsWith(prefix + 'hold'))
    for (const [i, move] of plan.moves.entries()) {
      await press('Space')
      assert.ok(page.url().endsWith(prefix + i))
      assert.equal(await page.locator('.plan [aria-current]').innerText(), move.replace("'", '′'))
      assert.equal(await page.locator('.line-top .target').count(), n - 2)
      assert.ok(await page.locator('.white-line .primary').evaluate(b => b.getBoundingClientRect().bottom <= innerHeight))
    }
    await press('Space')
    await step('done')
    assert.match(await page.locator('main h2').innerText(), /first white line is done/)
    await press('Space')
    await step('review')
    assert.equal(await state(), plan.result)
  })

  test(`${n}x${n} lesson links, reload, Back and arrow keys`, async () => {
    const start = (await readFile(new URL(`./fixtures/big/${n}/state.txt`, import.meta.url), 'utf8')).trim()
    const { hold, moves, result } = whiteLine(start, n)
    const url = server.resolvedUrls.local[0] + `#learn/${n}x${n}/${hold}/${start}/`
    await page.goto(url + 'hold')
    await page.waitForSelector('.white-line')
    await press('ArrowRight')
    await step('0')
    await page.goBack()
    await step('hold')
    await page.goForward()
    await step('0')
    await page.reload()
    await page.waitForSelector('.white-line')
    assert.equal(page.url(), url + '0')
    await press('ArrowLeft')
    await step('hold')
    await press('ArrowLeft')
    await step('review')
    assert.equal(await state(), start)
    await click('big-learn')
    for (let i = 0; i <= moves.length; i++) await press('ArrowRight')
    await step('done')
    await press('ArrowRight')
    await step('review')
    assert.equal(await state(), result)
  })
}
