// npm run build -- --base=./ && node tests/pwa.mjs [dist]
import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { preview } from 'vite'

const outDir = process.argv[2] || 'dist'
const worker = readdirSync(join(outDir, 'assets')).find((file) => /^worker-.*\.js$/.test(file))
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
      await tap('practice')
      await tap('drill-0')
      await page.locator('#language').selectOption('en')
      await page.locator('[data-action="sound"]').click()
      await page.waitForFunction(() => window.lastClip === 'en')
      await page.locator('#language').selectOption('de')
      await page.waitForFunction(() => window.lastClip === 'de')
      await page.locator('[data-action="sound"]').click()
      for (const action of ['play', 'advance', 'hint', 'reveal', 'advance', 'practice', 'demo', 'fast'])
        await tap(action)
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
            scanner.postMessage(new ImageData(360, 360))
          }),
        worker,
      )
      assert.deepEqual(detections, [])
      console.log(`Manifest, offline narration, practice, fast solve, patterns and scanner passed at ${base}`)
    } finally {
      await context.close()
      await server.close()
    }
  }
} finally {
  await browser.close()
}
