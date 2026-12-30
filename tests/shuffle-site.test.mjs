import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

// From the card on the review screen to a mixed cube, with only the keyboard.
let server, browser, url
const shots = process.env.SHOTS
const sizes = process.env.SIZES?.split(',').map(Number) ?? [3, 5, 7]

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

for (const n of sizes)
  test(`a ${n}x${n}: Space leads from the card to a well-mixed cube`, async () => {
    const page = await browser.newPage({ viewport: { width: 1000, height: 900 }, locale: 'en-US' })
    page.setDefaultTimeout(8000)
    const errors = []
    // Counting takes seconds. A well-mixed cube is what it would find.
    await page.route('**/src/big-search.ts*', (r) =>
      r.fulfill({
        contentType: 'text/javascript',
        body: `export const solvable = (n) => n === 5 || n === 7
          export const searchBig = () => () => {}
          export const countBig = (state, n, found) => { const timer = setTimeout(() => found(50), 100); return () => clearTimeout(timer) }`,
      }),
    )
    page.on('pageerror', (e) => errors.push(e))
    const button = (a) => page.locator(`[data-action="${a}"]`).first()
    const click = (a) => button(a).click()
    const text = (selector) => page.locator(selector).first().innerText()
    const shot = async (name) => {
      if (!shots) return
      await page.waitForTimeout(400)
      await page.screenshot({ path: `${shots}/${n}x${n}-${name}.png` })
    }
    await page.goto(url)
    await click(`size-${n}`)
    await click('solver')
    await click('manual')
    if (n === 3) {
      // Every side in its own color: a solved cube.
      for (let i = 0; i < 6; i++) {
        await click('fill')
        await click('paint-next')
      }
    }
    await page.waitForSelector('.mix-card[data-grade=solved]')
    assert.match(await text('.mix-card'), /How mixed is it\?\s+Solved/)
    assert.equal(await page.locator('.mix-card .primary').getAttribute('data-action'), 'shuffle')
    assert.equal(await button('fast').count() + await button('big-solve').count(), 1)
    await shot('card')

    // A big cube begins with the first turn, the 3x3 of the solver with the hold.
    const opened = async () => {
      await page.waitForSelector(n === 3 ? '[data-action=play]' : '.shuffle [data-action=advance]')
      return Number((n === 3 ? await text('.goal') : await text('.lesson-steps')).match(/(\d+)( turns)?$/)[1])
    }
    await page.keyboard.press('Space')
    const count = await opened()
    if (n !== 3) {
      assert.equal(count, n === 5 ? 30 : 50)
      assert.match(await text('.shuffle h2 + p'), /Keep white on top and green in front/)
    }
    // Back to the card and in again.
    await page.keyboard.press('ArrowLeft')
    await page.waitForSelector('.mix-card .primary')
    await page.keyboard.press('Space')
    const total = await opened()
    if (n !== 3) assert.equal(total, count)
    else await page.keyboard.press('Space')
    const position = async () => (await text(n === 3 ? '.progress + small' : '.lesson-steps')).replace(/^.*· t/, 'T')
    assert.equal(await position(), `Turn 1 of ${total}`)
    await page.keyboard.press('Space')
    await page.keyboard.press('ArrowRight')
    assert.equal(await position(), `Turn 3 of ${total}`)
    await page.keyboard.press('ArrowLeft')
    assert.equal(await position(), `Turn 2 of ${total}`)

    // A reload goes on at the same turn.
    const saved = await page.evaluate(() => JSON.parse(localStorage.progress))
    assert.equal(saved.index, 1)
    if (n === 3) {
      const [end, back] = await page.evaluate(async ({ start, route }) => {
        const { createEngine, solved } = await import('/src/engine.ts')
        const { search } = await import('/src/search.ts')
        const back = await new Promise((done) => search(route.target, solved, done))
        return [(await createEngine()).apply(start, route.moves), back.moves.split(' ').length]
      }, saved)
      assert.equal(end, saved.route.target)
      assert.ok(back >= 16, `solved in ${back}`)
      assert.ok(total >= 16 && total <= 22, `${total} turns`)
    }
    await page.goto(url + (n === 3 ? '' : `#${n}x${n}`))
    await page.reload()
    assert.match(await button('resume').innerText(), /Keep shuffling/i)
    await click('resume')
    if (n === 3) {
      assert.match(await text('.goal'), new RegExp(`Shuffle · ${total - 1} turns`))
      await page.keyboard.press('Space')
    } else assert.match(await text('.shuffle h2 + p'), /Look at the centers/)
    assert.equal(await position(), `Turn 2 of ${total}`)

    let shown = ''
    for (let i = 2; i <= total; i++) {
      assert.equal(await position(), `Turn ${i} of ${total}`)
      const words = await text('h2')
      assert.doesNotMatch(await text('main'), /solv/i)
      if (!shown && (n === 7 ? /three/.test(words) : i === 4)) {
        shown = words
        await shot('step')
      }
      await page.keyboard.press('Space')
    }
    assert.equal(await text('.lesson-copy h2'), n === 3 ? 'Well mixed!' : 'Shuffled!')
    await shot('end')
    assert.equal(await page.evaluate(() => localStorage.progress), undefined)
    // Back to the last turn, and on again.
    await page.keyboard.press('ArrowLeft')
    assert.equal(await position(), `Turn ${total} of ${total}`)
    await page.keyboard.press('Space')

    await click('shuffle')
    await opened()
    await page.keyboard.press('ArrowLeft')
    await page.waitForSelector('.mix-card[data-grade=well]')
    assert.notEqual(await page.locator('.mix-card .primary').getAttribute('data-action'), 'shuffle')
    await shot('well')
    await click('shuffle')
    await opened()
    await page.keyboard.press('Space')
    const interrupted = n !== 3 && await page.evaluate(() => JSON.parse(localStorage.progress))
    await click(n === 3 ? 'check' : 'learn-rescan') // no camera here
    if (n !== 3) {
      // The scan starts in place. Without a camera it leads to the color
      // editor, with the cube as we know it.
      const place = await position()
      await page.locator('.live-rescan-card', { hasText: 'No camera' }).waitFor()
      await page.keyboard.press('ArrowRight')
      assert.equal(await position(), place)
      await click('learn-enter-current')
      await page.waitForSelector('.big-review')
      assert.equal(await page.locator('.mix-card').count(), 0)
      await page.keyboard.press('Space')
      await page.waitForSelector('.shuffle')
      const accepted = await page.evaluate(() => JSON.parse(localStorage.progress))
      assert.equal(accepted.index, interrupted.index)
      assert.equal(accepted.route.moves, interrupted.route.moves)
      assert.equal(await position(), place)
    } else {
      await page.waitForSelector('.scan')
      await click('switch-manual')
      await page.goBack().catch(() => {})
    }
    await page.evaluate(() => {
      const saved = JSON.parse(localStorage.progress)
      saved.index = saved.route.moves.split(' ').length - 1
      localStorage.progress = JSON.stringify(saved)
    })
    await page.goto(url + (n === 3 ? '' : `#${n}x${n}`))
    await page.reload()
    await click('resume')
    if (n === 3) await page.keyboard.press('Space')
    await page.keyboard.press('Space')
    if (n === 3) {
      await click('learn-mixed')
      assert.match(page.url(), /#learn\/cube\//)
      await page.waitForSelector('.learn')
    } else {
      await page.keyboard.press('Space')
      await page.waitForSelector('.big-solve')
    }
    assert.deepEqual(errors, [])
    await page.close()
  })

for (const n of [5, 7])
  test(`a ${n}x${n} can shuffle straight from home without losing a saved solve on Back`, async () => {
    const page = await browser.newPage({ viewport: n === 5 ? { width: 1200, height: 860 } : { width: 390, height: 844 }, locale: 'en-US' })
    page.setDefaultTimeout(8000)
    const saved = JSON.stringify({ start: 'F'.repeat(n * n * 6), index: 4, practice: false })
    await page.goto(url + `#${n}x${n}`)
    const palette = await page.evaluate(async ({ saved, n }) => {
      const { defaultPalette, rememberPalette } = await import('/src/palette.ts')
      const custom = defaultPalette.map(c => c.map(v => v - 1))
      rememberPalette(5, custom)
      localStorage.progress = saved
      localStorage['live:solve'] = 'old'
      return n === 5 ? custom : defaultPalette
    }, { saved, n })
    await page.reload()
    const card = page.locator('[data-action=shuffle-solved]')
    assert.match(await card.innerText(), /02\s+Shuffle my solved cube/i)
    if (shots) await page.screenshot({ path: `${shots}/home-${n}.png` })
    await card.click()
    await page.waitForSelector('.shuffle [data-action=advance]')
    await page.waitForSelector('.live-panel', { state: 'attached' })
    // Nothing of it is saved yet, so a reload doesn't open the other solve.
    assert.match(page.url(), /\/shuffle$/)
    await page.reload()
    await card.click()
    await page.waitForSelector('.shuffle [data-action=advance]')
    await page.keyboard.press('ArrowLeft')
    await card.waitFor()
    assert.deepEqual(await page.evaluate(() => [localStorage.progress, localStorage['live:solve']]), [saved, 'old'])
    assert.match(await page.locator('[data-action=resume]').innerText(), /Keep solving/i)
    await card.click()
    // No camera here, so the first hold is not checked.
    await page.locator('.live-panel[data-phase=failed]').waitFor({ state: 'attached' })
    assert.equal(await page.locator('.getting-set-up').count(), 0)
    await page.keyboard.press('Space')
    const progress = await page.evaluate(() => JSON.parse(localStorage.progress))
    assert.deepEqual(progress.palette, palette)
    assert.equal(progress.start, [...'URFDLB'].map(f => f.repeat(n * n)).join(''))
    assert.ok(progress.route.shuffle)
    assert.match(await page.locator('.lesson-steps').innerText(), new RegExp(`turn 2 of ${n === 5 ? 30 : 50}$`))
    await page.reload()
    assert.match(await page.locator('.lesson-steps').innerText(), /turn 2 of/, 'and a reload stays')
    await page.close()
  })
