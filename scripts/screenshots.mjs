// Regenerate the README screenshots: node scripts/screenshots.mjs [name...]
// The live view feeds scripts/live-frame.jpg to the camera instead of a webcam.
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const frame = 'data:image/jpeg;base64,' + readFileSync(root + 'scripts/live-frame.jpg').toString('base64')
const cornerChoice = 'LUDUUURUBLRBLRBRLUDFDDFFFRBDFUDDDUBFBLFDLBLFLRBULBRRRF'
// Matches the cube in live-frame.jpg once F is turned: the second turn of F D F'.
const liveStart = 'UULUUUDUFLRDLRDRDBBFUBFBFBURRFDDRRFRLLLLLDBFDFBBLBFDRU'
const phone = { viewport: { width: 420, height: 884 }, deviceScaleFactor: 2 }
const desktop = { viewport: { width: 1376, height: 858 }, deviceScaleFactor: 2 }

const server = await createServer({ root, server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
await server.listen()
const url = server.resolvedUrls.local[0]
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome', args: ['--mute-audio'] })

async function open(size, storage = {}, hash = '') {
  const page = await browser.newPage({ ...size, locale: 'en-US' })
  page.setDefaultTimeout(5000)
  await page.addInitScript(
    ({ storage, frame }) => {
      if (sessionStorage.seeded) return
      sessionStorage.seeded = 'true'
      localStorage.clear()
      Object.assign(localStorage, { language: 'en', explain: 'false', ...storage })
      // A still camera: draw the saved frame into a canvas stream.
      navigator.mediaDevices.getUserMedia = async () => {
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = 590
        const image = new Image()
        image.src = frame
        await image.decode()
        const pen = canvas.getContext('2d')
        setInterval(() => pen.drawImage(image, 0, 0), 50)
        const track = canvas.captureStream(20).getVideoTracks()[0]
        track.getSettings = () => ({ deviceId: 'environment', facingMode: 'environment' })
        return new MediaStream([track])
      }
      navigator.mediaDevices.enumerateDevices = async () => [
        { deviceId: 'environment', kind: 'videoinput', label: 'Camera' },
      ]
    },
    { storage, frame },
  )
  await page.goto(url + hash)
  await page.waitForTimeout(600)
  return page
}
const tap = async (page, action) => {
  await page.locator(`[data-action="${action}"]`).first().click()
  await page.waitForTimeout(500)
}
const shot = async (page, name) => {
  await page.mouse.move(0, 0)
  await page.waitForTimeout(1200)
  await page.screenshot({ path: `${root}screenshots/${name}.png` })
  await page.close()
  console.log('wrote', name)
}

const shots = {
  async home() {
    await shot(await open(phone), 'home')
  },
  async lesson() {
    const page = await open(phone, { progress: JSON.stringify({ start: cornerChoice, index: 0, practice: false }) })
    await tap(page, 'resume')
    await tap(page, 'tricks')
    await shot(page, 'lesson')
  },
  async practice() {
    await shot(await open(phone, {}, '#practice'), 'practice')
  },
  async speed() {
    await shot(await open(phone, {}, '#speed'), 'speed')
  },
  async tutorial() {
    const page = await open(phone, {}, '#speed/f2l/tutorial/3')
    for (let i = 0; i < 12 && !/join the pair/i.test(await page.locator('h2').first().innerText()); i++)
      await tap(page, 'tutorial-next')
    await shot(page, 'tutorial')
  },
  async quiz() {
    const page = await open(phone, {}, '#speed/pll')
    await tap(page, 'pick-two')
    await tap(page, 'pll-recognize')
    await shot(page, 'quiz')
  },
  async live() {
    const page = await open(desktop, {
      teaching: 'true',
      cubeStyle: 'speed',
      progress: JSON.stringify({ start: liveStart, index: 0, practice: false }),
    })
    await tap(page, 'resume')
    await tap(page, 'play')
    await tap(page, 'advance')
    await tap(page, 'live')
    await page.waitForTimeout(1500)
    await shot(page, 'live')
  },
}

try {
  const names = process.argv.slice(2)
  for (const [name, take] of Object.entries(shots)) if (!names.length || names.includes(name)) await take()
} finally {
  await browser.close()
  await server.close()
}
