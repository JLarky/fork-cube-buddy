import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { createServer } from 'vite'

// The 3D big cubes, the way from a review to a solution, and its player. The
// search itself is swapped for one the test answers: window.searches.
let server, browser, page, url
const errors = []
const button = (a) => page.locator(`[data-action="${a}"]`).first()
const click = (a) => button(a).click()
const title = () => page.locator('main h2').first().innerText()
const goal = () => page.locator('.goal').first().innerText()
const position = () => page.locator('.progress + small').innerText()
const searches = () => page.evaluate(() => window.searches.map(({ state, cancelled }) => ({ state, cancelled })))
const answer = (route, final = true) =>
  page.evaluate(([route, final]) => window.searches.at(-1).found(route, final), [route, final])

const truth = (await readFile(new URL('./fixtures/big/5/state.txt', import.meta.url), 'utf8')).trim()
// What mixed the pictured cube (see write_fixtures), taken back.
const solution = "Uw2 L Lw' Fw2 D2 Rw' D2 Bw2 F2 R' Lw2 F Fw2 Rw' Uw' D2 F' Fw' Uw2 R Bw' B Fw R2 U' F2"
  .split(' ')
  .reverse()
  .map((m) => (m.endsWith('2') ? m : m.endsWith("'") ? m.slice(0, -1) : m + "'"))
const route = {
  stages: [
    { kind: 'reduce', moves: solution.slice(0, 12) },
    { kind: 'reduce', moves: solution.slice(12, 22) },
    { kind: 'finish', moves: solution.slice(22) },
  ],
}
const longer = { stages: [...route.stages, { kind: 'finish', moves: ['R', "R'"] }] }

before(async () => {
  server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
  await server.listen()
  url = server.resolvedUrls.local[0]
  browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || 'chrome',
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--mute-audio'],
  })
  page = await browser.newPage({ viewport: { width: 1000, height: 900 }, locale: 'en-US' })
  page.setDefaultTimeout(8000)
  page.on('pageerror', (e) => errors.push(e))
  await page.route('**/src/big-search.ts*', (r) =>
    r.fulfill({
      contentType: 'text/javascript',
      body: `export const solvable = (n) => n === 5 || n === 7
        window.searches = []
        export function searchBig(state, n, { progress, found }) {
          const search = { state, n, progress, found, cancelled: false }
          window.searches.push(search)
          return () => { search.cancelled = true }
        }
        window.counts = []
        export function countBig(state, n, found) {
          const count = { state, n, found, cancelled: false }
          window.counts.push(count)
          return () => { count.cancelled = true }
        }`,
    }),
  )
  // A camera that shows whatever picture the test puts up.
  await page.addInitScript(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 480
    const pen = canvas.getContext('2d')
    let picture
    window.showPicture = async (url) => {
      const image = new Image()
      image.src = url
      await image.decode()
      picture = image
    }
    setInterval(() => picture && pen.drawImage(picture, 0, 0, 480, 480), 50)
    navigator.mediaDevices.getUserMedia = async () => {
      const stream = canvas.captureStream(20)
      stream.getVideoTracks()[0].getSettings = () => ({ deviceId: 'environment', facingMode: 'environment' })
      return stream
    }
    navigator.mediaDevices.enumerateDevices = async () => [
      { deviceId: 'environment', kind: 'videoinput', label: 'environment' },
    ]
  })
  await page.goto(url)
})
after(async () => {
  await browser?.close()
  await server?.close()
  assert.deepEqual(errors, [])
})

