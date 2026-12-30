import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer, runnerImport } from 'vite'

const { module: { traceBig } } = await runnerImport('./src/big-moves.ts', { configFile: false })
let server, browser
before(async () => {
  // Inject decisions at the camera boundary and inspect the actual speech cues.
  server = await createServer({
    server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error',
    plugins: [{
      name: 'shuffle-decisions',
      transform(code, id) {
        if (id.endsWith('/src/main.ts')) return code + '\nwindow.decide = decision => live.see(decision)'
        if (id.endsWith('/src/speech.ts')) return 'export function narrate(cues) { window.cues = cues }'
      },
    }],
  })
  await server.listen()
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome', args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] })
})
after(async () => { await browser?.close(); await server?.close() })

for (const n of [3, 5]) {
  function scenario(name, moves, run) {
    test(`${n}x${n} shuffle – ${name}`, async (t) => {
      const page = await browser.newPage({ locale: 'en-US' })
      t.after(() => page.close())
      const errors = []
      page.on('pageerror', e => errors.push(e.message))
      const start = [...'URFDLB'].map(f => f.repeat(n * n)).join('')
      const states = traceBig(start, moves.split(' '))
      const route = { moves, target: states.at(-1), shuffle: true, learn: '', hold: 'UB' }
      await page.addInitScript(({ n, progress }) => {
        localStorage.size = String(n)
        localStorage.sound = 'true'
        localStorage.progress ??= JSON.stringify(progress)
        localStorage['live:solve'] ??= progress.start
        // Keep drawing: a camera without a first frame holds back the page's load event.
        navigator.mediaDevices.getUserMedia = async () => {
          const canvas = document.createElement('canvas')
          const context = canvas.getContext('2d')
          setInterval(() => context.fillRect(0, 0, 1, 1), 100)
          return canvas.captureStream()
        }
        navigator.mediaDevices.enumerateDevices = async () => []
      }, { n, progress: { start, index: 0, practice: false, route } })
      await page.goto(server.resolvedUrls.local[0] + (n === 3 ? '#solve' : `#${n}x${n}/solve`))
      const ready = () => page.waitForSelector('.shuffle')
      await ready()
      await run({
        page,
        made: (...moves) => page.evaluate(moves => window.decide({ moves }), moves),
        scan: i => page.evaluate(state => window.decide({ state }), states[i]),
        saved: () => page.evaluate(() => JSON.parse(localStorage.progress ?? 'null')),
        reload: async () => { await page.reload(); await ready() },
        cue: async move => assert.deepEqual(await page.evaluate(() => window.cues), [move]),
      })
      assert.deepEqual(errors, [])
    })
  }

  scenario('undo an extra turn before Done', 'U F', async ({ page, made, saved, cue, reload }) => {
    await made('U', 'F', 'L')
    assert.equal((await saved()).index, 2)
    await cue("R'")
    await reload()
    await cue("R'")
    await made("L'")
    assert.equal(await saved(), null)
    await page.locator('[data-action=learn-mixed]').waitFor()
  })

  scenario('keep a slip across reload, visibility and Live changes', 'R U', async ({ page, made, saved, cue, reload }) => {
    await made('U')
    assert.deepEqual((await saved()).corrections, { moves: ['U'], returning: false })
    await reload()
    await page.evaluate(() => {
      for (const value of [true, false]) {
        Object.defineProperty(document, 'hidden', { configurable: true, value })
        document.dispatchEvent(new Event('visibilitychange'))
      }
    })
    const toggle = page.locator('.shuffle [data-action=live]')
    await toggle.click()
    await cue("U'")
    await toggle.click()
    await cue("U'")
    await toggle.click()
    await page.keyboard.press('ArrowRight')
    assert.equal((await saved()).corrections, undefined)
    await cue('L')
    await page.keyboard.press('Space')
    assert.equal((await saved()).index, 1)
  })

  scenario('speak the held correction, half turn and Back', 'R2 U', async ({ page, made, cue }) => {
    await made('F')
    await cue("B'")
    await made("F'", 'R')
    await cue('L')
    await made('R')
    await page.keyboard.press('ArrowLeft')
    await cue('L2')
  })

  scenario('finish both Back turns before going forward', 'R U F', async ({ page, made, saved, cue, reload }) => {
    await made('R', 'U')
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('ArrowLeft')
    await reload()
    await made("U'")
    assert.equal((await saved()).index, 0)
    await cue("L'")
    await made("R'")
    await cue('L')
  })

  scenario('save a backward scan', 'R U F', async ({ made, scan, saved, reload, cue }) => {
    await made('R', 'U', 'L')
    await scan(1)
    await reload()
    assert.equal((await saved()).index, 1)
    assert.equal((await saved()).corrections, undefined)
    await cue('U')
  })
}
