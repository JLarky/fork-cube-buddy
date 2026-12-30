import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer, runnerImport } from 'vite'
import { faces } from './cube-view.mjs'
import { across, flat, pose } from './live-pictures.mjs'

// A shuffle started from Learn v2 goes through the same Live on every cube.
// The same story for all three sizes: one that behaves differently fails.
const load = async (file) => (await runnerImport(`./src/${file}.ts`, { configFile: false })).module
globalThis.localStorage = { language: 'en' }
const { traceBig, turnBig } = await load('big-moves')
const { inHold } = await load('learn/in-hold')
const shots = process.env.SHOTS
const sizes = process.env.SIZES?.split(',').map(Number) ?? [3, 5, 7]
// Held as the next lesson begins, which is not how we usually show a cube.
const hold = 'UB'
// The third turn is a half turn, the fifth one gets a wrong one first.
const shuffles = { 3: "R F' D2 B U L2 F", 5: "Rw F' Dw2 B U Lw2 F", 7: "3Rw F' Dw2 B U 3Lw2 F" }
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

for (const n of sizes)
  test(`a ${n}x${n} shuffle from Learn v2 looks and follows like the others`, async (t) => {
    const page = await browser.newPage({ viewport: { width: 900, height: 700 }, locale: 'en-US' })
    t.after(() => page.close())
    page.setDefaultTimeout(20000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e))
    const start = [...faces].map((f) => f.repeat(n * n)).join('')
    const moves = shuffles[n].split(' '), states = traceBig(start, moves)
    moves.splice(6, 0, 'y2')
    const wide = n === 5 ? '4Rw' : '6Rw'
    if (n > 3) moves.splice(7, 1, wide, 'D')
    await page.addInitScript(({ progress, n }) => {
      localStorage.size = String(n)
      localStorage.progress ??= JSON.stringify(progress)
      localStorage['cameraCheck:user'] = '1'
      const canvas = Object.assign(document.createElement('canvas'), { width: 480, height: 480 })
      const pen = canvas.getContext('2d')
      window.cameras = 0
      setInterval(() => window.picture && pen.putImageData(window.picture, 0, 0), 45)
      navigator.mediaDevices.getUserMedia = async () => (window.cameras++, canvas.captureStream(20))
      navigator.mediaDevices.enumerateDevices = async () => []
    }, { n, progress: { start, practice: false, index: 0, route: { moves: moves.join(' '), target: n === 3 ? states.at(-1) : turnBig(states[6], 'L', 'D'), shuffle: true, learn: '', hold, ask: 0 } } })
    // The camera sits across the table: the two flat views show the top and back.
    const show = (state, held = hold, far = false) => page.evaluate((d) => {
      window.picture = new ImageData(Uint8ClampedArray.from(atob(d), (c) => c.charCodeAt(0)), 480)
    }, (n === 3 ? pose(state, held) : far ? across(inHold(state, held), n) : flat(turnBig(inHold(state, held), 'y2'), n)).toString('base64'))
    const expectPage = async (description, check) => {
      try { await check() }
      catch (error) { throw new Error(`Expected ${description}. Page says: ${await page.locator('main').innerText()}`, { cause: error }) }
    }
    const at = i => expectPage(`turn ${i}`, () => page.waitForFunction(
      words => document.querySelector('.shuffle .lesson-steps')?.textContent.includes(words) && !document.querySelector('.shuffle > p')?.textContent.trim(),
      `turn ${i} of ${moves.length}`))
    const says = words => expectPage(words, () => page.waitForFunction(
      words => document.querySelector('.shuffle > p')?.textContent.includes(words), words))
    const shot = async (name) => shots && page.screenshot({ path: `${shots}/learn-shuffle-${n}-${name}.png` })
    const settle = () => page.waitForTimeout(500)

    await page.goto(url + (n === 3 ? '#solve' : `#${n}x${n}/solve`))
    await page.waitForSelector('.shuffle')
    // No screen just for the hold: a word with the first turn.
    assert.match(await page.locator('.lesson-steps').innerText(), /turn 1 of/)
    await says('Keep white on top and blue in front')
    // The same page and panel, with the same buttons.
    const buttons = () => page.locator('.shuffle button:visible').evaluateAll((all) => all.map((b) => b.dataset.action))
    if (!await page.locator('.live-panel').count()) await page.locator('.learn-live [data-action=live]').click()
    await page.locator('.live-panel').waitFor()
    if (n > 3) assert.match(await page.locator('.hands').innerText(), /In your hands/)
    assert.deepEqual((await buttons()).filter((b) => b && b !== 'learn-letters').sort(), [
      'advance', 'learn-flip', 'learn-log', 'learn-record', 'learn-rescan', 'live', 'mirror', 'prev'].sort())
    await show(start)
    await shot('turn')
    assert.equal(await page.locator('.dock button').innerText().then((s) => s.trim().toLowerCase()), 'i did it!')
    await settle()

    await show(states[1])
    await at(2)
    await settle()
    // Two turns at once, the second of them a half turn.
    await show(states[3])
    await at(4)
    await settle()
    // Turning the whole cube is no turn, and the next one counts in that hold, too.
    await show(states[3], 'UL')
    await page.waitForTimeout(1500)
    assert.match(await page.locator('.lesson-steps').innerText(), /turn 4 of/)
    assert.equal((await page.locator('.shuffle > p').allInnerTexts()).join('').trim(), '', 'nothing to turn back')
    await show(states[4], 'UL')
    await at(5)
    await show(states[4])
    await settle()

    // The wrong way, then all the way back.
    await show(turnBig(states[4], "U'"))
    await says('Turn it back')
    assert.equal(await page.locator('.dock button').innerText().then((s) => s.trim().toLowerCase()), 'turned back')
    await shot('wrong')
    await settle()
    await show(states[4])
    await at(5)
    await settle()
    // The wrong way, back and right in one go.
    // Use a single physical view for both states so the two turns don't
    // look like a change of hold across independent flat side snapshots.
    await show(states[4], hold, true)
    await settle()
    await show(turnBig(states[4], "U'"), hold, true)
    if (n > 3) {
      await says('Turn the whole cube so white is on top and blue is in front')
      assert.match(await page.locator('.lesson-steps').innerText(), /turn 5 of/)
      await page.keyboard.press('Space')
    }
    await says('Turn it back')
    await settle()
    await show(states[5], hold, true)
    await at(6)
    await settle()

    // Back: undo it on the cube, and do it again.
    await page.keyboard.press('ArrowLeft')
    await says('Undo this turn')
    await settle()
    await show(states[4])
    await at(5)
    await settle()
    await show(states[5])
    await at(6)
    // Reload: the same turn.
    await page.reload()
    await page.waitForSelector('.shuffle')
    await show(states[5])
    // A big cube says the hold again: they may have put it down.
    if (n > 3) {
      await says('Keep white on top')
      assert.match(await page.locator('.lesson-steps').innerText(), /turn 6 of/)
    } else await at(6)
    await settle()
    await show(states[6])
    await at(7)
    await settle()
    assert.match(await page.locator('.shuffle h2').innerText(), /whole cube/)
    // Live only takes a hold as a camera across from them sees it.
    await show(states[6], 'UF', true)
    await at(8)
    await settle()
    if (n > 3) {
      await show(turnBig(states[6], (n - 2) + 'Rw'), 'UF', true)
      await says('one layer too few')
      await settle()
      await show(states[6], 'UF')
      await at(8)
      await settle()
      await show(turnBig(states[6], 'L'), 'FD')
      await at(9)
      assert.equal(await page.locator('.turn-letters').innerText(), 'F')
      await settle()
    }
    // The last turn with a key, once it no longer counts as meant for this one.
    await settle()
    await page.keyboard.press('Space')
    await page.waitForFunction(() => /Well mixed!|Shuffled!/.test(document.querySelector('main h2')?.textContent))
    assert.deepEqual(errors, [])
  })

