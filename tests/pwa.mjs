// npm run build -- --base=./ && node tests/pwa.mjs [dist]
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { build, preview } from 'vite'

const outDir = process.argv[2] || 'dist'
const worker = readdirSync(join(outDir, 'assets')).find((file) => /^scan-worker-.*\.js$/.test(file))
assert.ok(worker)
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
  args: ['--mute-audio'],
})
try {
  for (const base of ['/', '/cube-buddy/']) {
    const server = await preview({ base, build: { outDir }, preview: { host: '127.0.0.1', port: 0 } })
    const context = await browser.newContext()
    context.setDefaultTimeout(10000)
    try {
      const url = server.resolvedUrls.local[0]
      const install = await context.newPage()
      await install.goto(url)
      await install.waitForFunction(() => !!navigator.serviceWorker.controller)
      assert.equal(await install.evaluate(async () => (await navigator.serviceWorker.ready).scope), url)
      // A relative manifest id would resolve against the origin root, not
      // the Pages directory. Let it default to the resolved start URL.
      const client = await context.newCDPSession(install)
      const { manifest, errors } = await client.send('Page.getAppManifest')
      assert.deepEqual(errors, [])
      assert.equal(manifest.id, url)
      assert.equal(manifest.startUrl, url)
      assert.equal(manifest.scope, url)
      assert.equal(manifest.display, 'kStandalone')
      await install.close()

      await context.setOffline(true)
      const page = await context.newPage()
      await page.addInitScript(() => {
        const start = AudioBufferSourceNode.prototype.start
        AudioBufferSourceNode.prototype.start = function (at) {
          window.lastClip = document.documentElement.lang
          start.call(this, at)
        }
      })
      assert.ok((await page.goto(url)).fromServiceWorker())
      const tap = (action) => page.locator(`[data-action="${action}"]`).first().click()
      await tap('speed')
      await tap('speed/tutorial')
      await tap('tutorial-next')
      await tap('tutorial-exit')
      await tap('case-Ua')
      await tap('pll-setup')
      await tap('pll-solved')
      await tap('pll-ready')
      await tap('pll-practice')
      await tap('pll-recall')
      await tap('train-reveal')
      await tap('train-yes')
      await tap('home')
      await tap('lessons')
      await tap('practice')
      assert.equal(page.url(), url + '#practice')
      assert.ok((await page.reload()).fromServiceWorker())
      await tap('drill-0')
      await page.locator('#language').selectOption('en')
      await page.locator('[data-action="sound"]').click()
      await page.waitForFunction(() => window.lastClip === 'en')
      await page.locator('#language').selectOption('de')
      await page.waitForFunction(() => window.lastClip === 'de')
      await page.locator('[data-action="sound"]').click()
      for (const action of ['play', 'advance', 'hint', 'reveal', 'advance', 'practice', 'demo', 'fast'])
        await tap(action)
      await page.locator('[data-action="play"]').waitFor()
      assert.match(await page.locator('.goal').innerText(), /Kürzeste Lösung · 5 Züge/)
      await page.locator('[data-action="play"]').click()
      await page.locator('[data-action="advance"]').waitFor()
      await page.locator('[data-action="home"]').first().click()
      await page.locator('[data-action="patterns"]').click()
      await page.locator('[data-action="pattern-checkerboard"]').click()
      await page.locator('[data-action="play"]').waitFor()
      // Even if scanning was never used online, the worker must boot its own WASM engine.
      const detections = await page.evaluate(
        (file) =>
          new Promise((resolve, reject) => {
            const scanner = new Worker(`./assets/${file}`, { type: 'module' })
            scanner.onmessage = ({ data }) => resolve(data)
            scanner.onerror = ({ message }) => reject(Error(message))
            setTimeout(() => reject(Error('Offline scan timed out')), 5000)
            scanner.postMessage({ frame: new ImageData(360, 360), live: false })
          }),
        worker,
      )
      assert.deepEqual(detections.full, [])
      console.log(`Manifest, offline narration, practice, fast solve, PLL setup, patterns and scanner passed at ${base}`)
    } finally {
      await context.close()
      await server.close()
    }
  }
  await testUpgrade()
} finally {
  await browser.close()
}

// Deploy a second production build under the same URL with two windows
// open. No manual service worker update, reload or tab close in either one.
async function testUpgrade() {
  const dir = mkdtempSync(join(tmpdir(), 'cube-buddy-update-'))
  const context = await browser.newContext({ locale: 'en-US' })
  context.setDefaultTimeout(15000)
  let server
  try {
    await build({
      base: './',
      logLevel: 'error',
      build: { outDir: dir, assetsDir: 'assets/previous' },
    })
    server = await preview({
      base: '/cube-buddy/',
      build: { outDir: dir },
      preview: { host: '127.0.0.1', port: 0 },
    })
    const url = server.resolvedUrls.local[0]
    const home = await context.newPage()
    await home.goto(url)
    await home.waitForFunction(() => !!navigator.serviceWorker.controller)
    const lesson = await context.newPage()
    await lesson.goto(url)
    for (const action of ['lessons', 'practice', 'drill-2', 'play', 'advance']) {
      await lesson.locator(`[data-action=${action}]`).click()
    }
    const turn = lesson.locator('.progress + small')
    assert.match(await turn.innerText(), /2 of 3/)
    assert.equal(await home.evaluate(() => performance.getEntriesByType('navigation')[0].type), 'navigate')
    const updated = (page) =>
      page.waitForFunction(
        () => document.querySelector('h1') && !document.querySelector('script[src*="previous/"]'),
      )
    assert.equal(await home.locator('script[src*="previous/"]').count(), 1)
    rmSync(join(dir, 'assets'), { recursive: true })
    cpSync(outDir, dir, { recursive: true })
    await home.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await updated(home)
    assert.match(await turn.innerText(), /2 of 3/)

    // The existing page still needs its own lazy voice files, even offline.
    await context.setOffline(true)
    const voice = lesson.waitForResponse(/\/previous\/en-.*\.bin$/)
    await lesson.locator('[data-action=sound]').click()
    assert.ok((await voice).fromServiceWorker())
    assert.ok((await voice).ok())
    await lesson.locator('[data-action=home]').first().click()
    await updated(lesson)
    console.log('Live upgrade, deferred lesson reload and offline assets passed')
  } finally {
    await context.close()
    await server?.close()
    rmSync(dir, { recursive: true, force: true })
  }
}
