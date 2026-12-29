import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { createServer, runnerImport } from 'vite'
import { camera, faces, see } from './cube-view.mjs'
import { across } from './live-pictures.mjs'
import { setupRotation } from './rotation.mjs'

// A short shuffle followed by the camera alone. Real pixels go through the
// camera's worker: the top above the front, as the learner holds the cube.
globalThis.localStorage = { language: 'en' }
const load = async (file) => (await runnerImport(`./src/${file}.ts`, { configFile: false })).module
const { traceBig, turnBig } = await load('big-moves')
const { turnFixed } = await load('shuffle-hold')
const { defaultPalette } = await load('palette')
const paints = Object.fromEntries([...faces].map((f, i) => [f, defaultPalette[i]]))
const shots = process.env.SHOTS
const sizes = process.env.SIZES?.split(',').map(Number) ?? [3, 5, 7]
const shuffles = { 3: "U R' B2 D", 5: "U Bw' D2 Lw B Rw2", 7: "U 3Bw' D2 3Lw B Rw2" }
let server, browser, url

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

test('Live restores the planned hold after a 7x7 turn made in another grip', { skip: !sizes.includes(7) }, async () => {
  const n = 7, move = '4Uw2'
  const start = (await readFile(new URL('./fixtures/big/7/state.txt', import.meta.url), 'utf8')).trim()
  const state = turnFixed(start, 'R2'), target = turnFixed(state, move)
  const progress = { start, practice: false, index: 1, route: { moves: `R2 ${move}`, target, shuffle: true } }
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'en-US' })
  page.setDefaultTimeout(9000)
  await page.addInitScript((progress) => {
    localStorage.size = '7'
    localStorage.progress = JSON.stringify(progress)
    localStorage['cameraCheck:user'] = '1'
    // Keep drawing: a camera without a first frame holds back the page's load event.
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement('canvas')
      const context = canvas.getContext('2d')
      setInterval(() => context.fillRect(0, 0, 1, 1), 100)
      return canvas.captureStream()
    }
    navigator.mediaDevices.enumerateDevices = async () => []
  }, progress)
  try {
    await page.goto(url + '#7x7')
    await page.evaluate(async () => {
      const { Live } = await import('/src/learn/live.ts')
      const show = Live.prototype.show
      Live.prototype.show = function (...args) {
        window.shuffleLive = this
        return show.apply(this, args)
      }
    })
    await page.locator('[data-action=resume]').click()
    const toggle = page.locator('.shuffle [data-action=live]')
    if (await toggle.getAttribute('aria-pressed') !== 'true') await toggle.click()
    await page.waitForFunction(() => window.shuffleLive?.reader.coach?.screen.move)
    const outline = (held, visible = faces) => {
      const box = turnBig(held, 'y2')
      return [...faces].map((f, i) => visible.includes(f) ? box.slice(i * 49, (i + 1) * 49) : '.'.repeat(49)).join('')
    }
    const feed = box => page.evaluate((box) => {
      const live = window.shuffleLive, coach = live.reader.coach
      const start = Math.max(performance.now(), (live.frames.at(-1)?.at ?? 0) + 100)
      for (let i = 0; i <= 25 && live.reader.coach === coach; i++)
        live.observe({ at: start + 100 * i, full: [], box })
    }, box)
    const heading = page.locator('.shuffle h2'), letters = heading.locator('.turn-letters')
    const hold = page.getByRole('heading', { name: 'Hold it like this' })
    const held = turnBig(state, 'x')
    await feed(outline(turnBig(held, move)))
    await page.locator('.shuffle .words', { hasText: 'Undo this turn' }).waitFor()
    assert.equal(await letters.innerText(), move)
    await feed(outline(held))
    await hold.waitFor()
    assert.match(await page.locator('.shuffle .words').innerText(), /white is on top and green is in front/)
    if (shots) await page.screenshot({ path: `${shots}/live-7-regrasp.png` })
    await feed(outline(held, 'UFR'))
    assert.equal(await hold.count(), 1)
    await feed(outline(state, 'UFR'))
    await letters.waitFor()
    assert.equal(await letters.innerText(), move)

    const firstWrong = turnBig(state, 'R')
    await feed(outline(firstWrong))
    assert.equal(await letters.innerText(), 'R′')
    await feed(outline(state))
    assert.equal(await letters.innerText(), move)
    // A second slip on the same turn still asks for the hold after the first was undone.
    await feed(outline(firstWrong))
    await hold.waitFor()
    await feed(outline(firstWrong, 'UFR'))
    assert.equal(await letters.innerText(), 'R′')
    await feed(outline(state))
    await feed(outline(firstWrong))
    assert.equal(await letters.innerText(), 'R′')
    await feed(outline(turnBig(firstWrong, 'F')))
    await hold.waitFor()
    if (shots) await page.screenshot({ path: `${shots}/live-7-repeat-regrasp.png` })
    await page.keyboard.press('ArrowRight')
    assert.equal(await letters.innerText(), 'F′')
    await feed(outline(firstWrong))
    assert.equal(await letters.innerText(), 'R′')
    await feed(outline(state))
    assert.equal(await letters.innerText(), move)
    await feed(outline(turnBig(state, move)))
    await page.getByRole('heading', { name: /Shuffled!|Well mixed!/ }).waitFor()
  } finally {
    await page.close()
  }
})

