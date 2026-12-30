// How shuffles, big solves and lessons go on: turns that repeat, one main
// button in one place, keys, screens that pass by themselves, and Live.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { createServer, runnerImport } from 'vite'

const { centers } = (await runnerImport('./src/learn/centers.ts', { configFile: false })).module
const fixture = async (n) => (await readFile(new URL(`./fixtures/big/${n}/state.txt`, import.meta.url), 'utf8')).trim()
const five = await fixture(5), seven = await fixture(7)
const three = 'URRFULRLRBDFDRRBUFUUDLFBDRLLFURDBLFRFDBFLBBDFDULBBLUUD'
const learn3 = `#learn/cube/UF/${three}/-/yellow`
const learnBig = (n, state, step) => `#learn/${n}x${n}/${centers(state, n).hold}/${state}/v5/${step}`
const colors = { U: '#f8f8f4', R: '#d02838', F: '#08a868', D: '#ffd800', L: '#ff7a10', B: '#1868e0' }
let server, browser, url
const errors = []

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
  assert.deepEqual(errors, [])
})

// The camera sees the sides of `cube.state` one after another, or nothing.
async function open(hash, { viewport = { width: 1280, height: 800 }, denied = false, clock = false } = {}) {
  const page = await browser.newPage({ viewport, locale: 'en-US' })
  page.setDefaultTimeout(9000)
  page.on('pageerror', (e) => errors.push(e))
  await page.addInitScript(({ colors, denied }) => {
    localStorage['cameraCheck:user'] = '1'
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 480
    const pen = canvas.getContext('2d')
    window.tracks = []
    let tick = 0
    const draw = (state, k) => {
      pen.fillStyle = '#888'
      pen.fillRect(0, 0, 480, 480)
      if (!state) return
      const n = Math.sqrt(state.length / 6), outer = n > 3 ? 1.25 : 1, unit = 320 / (n - 2 + 2 * outer)
      const edge = (i) => 80 + (i === 0 ? 0 : i === n ? 320 : (outer + i - 1) * unit)
      pen.fillStyle = '#151515'
      pen.fillRect(75, 75, 330, 330)
      for (let i = 0; i < n * n; i++) {
        const x = i % n, y = Math.floor(i / n)
        pen.fillStyle = colors[state[k * n * n + i]]
        pen.beginPath()
        pen.roundRect(edge(x) + 3, edge(y) + 3, edge(x + 1) - edge(x) - 6, edge(y + 1) - edge(y) - 6, 5)
        pen.fill()
      }
    }
    setInterval(() => draw(window.cube, Math.floor(tick++ / 14) % 6), 45)
    window.photoOf = (state, k) => {
      draw(state, k)
      return canvas.toDataURL().split(',')[1]
    }
    navigator.mediaDevices.enumerateDevices = async () => []
    navigator.mediaDevices.getUserMedia = async () => {
      if (denied) throw new DOMException('Denied', 'NotAllowedError')
      const stream = canvas.captureStream(20)
      window.tracks.push(...stream.getVideoTracks())
      return stream
    }
  }, { colors, denied })
  if (clock) await page.clock.install({ time: 1e12 })
  await page.goto(url + hash)
  await page.waitForFunction(() => document.querySelector('main')?.children.length)
  const button = (action) => page.locator(`[data-action="${action}"]`).first()
  return Object.assign(page, {
    button,
    tap: (action) => button(action).click(),
    heading: () => page.locator('main h2').first().innerText(),
    hash: () => page.evaluate(() => location.hash),
    live: async (on) => {
      if (on) await page.waitForSelector('.live-panel')
      else assert.equal(await page.locator('.live-panel').count(), 0)
      await page.waitForFunction((on) => window.tracks.filter((t) => t.readyState === 'live').length === on, +on)
    },
  })
}
const scan = async (page, state) => {
  await page.evaluate((state) => (window.cube = state), state)
  await page.tap('scan')
  await page.waitForSelector('.review, .big-review', { timeout: 60000 })
}
const hide = (page, hidden) => page.evaluate((hidden) => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
  document.dispatchEvent(new Event('visibilitychange'))
}, hidden)

