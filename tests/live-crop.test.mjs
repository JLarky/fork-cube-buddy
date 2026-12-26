import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

test('transferred video and canvas crops read the same big-cube photos', async t => {
  const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
  await server.listen()
  t.after(() => server.close())
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' })
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.goto(server.resolvedUrls.local[0] + 'tests/fixtures/big/5/state.txt')
  const results = await page.evaluate(async () => {
    const { pigment, daylight } = await import('/src/palette.ts')
    const worker = new Worker('/src/scan-worker.ts', { type: 'module' })
    const read = (big, input) => new Promise((resolve, reject) => {
      worker.onmessage = e => resolve(e.data.full.map(d => daylight(d.colors).map(pigment)))
      worker.onerror = reject
      worker.postMessage({ big, live: true, ...input }, input.source ? [input.source] : [])
    })
    const results = []
    for (const n of [5, 7]) for (const face of 'URFDLB') {
      const image = await createImageBitmap(await (await fetch(`/tests/fixtures/big/${n}/${face}.jpg`)).blob())
      for (const width of [480, 720, 1440]) {
        const camera = Object.assign(document.createElement('canvas'), { width, height: width * 4 / 3 })
        camera.getContext('2d').drawImage(image, 0, width / 6, width, width)
        const canvas = Object.assign(document.createElement('canvas'), { width: 480, height: 480 })
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        ctx.drawImage(camera, 0, width / 6, width, width, 0, 0, 480, 480)
        const before = await read(n, { frame: ctx.getImageData(0, 0, 480, 480) })
        const after = await read(n, { source: new VideoFrame(camera, { timestamp: 0 }) })
        results.push({ n, face, width, before: before.length, after: after.length, same: JSON.stringify(before) === JSON.stringify(after) })
      }
      image.close()
    }
    worker.terminate()
    return results
  })
  assert.deepEqual(results.filter(r => !r.same), [])
  assert.ok(results.some(r => r.before))
})