for (const n of [5, 7])
  test(`a ${n}x${n} model ends each turn as the turned state`, async () => {
    // Look at all six sides: the end of the animation has to show the very
    // picture of the next state, which checks every sticker and layer.
    const worst = await page.evaluate(async (n) => {
      const { Cube } = await import('/src/cube.ts')
      const { turnBig, traceBig } = await import('/src/big-moves.ts')
      const solved = [...'URFDLB'].map((f) => f.repeat(n * n)).join('')
      const state = traceBig(solved, "Rw U2 Fw' D Lw2 B' Uw R' Dw2 F Bw L'".split(' ')).at(-1)
      const cube = new Cube(document.createElement('div'))
      const gl = cube.renderer.getContext()
      cube.renderer.setSize(200, 200, false)
      const picture = (state, options, elapsed) => {
        cube.show(state, { duration: 100, ...options })
        cube.draw(cube.start + elapsed)
        const pixels = new Uint8Array(200 * 200 * 4)
        gl.readPixels(0, 0, 200, 200, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
        return pixels
      }
      const off = (a, b) => a.reduce((sum, v, i) => sum + (Math.abs(v - b[i]) > 70), 0)
      const result = { differs: 0, still: Infinity, move: '' }
      const moves = ['R', "Lw'", 'U2', 'Dw', "3F'", 'Bw', '3R', 'x', "y'"]
      if (n === 7) moves.push('3Rw2', "3U'")
      for (const move of moves)
        for (const look of [[0, 0], [-1.2, Math.PI]]) {
          const end = picture(state, { move, look }, 100)
          const next = picture(turnBig(state, move), { move: 'U', look }, 0)
          const differs = off(end, next)
          if (differs > result.differs) Object.assign(result, { differs, move })
          result.still = Math.min(result.still, off(picture(state, { move: 'U', look }, 0), next))
        }
      const solid = picture(solved, { move: 'U' }, 0)
      result.empty = solid.filter((v, i) => i % 4 === 3 && v === 0).length / 40000
      cube.dispose()
      return result
    }, n)
    assert.ok(worst.differs < 60, JSON.stringify(worst))
    assert.ok(worst.still > 300, 'the turns are visible: ' + JSON.stringify(worst))
    assert.ok(worst.empty > 0.2 && worst.empty < 0.7, 'fills the picture like a 3x3: ' + worst.empty)
  })

test('one model switches between all sizes, with no hole in a hollow cube', async () => {
  const result = await page.evaluate(async () => {
    const { Cube } = await import('/src/cube.ts')
    const solved = (n) => [...'URFDLB'].map((f) => f.repeat(n * n)).join('')
    const fails = []
    for (const style of ['simplified', 'classic', 'speed']) {
      const cube = new Cube(document.createElement('div'), style)
      const gl = cube.renderer.getContext()
      cube.renderer.setSize(128, 128, false)
      const picture = () => {
        const pixels = new Uint8Array(128 * 128 * 4)
        gl.readPixels(0, 0, 128, 128, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
        return pixels
      }
      const rest = (n) => {
        cube.show(solved(n))
        cube.draw(cube.start)
        return picture().join()
      }
      const first = rest(3)
      for (const n of [5, 2, 7, 5, 3]) {
        const now = rest(n)
        if (cube.blocks.count !== { 2: 8, 3: 26, 5: 98, 7: 218 }[n]) fails.push(`${style} ${n}: ${cube.blocks.count}`)
        if (n === 3 && now !== first) fails.push(`${style}: the 3x3 changed`)
      }
      // Down a four-way gap, at rest and with layers half way round.
      for (const n of [5, 7])
        for (const move of ['R', 'Rw', '3R', '3F'])
          for (const elapsed of [0, 1525]) {
            cube.show(solved(n), { move })
            cube.camera.position.set(1.5 / n, 1.5 / n, 13)
            cube.draw(cube.start + elapsed)
            cube.guide.visible = false
            cube.pivot.rotation.set(0, 0, 0)
            cube.camera.clearViewOffset()
            cube.camera.fov = 4
            cube.camera.updateProjectionMatrix()
            cube.renderer.render(cube.scene, cube.camera)
            if (picture().some((v, i) => i % 4 === 3 && v < 255)) fails.push(`${style} ${n} ${move} ${elapsed}: hole`)
            cube.camera.position.set(0, 0, 13)
          }
      cube.dispose()
    }
    return fails
  })
  assert.deepEqual(result, [])
})

test('the review shows the scanned cube in 3D and offers to solve it', async () => {
  await click('size-5')
  await click('solver')
  await click('scan')
  await page.waitForSelector('.big-scan .feed video')
  for (const face of 'FRBLUD') {
    const before = await page.locator('.thumbnail.saved').count()
    await page.evaluate((url) => window.showPicture(url), `/tests/fixtures/big/5/${face}.jpg`)
    if (face !== 'D') await page.waitForFunction((k) => document.querySelectorAll('.thumbnail.saved').length > k, before)
  }
  await page.waitForSelector('.big-review', { timeout: 15000 })
  assert.equal(await page.locator('.big-state').innerText(), truth)
  const canvas = page.locator('.big-review #model canvas')
  const still = await canvas.screenshot()
  const box = await canvas.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 4, box.y + box.height / 2, { steps: 4 })
  assert.ok(!still.equals(await canvas.screenshot()), 'a drag turns the cube')
  await page.mouse.up()
  assert.ok(await button('big-solve').isEnabled())
  assert.equal(await page.locator('.big-review .faces button').count(), 6)
})

// Repaint one tile of the side on the review screen.
async function paint(face, tile, color) {
  await click(`big-edit-${face}`)
  await click(`big-paint-${color}`)
  await click(`big-cell-${tile}`)
  await click('big-review')
}

test('an impossible cube can’t be solved until it is fixed', async () => {
  const other = truth[6] === 'R' ? 'L' : 'R'
  await paint('U', 6, other)
  assert.ok(await button('big-solve').isDisabled())
  await paint('U', 6, truth[6])
  assert.ok(await button('big-solve').isEnabled())
})

test('the search shows progress and can be left', async () => {
  await click('big-solve')
  assert.match(page.url(), /#5x5\/search$/)
  assert.match(await title(), /looking for a solution/i)
  await page.evaluate(() => window.searches[0].progress(0.42))
  const bar = page.getByRole('progressbar')
  assert.equal(await bar.getAttribute('aria-valuenow'), '42')
  const width = () => bar.locator('i').evaluate((el) => el.offsetWidth / el.parentElement.offsetWidth)
  let early = 0
  for (let i = 0; i < 50 && early < 0.41; i++) {
    await page.waitForTimeout(100)
    early = await width()
  }
  assert.ok(early >= 0.41, `the bar shows ${early}`)
  await page.waitForTimeout(900)
  const later = await width()
  assert.ok(later > early && later < 0.8, `no report, but it glides on: ${early} to ${later}`)
  await page.evaluate(() => window.searches[0].progress(0.43))
  assert.ok((await width()) >= later - 0.01, 'a low report does not pull it back')
  assert.deepEqual(await searches(), [{ state: truth, cancelled: false }])
  await click('big-review')
  assert.equal((await searches())[0].cancelled, true)
  await click('big-solve')
  assert.equal((await searches()).length, 2)
  // A new language draws the screen again, but doesn't start over.
  await page.locator('#language').selectOption('de')
  assert.match(await title(), /Ich suche eine Lösung/)
  await page.locator('#language').selectOption('en')
  assert.equal((await searches()).length, 2)
})

test('no route, or one that doesn’t solve the cube, says so and tries again', async () => {
  await answer({ stages: [{ kind: 'finish', moves: ['R'] }] }, false)
  assert.match(await title(), /looking/i)
  await answer(null)
  assert.match(await title(), /couldn’t find/i)
  await click('big-solve')
  assert.equal((await searches()).length, 3)
})

test('a first route can be used while a better one is looked for', async () => {
  const offer = () => page.locator('.big-offer').innerText()
  await answer(longer, false)
  assert.match(await offer(), /one with 28 turns/)
  await answer(route, false)
  assert.match(await offer(), /one with 26 turns/)
  await click('big-begin')
  assert.equal((await searches()).at(-1).cancelled, true)
  assert.match(page.url(), /#5x5\/solve$/)
  assert.equal(await title(), 'Hold it like this')
  assert.match(await goal(), /fast solve · 26 turns/i)
  assert.equal(await page.locator('[data-action=learn], [data-action=more-patterns]').count(), 0)
})

test('the solve uses the 3x3 screens, turn by turn', async () => {
  // The scan keeps Live on, and every turn can still be made with a click or key.
  assert.equal(await button('live').getAttribute('aria-pressed'), 'true')
  await click('play')
  assert.match(await goal(), /make it a 3×3/i)
  assert.equal(await position(), 'Turn 1 of 22')
  // The camera can follow a big cube too, if asked.
  assert.equal(await page.locator('[data-action=live]').count(), 1)
  await click('notation')
  assert.deepEqual(await page.locator('.transcript code').allInnerTexts(), solution)
  assert.equal(await page.locator('.transcript strong').count(), 2)
  for (const [i, move] of solution.entries()) {
    if (i === 22) {
      assert.match(await page.locator('.lesson-copy').innerText(), /turns like a 3×3/)
      assert.match(await goal(), /make it a 3×3/i)
      assert.match(await button('play').innerText(), /finish like a 3×3/i)
      await click('play')
      assert.equal(await position(), 'Turn 1 of 4')
    }
    assert.equal(await page.locator('.turn-letters').innerText(), move.replace("'", '′'))
    const text = await title()
    assert.equal(/two (rows|layers)/.test(text), move.includes('w'), `${move}: ${text}`)
    assert.equal(/twice/.test(text), move.endsWith('2'), `${move}: ${text}`)
    if (i === 2) {
      await click('result')
      assert.match(await page.locator('.note').innerText(), /look like this/)
      await click('play')
      await page.keyboard.press('ArrowLeft')
      assert.equal(await position(), 'Turn 2 of 22')
      // With Live on, their cube is a turn ahead now: first turn it back.
      assert.match(await page.locator('.fix').innerText(), /Undo this turn/)
      await page.keyboard.press('ArrowRight')
      assert.equal(await page.locator('.fix').count(), 0)
      assert.equal(await position(), 'Turn 2 of 22')
      await page.keyboard.press('ArrowRight')
      assert.equal(await position(), 'Turn 3 of 22')
    }
    await click('advance')
  }
  assert.equal(await title(), 'You did it!')
  assert.equal(await page.evaluate(() => localStorage.progress), undefined)
  await click('prev')
  await click('jump-4')
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'fits a phone')
  // The button is always at the bottom of the screen, below the whole cube.
  const [cube, next] = await Promise.all(['.stage', '[data-action=advance]'].map((s) => page.locator(s).boundingBox()))
  assert.ok(cube.y + cube.height <= next.y && next.y + next.height < 844, 'the cube and the next step share the first screen')
  await page.setViewportSize({ width: 1000, height: 900 })
})

test('a solve survives a reload and can be resumed from home', async () => {
  assert.equal(await position(), 'Turn 5 of 22')
  await page.reload()
  await click('play')
  assert.equal(await position(), 'Turn 5 of 22')
  await click('home')
  await click('resume')
  await click('play')
  assert.equal(await position(), 'Turn 5 of 22')
})

test('a solve link only resumes a cube of its own size', async () => {
  const saved = await page.evaluate(() => localStorage.progress)
  await page.goto(url + '#7x7/solve')
  assert.equal(await button('size-7').getAttribute('aria-pressed'), 'true')
  assert.equal(await page.locator('[data-action=resume]').count(), 0)
  await page.goto(url + '#5x5/solve')
  await click('play')
  assert.equal(await position(), 'Turn 5 of 22')
  assert.equal(await page.evaluate(() => localStorage.progress), saved)
})

test('a check finds the place in the solve', async () => {
  const states = await page.evaluate(async ([truth, solution]) => {
    const { traceBig } = await import('/src/big-moves.ts')
    return traceBig(truth, solution)
  }, [truth, solution])
  await click('check')
  await page.waitForSelector('.big-scan')
  await click('cancel')
  assert.equal(await position(), 'Turn 5 of 22')
  await click('check')
  await click('switch-manual')
  // Painting starts from a solved cube, the end of this solve.
  assert.match(await page.locator('.big-review').innerText(), /I know this one/)
  await click('big-go-on')
  assert.equal(await title(), 'You did it!')
  assert.equal(states.at(-1), [...'URFDLB'].map((f) => f.repeat(25)).join(''))
  await click('home')
})

test('a fixed cube is searched again, the same one is not', async () => {
  await click('size-5')
  await click('solver')
  await click('manual')
  await paint('U', 6, 'R')
  await paint('R', 6, 'U')
  const before = (await searches()).length
  await click('big-solve')
  await answer(null)
  await click('big-review')
  // Two inner centers trade places: still a legal cube, but another one.
  await paint('U', 8, 'F')
  await paint('F', 8, 'U')
  await click('big-solve')
  const all = await searches()
  assert.equal(all.length, before + 2)
  assert.notEqual(all.at(-1).state, all.at(-2).state)
  await click('home')
  assert.equal((await searches()).at(-1).cancelled, true)
})

test('browser Back skips the search and leaves the saved solve alone', async () => {
  // One turn from solved, with a detour to have something to walk through.
  const detour = { stages: [{ kind: 'reduce', moves: ['U', 'D', "D'", "U'"] }, { kind: 'finish', moves: ['R2'] }] }
  const turned = await page.evaluate(async () => {
    const { turnBig } = await import('/src/big-moves.ts')
    return turnBig([...'URFDLB'].map((f) => f.repeat(25)).join(''), 'R2')
  })
  for (const early of [true, false]) {
    await click('size-5')
    await click('solver')
    await click('manual')
    for (const [i, face] of [...'URFDLB'].entries())
      for (let k = 0; k < 25; k++) if (turned[25 * i + k] !== face) await paint(face, k, turned[25 * i + k])
    await click('big-solve')
    const before = (await searches()).length
    await answer(detour, !early)
    if (early) await click('big-begin')
    await click('play')
    for (let i = 0; i < 3; i++) await click('advance')
    const saved = await page.evaluate(() => localStorage.progress)
    assert.equal(JSON.parse(saved).index, 3)
    for (let i = 0; i < 2; i++) {
      await page.goBack()
      assert.doesNotMatch(page.url(), /search/)
    }
    assert.equal((await searches()).length, before)
    assert.equal(await page.evaluate(() => localStorage.progress), saved)
    await page.goto(url)
  }
  await page.evaluate(() => localStorage.removeItem('progress'))
})

test('a solved cube needs no search on either size', async () => {
  const before = (await searches()).length
  // Nothing is saved: the link opens the start page.
  await page.goto(url + '#5x5/solve')
  await click('solver')
  await click('scan')
  await page.waitForSelector('.big-scan')
  await click('switch-manual')
  await click('big-solve')
  assert.match(await title(), /already solved/i)
  assert.equal((await searches()).length, before)
  await click('big-review')
  await click('cancel')
  assert.match(page.url(), /#5x5\/solver$/)
  await page.goto(url + '#7x7')
  await click('solver')
  assert.match(await page.locator('.hero').innerText(), /find a short solution/)
  await click('manual')
  assert.ok(await page.locator('.big-review #model canvas').isVisible())
  await click('big-solve')
  assert.match(await title(), /already solved/i)
  assert.equal((await searches()).length, before)
})

test('the card says how mixed a cube is once its turns are counted', async () => {
  const card = page.locator('.mix-card')
  const main = () => card.locator('.primary').getAttribute('data-action')
  const counts = () => page.evaluate(() => window.counts.map(({ n, cancelled }) => ({ n, cancelled })))
  const count = (turns, route) => page.evaluate(([turns, route]) => window.counts.at(-1).found(turns, route), [turns, route])
  const grade = () => card.getAttribute('data-grade')
  for (const n of [5, 7]) {
    // A random cube looks well mixed: nothing is promised yet.
    const open = async () => {
      await page.goto(url + `#${n}x${n}/solver`)
      await click('manual')
      do await click('randomize')
      while ((await grade()) !== '')
    }
    await open()
    assert.match(await card.locator('strong').innerText(), /^…$/)
    assert.equal(await main(), 'big-solve')
    await card.locator('summary').click()
    assert.match(await card.locator('details').innerText(), /neighbors: \d+[^]*Turns for centers and edges: …/)
    // Another language draws the card again, but doesn't count again.
    const before = (await counts()).length
    await page.locator('#language').selectOption('de')
    assert.match(await card.innerHTML(), /Züge für Mittelsteine und Kanten: …/)
    await page.locator('#language').selectOption('en')
    assert.equal((await counts()).length, before)
    await card.locator('summary').click()
    // The answer fills in the card, and leaves its buttons and details alone.
    const button = await card.locator('.primary').elementHandle()
    await count(12)
    assert.equal(await grade(), 'poor')
    assert.match(await card.locator('details').innerText(), n === 5 ? /edges: 12 \(40 or more\)/ : /edges: about 12 \(40 or more\)/)
    assert.ok(await card.locator('details').evaluate((el) => el.open))
    assert.ok(await button.evaluate((el) => el.isConnected && el.classList.contains('primary')))

    await open()
    await count(49)
    assert.equal(await grade(), 'well')
    assert.match(await card.innerText(), /Well scrambled/)
    // Without a number the colors decide, and no line is left waiting.
    await open()
    await count(null)
    assert.equal(await grade(), 'well')
    assert.doesNotMatch(await card.innerHTML(), /Turns for/)

    // Space works while we count, and leaving stops it.
    await open()
    await page.keyboard.press('Space')
    await page.waitForSelector('.big-solve')
    assert.equal((await counts()).at(-1).cancelled, true)
    for (const leave of ['shuffle', 'big-rescan', 'big-edit-F', 'cancel', 'home']) {
      await open()
      assert.equal((await counts()).at(-1).cancelled, false)
      await click(leave)
      assert.equal((await counts()).at(-1).cancelled, true, leave)
    }
  }
})

test('the way found while counting is there when the search begins', async () => {
  await page.goto(url + '#5x5/solver')
  await click('manual')
  const turned = await page.evaluate(async () => {
    const { turnBig } = await import('/src/big-moves.ts')
    return turnBig([...'URFDLB'].map((f) => f.repeat(25)).join(''), 'R2')
  })
  for (const [i, face] of [...'URFDLB'].entries())
    for (let k = 0; k < 25; k++) if (turned[25 * i + k] !== face) await paint(face, k, turned[25 * i + k])
  await page.evaluate(() => window.counts.at(-1).found(0, { stages: [{ kind: 'finish', moves: ['R2'] }] }))
  await click('big-solve')
  assert.match(await page.locator('.big-offer').innerText(), /one with 1 turn/)
  await click('home')
})

test('both screens fit a phone', async () => {
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'de-DE' })
  phone.on('pageerror', (e) => errors.push(e))
  await phone.goto(url + '#5x5/solver')
  const fits = () => phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
  assert.ok(await fits())
  await phone.locator('[data-action=manual]').click()
  assert.ok(await fits())
  assert.match(await phone.locator('[data-action=big-solve]').innerText(), /lösen/i)
  await phone.locator('[data-action=big-solve]').click()
  assert.match(await phone.locator('main h2').innerText(), /Schon gelöst/)
  assert.ok(await fits())
  await phone.close()
})