test('turns of a layer and of the whole cube repeat by themselves', async () => {
  // `cycle` is from one start to the next, `moving` a time within the turn.
  for (const [name, hash, cycle, moving] of [
    ['3x3 whole cube', learn3, 6300, 2100],
    ['5x5 whole cube', learnBig(5, five, 'hold'), 6300, 2100],
    ['5x5 layers', learnBig(5, five, 1), centers(five, 5).moves[1].endsWith('2') ? 3700 : 3050, 1500],
  ]) {
    const page = await open(hash, { clock: true })
    await page.waitForSelector('#model canvas')
    await page.clock.pauseAt(1e12 + 60000)
    // Draw this screen afresh, with the clock in our hands.
    await page.locator('#language').selectOption('de')
    await page.locator('#language').selectOption('en')
    const look = async () => {
      await page.waitForTimeout(150) // the browser paints in its own time
      return (await page.locator('.stage').screenshot()).toString('base64')
    }
    // The share of the picture that is different.
    const change = (...pictures) => page.evaluate(async (pictures) => {
      const [a, b] = await Promise.all(pictures.map(async (data) => {
        const image = Object.assign(new Image(), { src: 'data:image/png;base64,' + data })
        await image.decode()
        const pen = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }).getContext('2d')
        pen.drawImage(image, 0, 0)
        return pen.getImageData(0, 0, image.width, image.height).data
      }))
      return a.filter((v, i) => Math.abs(v - b[i]) > 24).length / a.length
    }, pictures)
    await page.clock.runFor(200)
    const rest = await look()
    for (const time of ['first', 'second', 'third']) {
      await page.clock.runFor(moving - 200)
      assert.ok(await change(rest, await look()) > 0.05, `${name} turns, ${time} time`)
      await page.clock.runFor(cycle - moving + 200)
      assert.ok(await change(rest, await look()) < 0.002, `${name} starts again, ${time} time`)
    }
    assert.equal(await page.getByText('Show me again').count(), 0)
    await page.close()
  }
})

test('an edge in its place goes on after two seconds, but not after going back', async () => {
  const page = await open(learn3)
  await page.waitForSelector('.dock')
  // "I did it!" goes on at once: many turns take less than one of them did.
  for (let i = 0; i < 60 && !/is in place/.test(await page.heading()); i++) {
    const before = await page.hash()
    await page.keyboard.press('Space')
    await page.waitForFunction((before) => location.hash !== before, before, { timeout: 400 })
  }
  const placed = await page.hash()
  assert.match(await page.heading(), /is in place/)
  await page.waitForTimeout(1200)
  assert.equal(await page.hash(), placed, 'there is time to look at it')
  await page.waitForFunction((placed) => location.hash !== placed, placed, { timeout: 2000 })
  const next = await page.hash()
  await page.keyboard.press('ArrowLeft')
  await page.waitForTimeout(100)
  assert.notEqual(await page.hash(), next)
  const back = await page.hash()
  await page.waitForTimeout(2600)
  assert.equal(await page.hash(), back, 'who goes back stays there')
  // Leaving in time stops the clock, too.
  await page.reload()
  await page.waitForSelector('.dock')
  await page.waitForTimeout(2600)
  assert.equal(await page.hash(), back)
  await page.close()
})

test('Live starts with a scanned cube, and a switch by hand stays for that cube', async () => {
  for (const [hash, state] of [['#learn', three], ['#learn/5x5', five]]) {
    const page = await open(hash)
    await scan(page, state)
    await page.locator('.primary').first().click()
    await page.live(true)
    await page.tap('learn-live')
    await page.live(false)
    await page.keyboard.press('Space')
    await page.live(false)
    await page.reload()
    await page.waitForSelector('.dock')
    await page.live(false)
    await page.tap('learn-live')
    await page.live(true)
    await page.reload()
    await page.live(true)
    // Hidden, the camera is off. Back again, Live goes on.
    await hide(page, true)
    await page.waitForFunction(() => window.tracks.every((t) => t.readyState === 'ended'))
    await hide(page, false)
    await page.live(true)
    await page.goto(url + '#speed')
    await page.waitForSelector('main h2')
    await page.live(false)
    await page.close()
  }
})

test('one choice for Live goes from the scan through the shuffle to the lesson', async () => {
  const page = await open('#5x5/solver')
  await scan(page, five)
  await page.tap('shuffle')
  await page.live(true)
  for (let i = 0; i < 80 && !(await page.locator('[data-action=learn-mixed]').count()); i++) await page.keyboard.press('Space')
  assert.equal(await page.heading(), 'Shuffled!')
  await page.live(false)
  await page.tap('learn-mixed')
  await page.live(true)
  await page.close()
})

