import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'
import { Euler, Quaternion } from 'three'
import { createServer, runnerImport } from 'vite'
import { pose, size } from './live-pictures.mjs'

const { centers } = (await runnerImport('./src/learn/centers.ts', { configFile: false })).module
const shots = process.env.SHOTS
let server, browser, url

before(async () => {
  server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
  await server.listen()
  url = server.resolvedUrls.local[0]
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome',
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--mute-audio'] })
})
after(async () => {
  await browser?.close()
  await server?.close()
})

async function camera(page, denied = false) {
  await page.addInitScript(({ size, denied }) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size })
    const pen = canvas.getContext('2d')
    setInterval(() => {
      if (window.cubeView) pen.putImageData(window.cubeView, 0, 0)
      else {
        pen.fillStyle = '#444'
        pen.fillRect(0, 0, size, size)
      }
    }, 45)
    navigator.mediaDevices.getUserMedia = async () => {
      if (denied) throw new DOMException('No camera', 'NotFoundError')
      return canvas.captureStream(20)
    }
    navigator.mediaDevices.enumerateDevices = async () => []
  }, { size, denied })
}

for (const [n, layout, viewport] of [[5, 'desktop', { width: 1440, height: 900 }], [7, 'phone', { width: 390, height: 844 }]]) {
  test(`${n}x${n} Live setup has a fallback picture, shows a good hold and accepts keys`, async () => {
    const page = await browser.newPage({ viewport, locale: 'en-US' })
    page.setDefaultTimeout(12000)
    try {
      const start = (await readFile(new URL(`./fixtures/big/${n}/state.txt`, import.meta.url), 'utf8')).trim()
      const { hold, states } = centers(start, n)
      const entry = url + `#learn/${n}x${n}/${hold}/${start}/v5/`
      const show = (pitch, yaw) => page.evaluate(({ image, size }) => {
        window.cubeView = new ImageData(Uint8ClampedArray.from(atob(image), c => c.charCodeAt(0)), size)
      }, { size, image: pose(states[0], 'UF', n,
        new Quaternion().setFromEuler(new Euler(pitch, Math.PI - yaw, 0)), 5.8).toString('base64') })
      const shot = async (name) => shots && page.screenshot({ path: `${shots}/hold-setup-${layout}-${name}.png` })
      const setup = page.locator('.getting-set-up')
      const cue = page.locator('.setup-hold p')
      const title = page.locator('main h2')

      await camera(page)
      await page.goto(entry + 'hold')
      await title.waitFor()
      assert.equal(await setup.count(), 0, 'setup stays out of the manual lesson')
      await page.locator('[data-action=learn-live]').click()
      await setup.waitFor()
      const colors = await title.innerText()
      assert.match(colors, / on top, .* in front$/)
      assert.equal(await cue.innerText(), colors)
      await shot('missing')
      await show(n === 5 ? .6 : .55, n === 5 ? .35 : .2)
      await page.waitForFunction(colors => {
        const cue = document.querySelector('.setup-hold p')?.textContent
        return cue && ![colors, 'Looks good!'].includes(cue)
      }, colors).catch(async error => {
        await shot('bad-failure')
        throw error
      })
      await shot('bad')
      await show(.5, .66)
      await page.locator('.getting-set-up .hands.right').waitFor()
      assert.equal(await cue.innerText(), 'Looks good!')
      await shot('good')
      await page.waitForFunction(() => location.hash.endsWith('/0'))

      await page.goto(entry + '1')
      await title.waitFor()
      assert.equal(await setup.count(), 0, 'an address in the middle opens the requested turn')
      await page.goto(entry + 'hold')
      await setup.waitFor()
      await page.keyboard.press('ArrowLeft')
      await page.waitForSelector('.big-review')

      await page.goto(entry + 'hold')
      await setup.waitFor()
      await page.keyboard.press('Space')
      await page.waitForFunction(() => location.hash.endsWith('/0'))
      await page.goto(entry + 'hold')
      await setup.waitFor()
      await page.keyboard.press('ArrowRight')
      await page.waitForFunction(() => location.hash.endsWith('/0'))
    } finally {
      await page.close()
    }
  })
}

test('big shuffle setup skips with Space, and a missing camera returns to the normal first turn', async () => {
  for (const denied of [false, true]) {
    const page = await browser.newPage({ locale: 'en-US' })
    page.setDefaultTimeout(12000)
    try {
      await camera(page, denied)
      await page.goto(url + '#5x5')
      await page.locator('[data-action=shuffle-solved]').click()
      const setup = page.locator('.getting-set-up')
      if (denied) await page.locator('.live-panel[data-phase=failed]').waitFor()
      else {
        await setup.waitFor()
        await page.keyboard.press('Space')
      }
      await setup.waitFor({ state: 'hidden' })
      assert.match(await page.locator('.shuffle .lesson-steps').innerText(), /turn 1 of/)
      await page.keyboard.press('ArrowRight')
      await page.waitForFunction(() => document.querySelector('.shuffle .lesson-steps')?.textContent.includes('turn 2 of'))
      assert.equal(await setup.count(), 0)
      if (!denied) {
        await page.goto(url + '#5x5')
        const shuffle = page.locator('[data-action=shuffle-solved]')
        await shuffle.click()
        await setup.waitFor()
        await page.keyboard.press('ArrowLeft')
        await shuffle.waitFor()
      }
    } finally {
      await page.close()
    }
  }
})
