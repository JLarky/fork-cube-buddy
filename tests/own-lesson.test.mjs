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
    const url = server.resolvedUrls.local[0] + `#learn/${n}x${n}/${plan.hold}/${start}/${i}`
    await page.goto(url)
    await page.waitForSelector('.white-line')
    // Replace only the camera source. Deliver synthetic detector frames
    // through the normal observer, reader, navigation and storage code.
    await page.evaluate(async () => {
      const { Camera } = await import('/src/camera.ts')
      Camera.prototype.start = async () => {}
      const { BigLive } = await import('/src/learn/big-live.ts')
      const show = BigLive.prototype.show
      BigLive.prototype.show = function (...args) {
        window.live = this
        return show.apply(this, args)
      }
    })
    await page.click('[data-action=learn-live]')
    const target = turnBig(plan.states[i], ...(n === 7 ? ['4Rw', 'U2', "4Rw'"] : ["Rw'", 'F2', 'Rw']))
    const canonical = turnBig(target, ...regrip(target, 'U', 'F'))
    const full = [...'UFRLBD'].map((f) => [see(camera({ [f]: 1 }, 0), target, f, paints)])
    full.push([...'UF'].map(f=>see(camera({U:1,F:1},0),target,f,paints)))
    const immediate = await page.evaluate((full) => {
      const live = window.live,
        first = live.shown
      for (const at of [0, 1000, 4100]) live.observe({ at, full: [] })
      let at = 4200
      for (const side of full)
        for (let j = 0; j < (side.length===2?100:6) && live.shown === first; j++) live.observe({ at: (at += 100), full: side })
      return location.href
    }, full)
    console.log(n,errors,await page.evaluate(()=>[document.querySelector('.live-status')?.textContent,window.live?.coach?.recovery?.rest.sides.size,window.live?.coach?.current]))
    assert.equal(immediate,url,'planning must yield before changing the lesson')
    await page.waitForURL(u=>u.href.endsWith('/'+canonical+'/hold'))
    assert.deepEqual(errors, [])
    assert.match(await page.locator('.live-status').innerText(), n === 5 ? /Your cube matches/ : /Dein Würfel passt/)
    assert.ok(page.url().endsWith('/' + canonical + '/hold'), page.url())
    await page.click('[data-action=learn-live]')
    await page.reload()
    await page.waitForSelector('.white-line')
    assert.ok(page.url().endsWith('/' + canonical + '/hold'))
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
    assert.deepEqual(errors, [])
    await page.close()
  }
})
