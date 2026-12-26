// npm run build -- --base=./ && node tests/own-pwa.mjs [dist]
// The learner's own turns in the built app: under a sub-path, offline and with
// the real camera loop. Only what the scanner sees is made up.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { preview, runnerImport } from 'vite'
import { camera, faces, see } from './cube-view.mjs'

const load = async file => (await runnerImport('./src/' + file + '.ts', { configFile: false })).module
const { centers } = await load('learn/centers')
const { turnBig } = await load('big-moves')
const { regrip } = await load('learn/grips')
const { centerOf } = await load('learn/big-visibility')
const { defaultPalette } = await load('palette')
const paints = Object.fromEntries([...faces].map((f, i) => [f, defaultPalette[i]]))
const names = { White: 'U', Red: 'R', Green: 'F', Yellow: 'D', Orange: 'L', Blue: 'B' }

const outDir = process.argv[2] || 'dist'
const server = await preview({ base: '/try/', build: { outDir }, preview: { host: '127.0.0.1', port: 0 } })
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL,
  args: ['--mute-audio', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
})
try {
  for (const n of [5, 7]) {
    const context = await browser.newContext({ locale: 'en-US', reducedMotion: 'reduce' })
    context.setDefaultTimeout(30000)
    const url = server.resolvedUrls.local[0]
    const install = await context.newPage()
    await install.goto(url)
    await install.waitForFunction(() => !!navigator.serviceWorker.controller)
    await install.close()
    await context.setOffline(true)

    const start = (await readFile(new URL(`./fixtures/big/${n}/state.txt`, import.meta.url), 'utf8')).trim()
    const plan = centers(start, n), i = plan.moves.findIndex(m => /^U['2]?$/.test(m))
    const state = plan.states[i], cube = turnBig(state, ...(n === 7 ? ['4Rw', 'U2', "4Rw'"] : ["Rw'", 'F2', 'Rw']))
    const target = turnBig(cube, ...regrip(cube, 'U', 'F'))
    const page = await context.newPage(), errors = []
    page.on('pageerror', e => errors.push(e.message))
    await page.addInitScript(() => {
      const Real = window.Worker
      window.sides = []
      window.made = []
      window.Worker = function (link, options) {
        window.made.push(String(link))
        if (!/scan-worker/.test(link)) return new Real(link, options)
        return { postMessage() { setTimeout(() => this.onmessage?.({ data: { full: window.sides } }), 5) }, terminate() {} }
      }
      window.longest = 0
      let last = performance.now()
      const tick = () => { const now = performance.now(); window.longest = Math.max(window.longest, now - last); last = now; setTimeout(tick) }
      tick()
    })
    assert.ok((await page.goto(url + `#learn/${n}x${n}/${plan.hold}/${start}/v3/${i}`)).fromServiceWorker())
    await page.click('[data-action=learn-live]')
    const show = sides => page.evaluate(s => { window.sides = s }, [...sides].map(f => see(camera(Object.fromEntries([...sides].map(f => [f, 1])), 0), cube, f, paints)))
    const began = Date.now()
    await page.waitForTimeout(1500)
    await page.evaluate(() => { window.longest = 0 })
    const asked = []
    let held = 'UF'
    await show(held)
    const text = () => page.locator('.live-status').innerText()
    for (let k = 0; k < 200; k++) {
      if (page.url().endsWith(`/${target}/v3/hold`)) break
      const [, color] = /side with the (\w+) center/.exec(await text()) ?? []
      const f = color && [...faces].find(f => centerOf(cube, f) === names[color[0].toUpperCase() + color.slice(1)])
      if (f && !held.includes(f)) {
        asked.push(color)
        await show(held = f)
      }
      await page.waitForTimeout(100)
    }
    assert.ok(page.url().endsWith(`/${target}/v3/hold`), page.url() + ' ' + await text())
    assert.match(await text(), /I know your cube again/)
    assert.ok((await page.evaluate(() => window.made)).some(u => /\/try\/assets\/replan-worker-/.test(u)))
    assert.deepEqual(errors, [])
    const took = Date.now() - began - 1500, longest = () => page.evaluate(() => { const l = Math.round(window.longest); window.longest = 0; return l })
    const busy = await longest()
    // For comparison: an ordinary step of the lesson, which draws the cube anew.
    await page.waitForTimeout(500)
    await longest()
    for (const key of ['ArrowRight', 'ArrowRight', 'ArrowLeft']) {
      await page.keyboard.press(key)
      await page.waitForTimeout(700)
    }
    console.log(`${n}x${n} under /try/, offline: asked for`, asked.join(', ') || 'nothing more', `- new plan after ${took} ms. Longest pause of the page: ${busy} ms, in ordinary steps ${await longest()} ms`)
    await context.close()
  }
} finally {
  await browser.close()
  await server.close()
}