for (const n of sizes)
  test(`Space alone completes a generated Learn shuffle on ${n}x${n}`, async () => {
    const page = await browser.newPage({ locale: 'en-US' })
    page.setDefaultTimeout(12000)
    const errors = []
    page.on('pageerror', e => errors.push(e))
    const start = [...faces].map(f => f.repeat(n * n)).join('')
    await page.addInitScript(({ progress, n }) => {
      localStorage.size = String(n)
      localStorage.progress ??= JSON.stringify(progress)
    }, { n, progress: { start, practice: false, index: 0, route: { moves: 'R', target: turnBig(start, 'R'), shuffle: true, learn: '', hold } } })
    await page.goto(url + (n === 3 ? '#solve' : `#${n}x${n}/solve`))
    await page.waitForSelector('.shuffle')
    await page.keyboard.press('Space')
    await page.locator('[data-action=shuffle]').click()
    await page.waitForSelector('.shuffle')
    const route = await page.evaluate(() => JSON.parse(localStorage.progress).route)
    assert.equal(route.hold, hold)
    if (n === 3) {
      const length = await page.evaluate(async target => {
        const { solved } = await import('/src/engine.ts')
        const { search } = await import('/src/search.ts')
        const result = await new Promise(done => search(target, solved, done))
        return result.moves.split(' ').length
      }, route.target)
      assert.ok(length >= 16)
    }
    const moves = route.moves.split(' ')
    let grips = 0
    for (const [index, move] of moves.entries()) {
      assert.match(await page.locator('.lesson-steps').innerText(), new RegExp(`turn ${index + 1} of ${moves.length}`))
      if (/^[xyz]/.test(move)) {
        grips++
        assert.match(await page.locator('.shuffle h2').innerText(), /whole cube/)
      } else {
        const letter = await page.locator('.shuffle h2 .letter, .shuffle h2 .turn-letters').innerText()
        assert.match(letter, /^[3-6]?[URL]w?[2′']*$/)
      }
      await page.keyboard.press('Space')
    }
    assert.equal(grips, n === 3 ? 2 : 0)
    await page.waitForSelector('[data-action=learn-mixed]')
    assert.deepEqual(errors, [])
    await page.close()
  })