for (const n of sizes)
  test(`Live follows a ${n}x${n} shuffle from the hold to the end`, async () => {
    const page = await browser.newPage({ viewport: n === 7 ? { width: 390, height: 844 } : { width: 1280, height: 900 }, locale: 'en-US' })
    page.setDefaultTimeout(9000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e))
    const outer = n === 7 ? 1.5 : 1
    const show = async (state, sides = 'UF') => {
      if (n === 3) return page.evaluate(([state, sides]) => {
        window.setRotationState(state)
        // Upside down, from below or from above.
        const pose = sides === 'FU' ? { pitch: 28, roll: 185 } : { pitch: sides === 'F' ? 0 : 28, roll: 5 }
        const { frame } = window.renderRotation({ x: 0, yaw: sides === 'F' ? 0 : -39, size: 144, ...pose })
        window.picture ??= Object.assign(document.createElement('canvas'), { width: 480, height: 480 })
        const small = Object.assign(document.createElement('canvas'), { width: frame.width, height: frame.height })
        small.getContext('2d').putImageData(frame, 0, 0)
        window.picture.getContext('2d').drawImage(small, 0, 0, 480, 480)
      }, [state, sides])
      const grids = [...sides].map((f) => see(camera({ [f]: 1 }, 0), state, f, paints, { outer }).colors)
      await page.evaluate(({ grids, n, outer }) => {
        const pen = (window.picture ??= Object.assign(document.createElement('canvas'), { width: 480, height: 480 })).getContext('2d')
        pen.fillStyle = '#888'
        pen.fillRect(0, 0, 480, 480)
        const unit = 220 / (n - 2 + 2 * outer)
        const edge = (i) => (i === 0 ? 0 : i === n ? 220 : (i - 1 + outer) * unit)
        grids.forEach((colors, k) => {
          const [left, top] = [130, 18 + 222 * k]
          pen.fillStyle = '#171717'
          pen.fillRect(left - 2, top - 2, 224, 224)
          colors.forEach((rgb, i) => {
            const [x, y] = [i % n, Math.floor(i / n)]
            pen.fillStyle = `rgb(${rgb.join(',')})`
            pen.beginPath()
            pen.roundRect(left + edge(x) + 1.5, top + edge(y) + 1.5, edge(x + 1) - edge(x) - 3, edge(y + 1) - edge(y) - 3, 4)
            pen.fill()
          })
        })
      }, { grids, n, outer })
    }
    // The first hold, from where the camera sees it.
    const showAcross = (state) => page.evaluate((d) => {
      window.picture ??= Object.assign(document.createElement('canvas'), { width: 480, height: 480 })
      window.picture.getContext('2d').putImageData(new ImageData(Uint8ClampedArray.from(atob(d), (c) => c.charCodeAt(0)), 480), 0, 0)
    }, across(state, n).toString('base64'))
    const text = (selector) => page.locator(selector).first().innerText()
    const position = async (i) => page.waitForFunction((words) => document.querySelector('.progress + small, .lesson-steps span')?.textContent.trim().toLowerCase().endsWith(words), `turn ${i} of ${moves.length}`)
    const held = () => page.locator('.instructions [data-action=play]').waitFor()
    const shot = async (name) => shots && page.screenshot({ path: `${shots}/live-${n}-${name}.png` })
    const live = () => page.evaluate(() => window.tracks.at(-1).readyState)

    const start = [...faces].map((f) => f.repeat(n * n)).join('')
    const moves = shuffles[n].split(' ')
    const states = traceBig(start, moves)
    await page.addInitScript(({ progress, n }) => {
      localStorage.size = String(n)
      localStorage.progress ??= JSON.stringify(progress)
      localStorage['cameraCheck:user'] = '1'
      window.tracks = []
      const canvas = Object.assign(document.createElement('canvas'), { width: 480, height: 480 })
      const pen = canvas.getContext('2d')
      setInterval(() => window.picture && pen.drawImage(window.picture, 0, 0), 45)
      navigator.mediaDevices.getUserMedia = async () => {
        const stream = canvas.captureStream(20)
        window.tracks.push(stream.getVideoTracks()[0])
        return stream
      }
      navigator.mediaDevices.enumerateDevices = async () => []
    }, { n, progress: { start, practice: false, index: 0, route: { moves: moves.join(' '), target: states.at(-1), shuffle: true } } })
    await page.goto(url + (n === 3 ? '' : `#${n}x${n}`))
    await page.locator('[data-action=resume]').click()
    await (n === 3 ? held() : position(1))
    if (n === 3) await page.evaluate(setupRotation)

    // On the hold screen, only the right hold counts.
    await show(start, 'FU')
    await page.locator('[data-action=live]').click()
    await page.waitForFunction(() => document.querySelector('.live-feed video')?.currentTime > 1.2)
    if (n === 3) {
      await held()
      assert.match(await text('.live-status'), /white top and the green front/)
    } else assert.match(await text('.words, .shuffle h2 + p'), /white on top and green in front/)
    await shot('hold')
    if (n === 7) {
      const mirror = page.locator('.live-panel [data-action=mirror]')
      const was = await mirror.getAttribute('aria-pressed')
      await mirror.click()
      assert.notEqual(await mirror.getAttribute('aria-pressed'), was)
    }
    await (n === 3 ? show(start) : showAcross(start))
    await position(1)

    const places = () => page.evaluate(() => ['.stage', '.primary'].flatMap((s) => {
      const { x, y } = document.querySelector(s).getBoundingClientRect()
      return [x, y].map(Math.round)
    }))
    const before = await places()
    // From a solved cube, U looks like D' on any one side. On the 3x3 two sides
    // tell, on the big cubes also which way up the one side is.
    await show(n === 3 ? states[1] : turnBig(start, "D'"), 'F')
    await page.waitForTimeout(900)
    await position(1)
    await show(states[1], n === 3 ? 'UF' : 'F')
    await position(2)
    if (n !== 3) {
      const wrong = turnBig(states[1], moves[1].replace("'", ''))
      await show(wrong)
      await page.locator('.shuffle h2 + p', { hasText: 'Turn it back, and we go on' }).waitFor()
      // The big cube shows the way back. Space says it's done, and the turn is back.
      assert.equal(await text('.turn-letters'), moves[1].replace("'", '′'))
      assert.deepEqual(await places(), before)
      await shot('slip')
    }
    if (n !== 3) {
      await page.keyboard.press('Space')
      await position(2)
    }
    await show(states[2])
    await position(3)

    // Back stays back, although the cube still shows that turn.
    await page.keyboard.press('ArrowLeft')
    await position(2)
    if (n !== 3) assert.match(await text('.shuffle h2 + p'), /Undo this turn/)
    await page.waitForTimeout(1200)
    await position(2)
    if (n !== 3) await page.keyboard.press('Space')
    if (n !== 3) await page.waitForFunction(() => !document.querySelector('.shuffle .words').innerText)
    await page.keyboard.press('Space')
    await position(3)
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('ArrowLeft')
    await position(1)
    await show(start)
    if (n === 3) {
      await page.keyboard.press('ArrowLeft')
      await held()
      await page.waitForTimeout(1200)
      await held()
      assert.equal(await live(), 'live')
      await page.keyboard.press('Space')
    }
    await position(1)
    // It must see the cube before the turn first. The big cubes undo two turns
    // there, one after the other, and a new picture must not come before the last.
    if (n === 3) await page.waitForSelector('.live-panel[data-phase=ready]')
    else await page.waitForFunction(() => !/Undo/.test(document.querySelector('.shuffle .words').innerText))

    for (let i = 1; i < moves.length; i++) {
      await show(states[i])
      await position(i + 1)
    }
    await show(states.at(-1))
    await page.waitForFunction(() => /Shuffled!|Well mixed!/.test(document.querySelector('.lesson-copy h2')?.textContent))
    assert.equal(await live(), 'ended')
    assert.equal(await page.locator('.live-panel').count(), 0)

    // The solver shares this screen, for big cubes from the hold on, too.
    if (n === 5) {
      const back = ["Rw2", "B'", "Lw'", "D2", "Bw", "U'"], path = traceBig(states.at(-1), back)
      await page.evaluate((p) => (localStorage.progress = JSON.stringify(p)), { start: path[0], practice: false, index: 0, route: { moves: back.join(' '), target: start, split: 4 } })
      await page.goto(url + `#${n}x${n}`)
      await page.reload()
      await page.locator('[data-action=resume]').click()
      await held()
      await page.locator('.lesson-options [data-action=live]').click()
      for (const [i, state] of path.entries()) {
        if (!i) continue // hold and first layer together
        await (i === 1 ? showAcross(state) : show(state))
        await page.waitForFunction((i) => !localStorage.progress || (JSON.parse(localStorage.progress).index === i && !document.querySelector('.instructions [data-action=play]')) || i === 4, i)
        if (i !== 4) continue
        await held() // between the two stages
        assert.equal(await live(), 'live')
        await page.keyboard.press('Space')
      }
      await page.waitForFunction(() => /did it/i.test(document.querySelector('.lesson-copy h2')?.textContent))
    }

    // Space alone, with the camera on and nothing to see. Then hide the page.
    await page.evaluate((p) => (localStorage.progress = JSON.stringify(p)), { start, practice: false, index: 0, route: { moves: moves.join(' '), target: states.at(-1), shuffle: true } })
    await page.evaluate(() => (localStorage.language = 'de'))
    await page.goto(url + (n === 3 ? '' : `#${n}x${n}`))
    await page.reload()
    await page.locator('[data-action=resume]').click()
    if (n === 3) await held()
    // The same shuffle still has Live on, after a reload too. Another cube came in between on the 5x5.
    if (n === 5) await page.locator('[data-action=live]').click()
    if (n === 3) assert.match(await text('.live-status'), /Weiß oben und Grün vorne/)
    else assert.match(await text('.shuffle h2 + p'), /weiß oben und grün vorne/)
    for (let i = n === 3 ? 0 : 1; i <= moves.length; i++) {
      await page.locator('.live-panel').waitFor()
      if (i === 1) await shot('german')
      await page.keyboard.press(i % 2 ? 'ArrowRight' : 'Space')
    }
    await page.waitForFunction(() => /gemischt/i.test(document.querySelector('.lesson-copy h2')?.textContent))
    assert.equal(await live(), 'ended')
    // Back from the end, Live goes on by itself.
    await page.keyboard.press('ArrowLeft')
    await page.waitForFunction(() => window.tracks.at(-1)?.readyState === 'live')
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    assert.equal(await live(), 'ended')
    assert.equal(await page.locator('.live-panel').count(), 0)
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await page.locator('.live-panel').waitFor()
    await page.waitForFunction(() => window.tracks.at(-1).readyState === 'live')
    assert.deepEqual(errors, [])
    await page.close()
  })