test('Live stays off for entered, random, linked and photographed cubes', async () => {
  const page = await open('#learn')
  await page.tap('manual')
  await page.tap('randomize')
  await page.locator('.review .primary').click()
  await page.waitForSelector('.dock')
  await page.live(false)
  await page.goto(url + learn3)
  await page.waitForSelector('.dock')
  await page.live(false)
  await page.goto(url + learnBig(7, seven, 'hold'))
  await page.waitForSelector('.white-line')
  await page.live(false)
  await page.goto(url + '#7x7/solver')
  await page.tap('manual')
  await page.tap('shuffle')
  await page.waitForSelector('.dock')
  await page.live(false)
  for (const [hash, state] of [['#learn', three], ['#learn/5x5', five]]) {
    await page.goto(url + hash)
    await page.tap('scan')
    const files = []
    for (let k = 0; k < 6; k++)
      files.push({ name: k + '.png', mimeType: 'image/png', buffer: Buffer.from(await page.evaluate(([s, k]) => window.photoOf(s, k), [state, k]), 'base64') })
    await page.locator('#photo').setInputFiles(files)
    await page.waitForSelector('.review, .big-review', { timeout: 30000 })
    await page.locator('.primary').first().click()
    await page.waitForSelector('.dock')
    await page.live(false)
  }
  await page.close()
})

test('a refused camera says so, and the lesson goes on by hand', async () => {
  for (const [hash, place, state] of [[learn3, 'learn', three], [learnBig(5, five, 'hold'), 'learn5', five]]) {
    const page = await open('', { denied: true })
    await page.evaluate(([key, state]) => (localStorage['live:' + key] = state), [place, state])
    await page.goto(url + hash)
    await page.waitForSelector('.live-panel')
    await page.waitForFunction((key) => !localStorage['live:' + key], place)
    const before = await page.hash()
    await page.keyboard.press('Space')
    await page.waitForFunction((before) => location.hash !== before, before)
    await page.reload()
    await page.waitForSelector('.dock')
    await page.live(false)
    await page.close()
  }
})

