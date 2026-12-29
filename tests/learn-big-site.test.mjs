import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { createServer, runnerImport } from 'vite'
import { across } from './live-pictures.mjs'

globalThis.localStorage = { language: 'en' }
const { centers } = (await runnerImport('./src/learn/centers.ts', { configFile: false })).module
const { BigFollow } = (await runnerImport('./src/learn/big-follow.ts', { configFile: false })).module
const { tipWords } = (await runnerImport('./src/learn/side-words.ts', { configFile: false })).module
let server, browser, page
const errors = []
const press = key => page.keyboard.press(key)
const click = action => page.locator(`[data-action="${action}"]`).first().click()
const state = () => page.locator('.big-state').innerText()
const step = async name => page.waitForFunction(s => location.hash.endsWith('/' + s), name).catch(async () => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/stuck.png` })
  assert.fail(`${name} is next, but the page is ${page.url().slice(-6)}: ${await page.locator('main').innerText()}`)
})

before(async () => {
  server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
  await server.listen()
  browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || 'chrome',
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--mute-audio'],
  })
  page = await browser.newPage({ locale: 'en-US' })
  page.setDefaultTimeout(30000) // Live tracks the cube, too, and all of it without a GPU
  page.on('pageerror', error => errors.push(error))
})
after(async () => {
  await browser?.close()
  await server?.close()
  assert.deepEqual(errors, [])
})

const turnsLayers = move => move[1] === 'w' ? 2 : Number(move[0]) || 1
// PHONE=5 swaps the sizes of the screen, to see each cube on both.
const big = n => n !== Number(process.env.PHONE ?? 7)
const view = n => page.setViewportSize(big(n) ? { width: 1440, height: 900 } : { width: 390, height: 844 })

for (const n of [5, 7]) {
  test(`Space alone plays the ${n}x${n} lesson from the hold through review`, async () => {
    await view(n)
    await page.goto(server.resolvedUrls.local[0] + `#${n}x${n}/solver`)
    await click('manual')
    assert.equal(await page.locator('.big-review .primary').getAttribute('data-action'), 'shuffle')
    await click('big-learn')
    await step('hold') // a 7x7 needs a moment for its plan
    await press('Space')
    await step('centers')
    assert.match(await page.locator('.white-line .words').innerText(), /already/)
    await click('line-review')
    await step('review')

    // Choose a cube that actually needs turns, then play the entire lesson.
    let plan
    do {
      await click('randomize')
      plan = centers(await state(), n)
    } while (!plan.moves.length)
    await click('big-learn')
    const prefix = `#learn/${n}x${n}/${plan.hold}/${plan.start}/v5/`
    await step('hold')
    assert.equal(await page.evaluate(() => location.hash), prefix + 'hold')
    for (const [i, move] of plan.moves.entries()) {
      await press('Space')
      // page.url() can lag behind the page.
      assert.equal(await page.evaluate(() => location.hash), prefix + i)
      const { goal, center, target, slide } = plan.steps[i]
      const words = () => page.locator('.white-line .words').innerText()
      if (goal === 'grip') assert.match(await page.locator('main h2').innerText(), /whole cube/)
      else if (goal === 'find') {
        assert.match(await page.locator('main h2').innerText(), /^Find the /)
        assert.match(await page.locator('.white-line small').first().innerText(), /^Next: /)
      } else if (slide) {
        // One slide, two screens with the same title.
        assert.match(await page.locator('main h2').innerText(), /^Slide (this piece|these pieces) (to the (left|right)|halfway around)$/)
        const [, layers, way] = (await words()).match(/^Turn the top (?:(\w+) )?layers? (back|to the left|to the right|halfway around): /)
        assert.equal(way === 'back', slide === 2)
        assert.equal([undefined, 'two', 'three', 'four', 'five', 'six'].indexOf(layers), turnsLayers(move) - 1)
        assert.equal((await words()).includes('stays in your hand'), i === plan.steps.findIndex(s => s.slide))
      } else if (['over', 'turn', 'back', 'switch'].includes(goal)) {
        assert.match(await words(), /^(One trick, (one|two|three|four|five|six|seven|eight|nine) turns?|(Two|Three|Four|Five) tricks in one go): /)
        assert.equal(await page.locator('.words [aria-current]').innerText(), move.replace("'", '′'))
      } else if (center) assert.match(await page.locator('.plan').innerText(), /^(Line|Round)( \d|s \d–\d) of \d · \d+ turns?( left)?$/)
      else assert.equal(await page.locator('.plan [aria-current]').innerText(), move.replace("'", '′'))
      assert.equal(await page.locator('.line-top .target').count(), goal === 'grip' ? 1 : target.filter(s => Math.floor(s / n / n) === Math.floor(target[0] / n / n)).length)
      assert.ok(await page.locator('.white-line .primary').evaluate(b => b.getBoundingClientRect().bottom <= innerHeight))
    }
    await press('Space')
    await step('centers')
    assert.match(await page.locator('main h2').innerText(), /six centers are done/)
    assert.equal(await page.locator('.line-top .target').count(), (n - 2) ** 2)
    await press('Space')
    // The rest goes to the solver, with the cube as it is now.
    await step('search')
    await press('ArrowLeft')
    await step('review')
    assert.equal(await page.locator('[data-action=big-solve]').count(), 1)
    assert.equal(await state(), plan.result)
  })

  test(`${n}x${n} lesson links, reload, Back and arrow keys`, async () => {
    const start = (await readFile(new URL(`./fixtures/big/${n}/state.txt`, import.meta.url), 'utf8')).trim()
    const { hold, moves, white, result } = centers(start, n)
    const url = server.resolvedUrls.local[0] + `#learn/${n}x${n}/${hold}/${start}/v5/`
    await page.goto(url + 'hold')
    await page.waitForSelector('.white-line')
    await press('ArrowRight')
    await step('0')
    await page.goBack()
    await step('hold')
    await page.goForward()
    await step('0')
    await page.reload()
    await page.waitForSelector('.white-line')
    assert.equal(page.url(), url + '0')
    await press('ArrowLeft')
    await step('hold')
    await press('ArrowLeft')
    await step('review')
    assert.equal(await state(), start)
    await page.goto(url + (white - 1))
    await page.waitForSelector('.white-line')
    await page.reload()
    await page.waitForSelector('.white-line')
    assert.match(await page.locator('.white-line p:not(.plan)').innerText(), /./)
    assert.equal(await page.locator('[data-action=line-again]').count(), 0, 'turns repeat by themselves')
    await page.locator('#language').selectOption('de')
    assert.match(await page.locator('.white-line p:not(.plan)').innerText(), /[a-zäöü]{3}/)
    await page.locator('#language').selectOption('en')
    // Lessons used to end here on every cube.
    await page.goto(url + 'done')
    await page.waitForSelector('.white-line')
    assert.match(await page.locator('.white-line').innerText(), /white center is done/)
    await press('ArrowLeft')
    await step(String(white - 1))
    await click('line-restart')
    await step('hold')
    for (let i = 0; i <= moves.length; i++) await press('ArrowRight')
    await step('centers')
    await click('line-review')
    await step('review')
    assert.equal(await state(), result)
  })
}

