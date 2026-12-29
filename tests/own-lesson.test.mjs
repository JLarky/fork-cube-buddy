import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { createServer, runnerImport } from 'vite'
import { camera, faces, see } from './cube-view.mjs'

const load = async (file) => (await runnerImport('./src/' + file + '.ts', { configFile: false })).module
const { centers } = await load('learn/centers')
const { turnBig } = await load('big-moves')
const { regrip } = await load('learn/grips')
const { defaultPalette } = await load('palette')
const paints = Object.fromEntries([...faces].map((f, i) => [f, defaultPalette[i]]))

test('own turn recovery through Live, reload, Left and Space', async (t) => {
  const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
  await server.listen()
  t.after(() => server.close())
  const browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--mute-audio'],
  })
  t.after(() => browser.close())
  for (const n of [5, 7]) {
    const page = await browser.newPage({ locale: n === 5 ? 'en-US' : 'de-DE', reducedMotion: 'reduce' })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    const start = (await readFile(new URL(`./fixtures/big/${n}/state.txt`, import.meta.url), 'utf8')).trim()
    const plan = centers(start, n)
    const i = plan.moves.findIndex((m) => m === 'U2' || m === 'U' || m === "U'")
    assert.ok(i >= 0)
    const url = server.resolvedUrls.local[0] + `#learn/${n}x${n}/${plan.hold}/${start}/v5/${i}`
    await page.goto(url)
    await page.waitForSelector('.white-line')
    // Replace only the camera source. Deliver synthetic detector frames
    // through the normal observer, reader, navigation and storage code.
    const hook = () => page.evaluate(async () => {
      const { Camera } = await import('/src/camera.ts')
      Camera.prototype.start = async () => {}
      const { Live } = await import('/src/learn/live.ts')
      const show = Live.prototype.show
      Live.prototype.show = function (...args) {
        window.live = this
        return show.apply(this, args)
      }
    })
    await hook()
    await page.click('[data-action=learn-live]')
    const target = turnBig(plan.states[i], ...(n === 7 ? ['4Rw', 'U2', "4Rw'"] : ["Rw'", 'F2', 'Rw']))
    const canonical = turnBig(target, ...regrip(target, 'U', 'F'))
    const full = ['UF', 'FR', 'RB', 'BL'].map(sides => [...sides].map(f => see(camera({ [sides[0]]: 1, [sides[1]]: 1 }, 0), target, f, paints)))
    // `then` happens at once, while the new plan is being made.
    const turnOwn = then => page.evaluate(async ([full, then]) => {
      const live = window.live, first = live.reader.shown
      const later = ms => new Promise(done => setTimeout(done, ms))
      let at = performance.now()
      for (const sides of full) for (let j = 0; j < 25 && live.reader.coach && live.reader.shown === first; j++) {
        live.observe({ at: at += 100, full: sides })
        await later(20)
        if (j > 17 && live.reader.coach?.current.status === 'lost') break
      }
      if (live.reader.coach) throw Error('Live did not find the cube')
      const here = location.href
      if (then === 'home') document.querySelector('[data-action=home]').click()
      else if (then) document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true }))
      return here
    }, [full, then])
    // Going on by hand, or leaving, is stronger than a plan that comes later.
    await turnOwn('Space')
    await page.waitForTimeout(1500)
    assert.equal(page.url(), url.replace(/\d+$/, i + 1))
    await page.keyboard.press('ArrowLeft')
    await page.waitForURL(url)
    assert.ok(await page.evaluate(() => !!window.live.reader.coach), 'Live watches again')
    const sent = await turnOwn()
    assert.equal(sent, url, 'planning goes on elsewhere')
    await page.waitForURL(u => u.href.endsWith('/' + canonical + '/v5/hold'))
    assert.deepEqual(errors, [])
    assert.match(await page.locator('.live-status').innerText(), n === 5 ? /I know your cube again/ : /Ich kenne deinen Würfel wieder/)
    assert.ok(page.url().endsWith('/' + canonical + '/v5/hold'), page.url())
    await page.click('[data-action=learn-live]')
    await page.reload()
    await page.waitForSelector('.white-line')
    assert.ok(page.url().endsWith('/' + canonical + '/v5/hold'))
    for (const [key, end] of [
      ['Space', '/0'],
      ['ArrowRight', '/1'],
      ['ArrowLeft', '/0'],
      ['ArrowLeft', '/hold'],
      ['ArrowLeft', url],
    ]) {
      await page.keyboard.press(key)
      await page.waitForURL((u) => u.href.endsWith(end))
    }
    await hook()
    await page.click('[data-action=learn-live]')
    await turnOwn('home')
    await page.waitForTimeout(1500)
    assert.ok(!page.url().includes('#learn/'), page.url())
    assert.deepEqual(errors, [])
    await page.close()
  }
})