for (const viewport of [{ width: 1280, height: 800 }, { width: 1440, height: 900 }, { width: 390, height: 844 }])
  for (const live of [false, true])
    test(`the main button keeps one place at ${viewport.width}x${viewport.height}${live ? ' with Live' : ''}`, async (t) => {
      const page = await open('', { viewport })
      t.after(() => page.close())
      if (live) await page.evaluate((saved) => Object.assign(localStorage, saved), { 'live:learn': three, 'live:learn5': five, 'live:learn7': seven })
      const places = new Set(), names = new Set()
      const check = async (name) => {
        const { place, label, under, last } = await page.evaluate(() => {
          const dock = document.querySelector('.dock').getBoundingClientRect()
          const button = document.querySelector('.dock .primary'), { x, y, width, height } = button.getBoundingClientRect()
          const others = [...document.querySelectorAll('main section *')].filter((e) => !e.closest('.dock, dialog') && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden')
          const box = (e) => e.getBoundingClientRect()
          // Links and buttons are never partly under it, and the end of the page can always be read above it.
          const under = others.filter((e) => e.matches('button, a, select') && box(e).bottom > dock.top + 1 && box(e).top < dock.bottom).map((e) => e.dataset.action)
          scrollTo(0, 1e6)
          const last = Math.max(...others.filter((e) => e.matches('button, a, p, h2, small, canvas, figcaption') && !e.closest('#model')).map((e) => box(e).bottom)) - dock.top
          scrollTo(0, 0)
          return { place: [x, y, width, height].map(Math.round).join(), label: button.innerText.trim().toLowerCase(), under, last }
        })
        places.add(place)
        names.add(label)
        assert.deepEqual(under, [], name)
        assert.ok(last <= 1, `${name}: ${last}px of the page stay under the button`)
        assert.equal(await page.locator('.dock').count(), 1)
      }
      await page.goto(url + learn3)
      await page.reload()
      await page.waitForSelector('.dock')
      for (let i = 0; i < 45; i++) {
        await check(`3x3 screen ${i}`)
        // Live needs the room for the hold, but not on the turns.
        if (/^(I did it!|Turned back)/i.test(await page.locator('.dock .primary').innerText()))
          assert.ok(await page.locator('.small-views figure:visible').count(), `3x3 screen ${i} has its small views`)
        await page.keyboard.press('Space')
        await page.waitForTimeout(60)
      }
      for (const [n, state] of [[5, five], [7, seven]]) {
        const { moves } = centers(state, n)
        for (const step of ['hold', 0, 1, moves.length - 1, 'centers']) {
          await page.goto(url + learnBig(n, state, step))
          await page.waitForSelector('.white-line')
          await check(`${n}x${n} ${step}`)
          if (await page.locator('.getting-set-up').count())
            assert.ok(await page.locator('.setup-hold canvas').isVisible(), 'the setup shows the camera hold')
          else assert.ok(await page.locator('.line-top').isVisible(), 'the top stays visible on lesson steps')
          const covered = await page.evaluate(() => {
            const [a, b] = ['.hands', '.line-top'].map((s) => document.querySelector(s)?.getBoundingClientRect())
            return !!a && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
          })
          assert.equal(covered, false, `${n}x${n} ${step}: the cube in their hands covers the top`)
        }
      }
      await page.goto(url + '#7x7/solver')
      await page.tap('manual')
      await page.tap('shuffle')
      await page.waitForSelector('.dock')
      if (live) await page.tap('live')
      await check('7x7 shuffle, hold')
      await page.keyboard.press('Space')
      await page.waitForSelector('.turn-letters')
      await check('7x7 shuffle, turn')
      for (let i = 0; i < 80 && !(await page.locator('[data-action=learn-mixed]').count()); i++) await page.keyboard.press('Space')
      await check('7x7 shuffled')
      await page.goto(url + '#')
      await page.tap('size-3')
      await page.waitForFunction(() => localStorage.size === '3' && !location.hash.includes('7x7'))
      // A shuffle of the 3x3, with the state after U.
      const solved = [...'URFDLB'].map((f) => f.repeat(9)).join('')
      const target = await page.evaluate(async (solved) => (await import('/src/big-moves.ts')).turnBig(solved, 'U'), solved)
      await page.evaluate((progress) => Object.assign(localStorage, { size: 3, progress: JSON.stringify(progress) }), { start: solved, practice: false, index: 0, route: { moves: 'U', target, shuffle: true } })
      await page.reload()
      await page.tap('resume')
      await page.waitForSelector('.dock')
      if (live) await page.tap('live')
      for (const name of ['hold', 'turn', 'mixed']) {
        await check(`3x3 shuffle, ${name}`)
        await page.keyboard.press('Space')
        await page.waitForTimeout(100)
      }
      assert.equal(places.size, 1, [...places].join(' | '))
      for (const name of ['ready', 'i did it!']) assert.ok(names.has(name), name)
      for (const name of names) assert.doesNotMatch(name, /in front|on top|i’m ready/)
    })

test('Space and the arrows go through the pages of the lesson, and painting keeps them', async () => {
  const page = await open('#learn')
  const press = (key) => page.keyboard.press(key)
  const focused = () => page.evaluate(() => document.activeElement.dataset?.action)
  await page.evaluate(() => addEventListener('click', (e) => (window.last = e.target.closest('[data-action]')?.dataset.action), true))
  await press('Space')
  await page.waitForSelector('[data-action=take]')
  for (const key of ['Space', 'ArrowRight']) {
    await page.evaluate(() => (window.last = ''))
    await press(key)
    assert.equal(await page.evaluate(() => window.last), 'take')
  }
  await press('ArrowLeft')
  await page.waitForSelector('.hero')
  // The editor waits until this side is painted.
  await page.tap('manual')
  await press('Space')
  await page.button('square-0').waitFor()
  await page.button('square-1').focus()
  await press('Space')
  assert.equal(await focused(), 'square-1')
  await press('ArrowRight')
  await page.button('square-1').waitFor()
  assert.equal(await focused(), 'square-1')
  await page.tap('fill')
  const middle = () => page.button('square-4').getAttribute('style')
  const front = await middle()
  await press('Space')
  assert.notEqual(await middle(), front, 'the next side')
  await press('ArrowLeft')
  assert.equal(await middle(), front)
  await press('ArrowLeft')
  await page.waitForSelector('.hero')
  await page.tap('manual')
  await page.tap('randomize')
  await page.waitForSelector('.review')
  await press('ArrowRight')
  await page.waitForSelector('.dock')
  await press('ArrowLeft')
  await page.waitForSelector('.hero')
  // A big cube's start page, scanner and colors.
  await page.goto(url + '#learn/5x5')
  await page.waitForSelector('.hero')
  await press('ArrowRight')
  await page.waitForSelector('.big-scan')
  await press('ArrowLeft')
  await page.waitForSelector('.hero')
  await page.tap('manual')
  await page.tap('big-edit-F')
  await page.button('big-cell-0').focus()
  await press('Space')
  await press('Space')
  assert.equal(await focused(), 'big-cell-0')
  await page.close()
})

test('arrows show a half turn with two heads that face us, a quarter turn with one', async () => {
  const page = await open('')
  const seen = await page.evaluate(async () => {
    const { Cube } = await import('/src/cube.ts')
    const box = document.createElement('div')
    box.style.cssText = 'position:fixed;inset:0;width:300px;height:300px'
    document.body.append(box)
    const cube = new Cube(box)
    // How far each head's middle looks our way: 1 is straight at us, 0 is from the side.
    const heads = (arrow) => {
      const mesh = arrow.children[1], at = mesh.geometry.attributes.position, V = cube.camera.position.constructor
      arrow.updateWorldMatrix(true, true)
      const count = (at.count / 2 - 25) / 9
      return Array.from({ length: count }, (_, k) => {
        const i = 2 * (25 + 9 * k + 3)
        const middle = new V().fromBufferAttribute(at, i).add(new V().fromBufferAttribute(at, i + 1)).multiplyScalar(0.5)
        const flat = arrow === cube.wholes[2] // drawn in the plane of the turn
        const out = flat ? new V(0, 1, 0) : middle.clone().setY(0).normalize()
        const here = mesh.localToWorld(middle.clone()), there = mesh.localToWorld(middle.clone().add(out))
        return Math.abs(there.sub(here).normalize().dot(cube.camera.position.clone().sub(here).normalize()))
      })
    }
    // Does an arrow around the cube end before the cube does, on the left and on the right?
    const inside = (arrow) => {
      const mesh = arrow.children[0], at = mesh.geometry.attributes.position, V = cube.camera.position.constructor
      cube.air.updateWorldMatrix(true, true)
      cube.camera.updateMatrixWorld()
      const across = (object, points) => points.map((p) => object.localToWorld(p).project(cube.camera).x)
      const band = across(mesh, Array.from({ length: at.count }, (_, i) => new V().fromBufferAttribute(at, i)))
      const box = across(cube.air, [-1.5, 1.5].flatMap((x) => [-1.5, 1.5].flatMap((y) => [-1.5, 1.5].map((z) => new V(x, y, z)))))
      return Math.min(...band) > Math.min(...box) && Math.max(...band) < Math.max(...box)
    }
    const result = { whole: {}, turns: {} }
    for (const n of [3, 7]) {
      const state = [...'URFDLB'].map((f) => f.repeat(n * n)).join('')
      const opposite = { U: 'D', D: 'U', L: 'R', R: 'L', F: 'B', B: 'F' }
      for (const top of 'URFDLB') for (const front of 'URFDLB') {
        if (top === front || opposite[top] === front || top + front === 'UF') continue
        cube.show(state, { orientation: top + front, carry: 'UF', steady: true, heads: true })
        const { from, turns } = cube.carried, end = from.clone()
        result.whole[n + top + front] = {
          legs: turns.map(({ axis, quarters }) => {
            end.premultiply(end.clone().setFromAxisAngle(axis, (quarters * Math.PI) / 2))
            cube.orient(0, 0)
            cube.aimWhole({ axis, quarters })
            return { quarters, heads: heads(cube.whole), inside: quarters === 1 && axis.y ? inside(cube.whole) : undefined }
          }),
          arrives: end.angleTo(cube.orientation) < 0.01,
        }
      }
      for (const face of 'URFDLB') for (const end of ['', "'", '2']) {
        cube.show(state, { orientation: 'UF', move: face + end, steady: true, heads: true })
        result.turns[n + face + end] = heads(cube.guide)
      }
    }
    return result
  })
  assert.equal(Object.keys(seen.whole).length, 46)
  for (const [name, { legs, arrives }] of Object.entries(seen.whole)) {
    assert.ok(arrives, `${name} ends in the right hold`)
    // Turning it over takes one turn, whichever side comes to the front.
    assert.equal(legs.length, name[1] === 'D' ? 1 : legs.length)
    assert.ok(legs.length === 1 || legs.length === 2)
    for (const { quarters, heads, inside } of legs) {
      assert.notEqual(inside, false, `${name}: the arrow stays inside the cube`)
      assert.equal(heads.length, quarters, name)
      if (quarters === 2) assert.ok(Math.min(...heads) > 0.3, `${name}: ${heads}`)
    }
  }
  for (const [name, heads] of Object.entries(seen.turns)) {
    assert.equal(heads.length, name.endsWith('2') ? 2 : 1, name)
    assert.ok(Math.min(...heads) > 0.3, `${name}: ${heads}`)
  }
  await page.close()
})

test('the first turn of the whole cube goes straight to the front that the first turns need', async (t) => {
  const states = { // cubes that start with each front
    green: 'FLRFUBLDFLLUBRLBURBBURFRBRRLFDUDFFLBRDUBLDLRDFDDFBUUUD',
    red: 'DDFRUBLDFULDRRULRUUFRLFBBDDUBFFDFDLRBUFULDBLLRRLBBFBUR',
    blue: 'BBDBUDURBRFBLRFLFUFUULFUDFDFRFBDLFBBLULRLDRRRRDDUBDLLU',
    orange: 'DULFUFLBRFDBDRFRULUUUBFRRBDURBLDLBFDFUFBLLLDBDRRRBDFLU',
  }
  const hold = { green: 'DF', red: 'DR', blue: 'DB', orange: 'DL' }
  for (const [front, state] of Object.entries(states)) {
    const page = await open('#two')
    t.after(() => page.close())
    // As after a scan: the lesson makes its own address for a new cube.
    const path = await page.evaluate(async (state) => {
      const [{ createEngine }, { learnCube }] = await Promise.all([import('/src/engine.ts'), import('/src/learn/learn.ts')])
      return learnCube(await createEngine(), state)
    }, state)
    await page.goto(url + '?new#learn/' + path)
    await page.waitForSelector('#model canvas')
    const flat = async () => (await page.heading()).replace(/\s+/g, ' ').toLowerCase()
    assert.equal(await flat(), `turn your whole cube so yellow is on top and ${front} is in front`)
    await page.keyboard.press('Space')
    await page.waitForFunction((hold) => location.hash.includes(`/${hold}/`), hold[front])
    assert.equal(await flat(), `yellow on top, ${front} in front`)
    await page.reload()
    await page.waitForSelector('#model canvas')
    assert.equal(await flat(), `yellow on top, ${front} in front`)
    await page.keyboard.press('ArrowRight')
    // Then a turn of a layer, and no other turn of the whole cube.
    await page.waitForSelector('[data-action="edge-did"]')
    assert.ok((await page.hash()).includes(`/${hold[front]}/`))
    await page.keyboard.press('ArrowLeft')
    await page.waitForSelector('[data-action="hold-next"]')
    await page.keyboard.press('ArrowLeft')
    await page.waitForSelector('[data-action="hold-done"]')
    assert.ok((await page.hash()).startsWith('#learn/cube/UF/'))
    await page.close()
  }
})

test('the starting cube of a lesson is only shuffled while it is the cube in their hands', async () => {
  const page = await open('#learn')
  const review = async (offered, why) => {
    await page.waitForSelector('.review')
    assert.equal(await page.button('accept').count(), 1)
    assert.equal(await page.locator('[data-action=shuffle]').count(), offered, why)
  }
  const drafts = () => page.evaluate(() => JSON.parse(sessionStorage.learn).draft)
  try {
    await scan(page, three)
    await page.evaluate(() => (window.cube = undefined))
    await page.tap('accept')
    await page.waitForSelector('.dock')
    if (await page.locator('.live-panel').count()) await page.tap('learn-live')
    const lesson = await page.hash()
    await page.tap('learn-change')
    await review(1, 'no turn yet')
    assert.equal(await drafts(), undefined, 'only looked at')
    await page.goto(url + lesson)
    // On to the first turn, and make it.
    for (let i = 0; !await page.button('edge-did').count(); i++) {
      assert.ok(i < 8, 'a turn comes soon')
      await page.locator('.dock .primary').click()
    }
    await page.tap('edge-did')
    const turned = await page.hash()
    await page.tap('learn-change')
    await review(0, 'the cube has been turned')
    assert.equal(await drafts(), undefined, 'only looked at')
    await page.reload()
    await review(0, 'after a reload')
    // A new scan that is given up leads back to the same review.
    await page.tap('scan')
    await page.waitForSelector('[data-action=take]')
    await page.tap('cancel')
    await review(0, 'after a scan that was given up')
    // A scan shows the cube as it is now.
    await scan(page, three)
    await review(1, 'just scanned')
    assert.notEqual(turned, lesson)
  } finally {
    await page.close()
  }
})