// Send real pixels through the camera worker, including detectBig and Zoom.
// Only one square side is ever in view.
for (const n of [5, 7]) {
  test(`Live on a ${n}x${n} confirms the hold, rejects a wrong turn and follows one visible side`, async () => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await view(n)
    const start = (await readFile(new URL(`./fixtures/big/${n}/state.txt`, import.meta.url), 'utf8')).trim()
    const { hold, states, moves, steps } = centers(start, n)
    const { turnBig } = (await runnerImport('./src/big-moves.ts', { configFile: false })).module
    const { defaultPalette } = (await runnerImport('./src/palette.ts', { configFile: false })).module
    const { camera, see, faces } = await import('./cube-view.mjs')
    const paints = Object.fromEntries([...faces].map((f, i) => [f, defaultPalette[i]]))
    const show = async (at, face = 'U', turns = 0) => {
      const outer = n === 7 ? 1.5 : 1
      const { colors } = see(camera({ [face]: 1 }, 0), at, face, paints, { turns, outer })
      await page.evaluate(({ colors, outer, n }) => {
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = 480
        const pen = canvas.getContext('2d')
        pen.fillStyle = '#888'
        pen.fillRect(0, 0, 480, 480)
        const width = n === 5 ? 60 : 40
        const edge = i => 240 + (i - n / 2 + (i === 0 ? 1 - outer : i === n ? outer - 1 : 0)) * width
        pen.fillStyle = '#171717'
        pen.fillRect(edge(0), edge(0), edge(n) - edge(0), edge(n) - edge(0))
        colors.forEach((rgb, i) => {
          const x = i % n, y = Math.floor(i / n)
          pen.fillStyle = 'rgb(' + rgb.join(',') + ')'
          pen.beginPath()
          pen.roundRect(edge(x) + 2, edge(y) + 2, edge(x + 1) - edge(x) - 4, edge(y + 1) - edge(y) - 4, 5)
          pen.fill()
        })
        window.picture = canvas
      }, { colors, outer, n })
    }

    await page.goto(server.resolvedUrls.local[0] + `#learn/${n}x${n}/${hold}/${start}/v5/hold`)
    await page.waitForSelector('.white-line')
    await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 480
      const pen = canvas.getContext('2d')
      setInterval(() => window.picture && pen.drawImage(window.picture, 0, 0), 45)
      navigator.mediaDevices.getUserMedia = async () => canvas.captureStream(20)
      navigator.mediaDevices.enumerateDevices = async () => []
    })
    await show(states[0], 'F', 2)
    await click('learn-live')
    await page.waitForSelector('.live-feed video')
    await page.waitForTimeout(850)
    assert.ok(page.url().endsWith('/hold'), 'upside down')
    // The card from the 3×3 shows the wanted hold beside the cube as we see it.
    assert.equal(await page.locator('.big-cubes.holding .hands canvas').first().isVisible(), true)
    if (big(n)) assert.match(await page.locator('.hands').innerText(), /In your hands/) // no room for words on a phone
    await click('learn-record')
    await page.waitForSelector('.record.on')
    // The top and the back, as the camera across from the learner sees them.
    const real = state => page.evaluate(data => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 480
      canvas.getContext('2d').putImageData(new ImageData(Uint8ClampedArray.from(atob(data), c => c.charCodeAt(0)), 480), 0, 0)
      window.picture = canvas
    }, across(state, n).toString('base64'))
    await real(states[0])
    // Find comes first, and Live already shows the turn after it.
    await step('0')
    assert.match(await page.locator('.find-action').innerText(), /^(Turn|Slide) /)
    // Begin with the first quarter turn of two layers.
    const at = moves.findIndex(m => /^[RL]w'?$/.test(m))
    for (let i = 1; i <= at; i++) {
      await press('Space')
      await step(String(i))
    }
    // It asks for the easiest side for this camera to see, as a movement.
    const center = (state, face) => state[faces.indexOf(face) * n * n + (n * n >> 1)]
    const face = moves[at].match(/[URFDLB]/)[0]
    const sides = new Map([...['F', 'B', 'U'].map((f, i) => [center(states[0], f), i / 2]), [center(states[at], face), 2]])
    const outer = n === 7 ? 1.5 : 1
    const picture = see(camera({ [face]: 1 }, 0), states[at + 1], face, paints, { outer })
    const coach = new BigFollow({ state: states[at], hold, move: moves[at], phase: 'turn' }, undefined, sides)
    let decision
    for (let time = 0; time <= 3500; time += 100) decision = coach.read({ at: time, full: [picture], opposite: true })
    assert.equal(decision.status, 'show')
    assert.ok(decision.tip, 'asks with a movement')
    await show(states[at + 1], face)
    await page.waitForSelector('.live-panel[data-phase=show]', { timeout: 20000 })
    assert.equal(await page.locator('.live-status').innerText(), tipWords(decision.tip))
    assert.match(await page.locator('.live-status').innerText(), /^Turned it\? .+ so I can see (?!the top\.)the (back|front|bottom|(left|right) side)\.$/)
    await page.waitForTimeout(650)
    assert.ok(page.url().endsWith('/' + at), 'only the spinning face was visible')
    assert.ok(await page.locator('.white-line .primary').evaluate(b => b.getBoundingClientRect().bottom <= innerHeight))
    const places = () => page.evaluate(() => ['.stage', '.primary'].flatMap(s => {
      const { x, y } = document.querySelector(s).getBoundingClientRect()
      return [x, y].map(Math.round)
    }))
    const before = await places()
    await show(turnBig(states[at], moves[at][0] === 'R' ? 'L' : 'R'))
    await page.waitForSelector('.live-panel[data-phase=lost]')
    assert.ok(page.url().endsWith('/' + at), 'wrong turn')
    const half = turnBig(states[at], moves[at].replace("'", '') + '2')
    await show(half)
    await page.waitForSelector('.live-panel[data-phase=slip]')
    const [, fix] = (await page.locator('.live-status').innerText()).match(/^That was a half turn\. Turn the .+ two layers once \((.+)\)\.$/)
    assert.equal(turnBig(half, fix), states[at + 1], 'the hint leads to the turn we asked for')
    // The cube shows the way back, and nothing has moved.
    assert.match(await page.locator('.words').innerText(), /half turn/)
    assert.deepEqual(await places(), before)
    assert.ok(await page.locator('.white-line .primary').evaluate(b => b.getBoundingClientRect().bottom <= innerHeight))
    assert.ok(page.url().endsWith('/' + at), 'a guess never moves the lesson')
    await show(states[at + 1], 'U', 1)
    // Then the start, and from the last turn of the whole cube to the end. FULL=1 plays it all.
    const lastGrip = steps.findLastIndex(s => s.goal === 'grip')
    let far = false, seen = 2 // the first hold and that turn
    for (let i = at + 1; i < moves.length;) {
      await step(String(i))
      // On a Find screen Live waits for what comes after it.
      const k = steps[i].goal === 'find' ? i + 1 : i
      const state = states[k]
      seen++
      // After a few turns from one side only, look from across to the end.
      far ||= i > at + 6 && steps[k].goal !== 'grip'
      if (far) {
        if (!process.env.FULL && i > at + 12 && i < lastGrip - 1) {
          await page.evaluate(() => window.picture.getContext('2d').clearRect(0, 0, 480, 480))
          await page.waitForTimeout(300) // no picture of the last turn is still on its way
          while (i < lastGrip - 1) {
            await press('Space')
            await step(String(++i))
          }
          seen--
          continue
        }
        if (k === moves.length - 1) break
        await real(states[k + 1])
        i = k + 1
        continue
      }
      if (steps[k].goal === 'grip') {
        // The old top or front must not count as the new one.
        await show(state, 'F')
        await page.waitForTimeout(400)
        assert.ok(page.url().endsWith('/' + i), 'the cube has not been turned over yet')
        await show(states[k + 1], 'F')
        i = k + 1
        continue
      }
      const { show: color } = new BigFollow({ state, hold, move: moves[k], phase: 'turn' }).prompt()
      // More than half of the layers carry the middles along.
      const face = [...faces].find((_, j) => states[k + 1][j * n * n + (n * n >> 1)] === color)
      assert.ok(face, `no visible side for turn ${k}`)
      await show(states[k + 1], face)
      i = k + 1
    }
    const replay = async file => {
      const result = execFileSync(process.execPath, ['scripts/replay-learn-big-live.mjs', await file.path()], { encoding: 'utf8' })
      assert.match(result, /differences: 0/)
    }
    const download = page.waitForEvent('download')
    await click('learn-log')
    await replay(await download)
    // The end turns the camera off, and that saves the recording.
    const movie = page.waitForEvent('download', file => /\.(webm|mp4)$/.test(file.suggestedFilename()))
    const notes = page.waitForEvent('download', file => file.suggestedFilename().endsWith('.json'))
    await real(states.at(-1))
    await step('centers')
    assert.equal(await page.locator('.live-panel').count(), 0)
    assert.ok((await readFile(await (await movie).path())).length > 0)
    const file = await notes
    await replay(file)
    const log = JSON.parse(await readFile(await file.path(), 'utf8'))
    assert.equal(log.log.n, n)
    // The tracker of the cube in their hands may see a hold before the reader of the sides does.
    const followed = log.log.frames.filter(f => f.decision.advance).length, held = log.events.filter(e => e.held && !e.screen).length
    console.log({ n, seen, followed, held })
    assert.equal(followed + held, seen)
    assert.ok(log.log.frames.some(f => f.decision.status === 'lost' && f.full.length === 1))
    await click('line-review')
    await step('review')
    await page.goto(server.resolvedUrls.local[0] + `#learn/${n}x${n}/${hold}/${start}/v5/hold`)
    await show(states[0], 'F', 2)
    // Live was on for this cube, so it starts again.
    await page.waitForSelector('.live-panel')
    if (n === 7) {
      await press('Space')
      await step('0')
      await show(states[2], moves[1].includes('U') ? 'F' : 'U') // a side that can tell
      await step('2') // past Find and the turn after it
      await show(states[0], 'F', 2)
      for (const name of ['1', '0', 'hold']) {
        await press('ArrowLeft')
        await step(name)
      }
    }
    await page.goto(server.resolvedUrls.local[0] + `#learn/${n}x${n}/${hold}/${start}/v5/${moves.length - 3}`)
    await page.waitForSelector('.live-panel')
    for (const name of [moves.length - 2, moves.length - 1, 'centers']) {
      await press('Space')
      await step(String(name))
    }
    await page.goBack()
    await step(String(moves.length - 1))
    await page.waitForSelector('.live-panel')
    await page.goForward()
    await step('centers')
    await page.waitForSelector('[data-action=line-review]') // the address changes before the screen
    for (let i = moves.length - 1; i > moves.length - 5; i--) {
      await press('ArrowLeft')
      await step(String(i))
    }
    // Back on a turn that is done: Live says so and waits. A camera that has just
    // started still delivers pictures of the cube before that turn: let them pass.
    const passed = async () => {
      await page.waitForFunction(() => document.querySelector('.live-feed video')?.currentTime > 0)
      await page.waitForTimeout(1500)
    }
    const again = steps.findIndex(s => s.goal !== 'find' && s.goal !== 'grip')
    await page.goto(server.resolvedUrls.local[0] + `#learn/${n}x${n}/${hold}/${start}/v5/${again + 1}`)
    await page.waitForSelector('.live-panel')
    await real(states[again + 1])
    await passed()
    await press('ArrowLeft')
    await step(String(again))
    await page.waitForSelector('.live-panel[data-phase=back]')
    await page.waitForTimeout(700)
    await step(String(again))
    assert.match(await page.locator('.dock .primary').innerText(), /go on/i)
    assert.ok(await page.locator('.dock .primary').evaluate(b => b.getBoundingClientRect().bottom <= innerHeight))
    await press('Space')
    await step(String(again + 1))
    // The same for a turn of the whole cube.
    const grip = steps.findIndex(s => s.goal === 'grip')
    await page.goto(server.resolvedUrls.local[0] + `#learn/${n}x${n}/${hold}/${start}/v5/${grip + 1}`)
    await page.waitForSelector('.live-panel')
    await real(states[grip + 1])
    await passed()
    await press('ArrowLeft')
    await page.waitForSelector('.live-panel[data-phase=back]')
    await page.waitForTimeout(2500) // the tracker of the cube in their hands is slower
    await step(String(grip))
    assert.match(await page.locator('.live-status').innerText(), /already hold it/)
    await press('Space')
    await step(String(grip + 1))
    await page.goto(server.resolvedUrls.local[0] + `#learn/${n}x${n}/${hold}/${start}/v5/hold`)
    await step('hold')
    await page.waitForSelector('.live-panel')
    await click('learn-rescan')
    await page.waitForSelector('.big-scan')
    await click('cancel')
    await step('hold')
    await page.waitForSelector('.white-line')
  })
}

test('single inner slices give a physical direction in both languages', async () => {
  // The center planner now uses only wide and outer turns. Exercise the
  // shared instruction directly for the single slices used by the solver.
  await page.goto(server.resolvedUrls.local[0] + '#7x7/solver')
  const title = () => page.evaluate(async () => (await import('/src/lessons.ts')).instruction('3R'))
  await page.locator('#language').selectOption('en')
  assert.equal(await title(), 'Turn the third layer from the right up.')
  await page.locator('#language').selectOption('de')
  assert.equal(await title(), 'Dreh die dritte Ebene von rechts nach oben.')
})
