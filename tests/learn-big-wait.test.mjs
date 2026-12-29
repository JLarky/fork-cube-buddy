import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { createServer, runnerImport } from 'vite'

// Waiting for the plan of a 7x7, and coming back to a lesson, saved or not.
const { centers, PLAN } = (await runnerImport('./src/learn/centers.ts', { configFile: false })).module
const { turnBig } = (await runnerImport('./src/big-moves.ts', { configFile: false })).module
const solved = [...'URFDLB'].map(f => f.repeat(49)).join('')
const cube = moves => turnBig(solved, ...moves.split(' ').filter(Boolean))
const fixture = (await readFile(new URL('./fixtures/big/7/state.txt', import.meta.url), 'utf8')).trim()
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

// `saved` is the last lesson, `slow` makes every urgent slice of a plan wait this long.
async function open(hash, { saved, slow = 0, broken = false, quickIdle = false } = {}) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'en-US' })
  page.setDefaultTimeout(20000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  // A planner that fails on request.
  await page.route('**/src/learn/centers.ts*', async route => {
    const answer = await route.fetch(), text = await answer.text()
    const body = text.replace(/function\* plan\(start, n\) \{/, "$& if (window.broken) throw Error('no plan');")
    assert.notEqual(body, text)
    await route.fulfill({ response: answer, body })
  })
  await page.addInitScript(({ saved, slow, broken, quickIdle }) => {
    if (saved && !sessionStorage.once) localStorage.learn7 = JSON.stringify(saved)
    sessionStorage.once = '1'
    window.broken = broken
    window.slow = slow
    const later = window.setTimeout
    window.setTimeout = (run, ms, ...rest) => later(run, ms === 0 ? window.slow : ms, ...rest)
    if (quickIdle) window.requestIdleCallback = run => later(run, 0)
  }, { saved, slow, broken, quickIdle })
  await page.goto(url + hash)
  return {
    page, errors,
    press: key => page.keyboard.press(key),
    click: action => page.locator(`[data-action="${action}"]`).first().click(),
    at: end => page.waitForFunction(end => location.hash.endsWith(end), end),
    label: action => page.locator(`[data-action="${action}"]`).first().innerText(),
  }
}
const lesson = (start, step, version = PLAN) => `${centers(start, 7).hold}/${start}/${version}/${step}`

test('Continue opens the lesson with one press, even if the plan was nearly there', async () => {
  const { page, press, at, errors } = await open('#learn/7x7', { saved: { path: lesson(fixture, 3) }, slow: 4000, quickIdle: true })
  await page.waitForSelector('[data-action=learn-cube]')
  await press('Space')
  assert.match(await page.locator('[data-action=learn-cube]').innerText(), /planning/i)
  await at(`${fixture}/${PLAN}/3`)
  await page.waitForSelector('.white-line')
  assert.deepEqual(errors, [])
  await page.close()
})

test('a pending Continue survives a language change and ends on leaving the page', async () => {
  const options = { saved: { path: lesson(fixture, 3) }, slow: 4000, quickIdle: true }
  const { page, press, at, label, errors } = await open('#learn/7x7', options)
  await page.waitForSelector('[data-action=learn-cube]')
  await press('Space')
  assert.match(await label('learn-cube'), /planning/i)
  await page.locator('#language').selectOption('de')
  assert.match(await label('learn-cube'), /plane deine Lektion/i)
  await at(`${fixture}/${PLAN}/3`)
  await page.waitForSelector('.white-line')
  assert.deepEqual(errors, [])
  await page.close()

  const leaving = await open('#learn/7x7', options)
  await leaving.page.waitForSelector('[data-action=learn-cube]')
  await leaving.press('Space')
  assert.match(await leaving.label('learn-cube'), /planning/i)
  await leaving.press('ArrowLeft')
  await leaving.page.waitForSelector('.welcome')
  await leaving.page.waitForFunction(async state => {
    const { planned } = await import('/src/learn/centers.ts')
    return planned(state, 7)
  }, fixture)
  // Let the pending click's scheduled slice run too.
  await leaving.page.waitForTimeout(options.slow + 250)
  assert.equal(await leaving.page.locator('.welcome').count(), 1)
  assert.deepEqual(leaving.errors, [])
  await leaving.page.close()
})

test('only the button that was pressed says that the lesson is being planned', async () => {
  const { page, click, press, at, label, errors } = await open('#7x7/solver', { slow: 60 })
  await click('manual')
  await page.waitForSelector('.big-review .primary')
  const main = page.locator('.big-review .primary'), before = await main.innerText()
  await click('big-learn')
  assert.match(await label('big-learn'), /planning/i)
  assert.equal(await main.innerText(), before)
  await at('/hold')
  await page.waitForSelector('.white-line')
  assert.deepEqual(errors, [])
  await page.close()
  // Without a page behind it, Left leaves the waiting screen.
  const link = await open('#learn/7x7/' + lesson(fixture, 'hold'), { slow: 5000 })
  await link.page.waitForSelector('.planning')
  await link.press('ArrowLeft')
  await link.page.waitForSelector('.welcome')
  await link.page.close()
})

test('back to the lesson before a new plan, after a reload: the page goes on while it is planned', async () => {
  const now = turnBig(fixture, 'U', 'Rw', 'F')
  const { page, press, at, label, errors } = await open('#learn/7x7/' + lesson(now, 'hold'), {
    saved: { path: lesson(now, 'hold'), previous: [{ start: fixture, index: 70 }] }, slow: 20 })
  await page.waitForSelector('.white-line')
  const spent = await page.evaluate(() => {
    const from = performance.now()
    document.querySelector('[data-action=line-back]').click()
    return performance.now() - from
  })
  assert.ok(spent < 300, spent + ' ms')
  assert.match(await label('line-back'), /planning/i)
  await press('ArrowLeft') // once more changes nothing
  await at(`${fixture}/${PLAN}/70`)
  await press('ArrowLeft')
  await at('/69')
  assert.deepEqual(errors, [])
  await page.close()
  // Going on instead is stronger than the plan that comes later.
  const other = await open('#learn/7x7/' + lesson(now, 'hold'), { saved: { path: lesson(now, 'hold'), previous: [{ start: fixture, index: 70 }] }, slow: 20 })
  await other.page.waitForSelector('.white-line')
  await other.press('ArrowLeft')
  await other.press('Space')
  await other.at(`${now}/${PLAN}/0`)
  await other.page.waitForTimeout(4000)
  await other.at(`${now}/${PLAN}/0`)
  await other.press('ArrowLeft')
  await other.press('ArrowLeft')
  await other.at(`${fixture}/${PLAN}/70`)
  await other.page.close()
})

test('steps of another version are not used for the lesson before, either', async () => {
  const [now, earlier] = [cube("z' Rw U Rw' z"), cube("z' Rw U2 Rw' z")]
  const { page, press, at, errors } = await open('#learn/7x7', { saved: { path: lesson(now, 7, 'v4'), previous: [{ start: earlier, index: 2 }] } })
  await page.waitForSelector('[data-action=learn-cube]')
  await press('Space')
  await at(`${now}/${PLAN}/hold`)
  await page.waitForSelector('.white-line')
  await press('ArrowLeft')
  await at(`${earlier}/${PLAN}/hold`)
  assert.deepEqual(errors, [])
  await page.close()
})

test('if planning fails, the page says so and tries again', async () => {
  const link = await open('#learn/7x7/' + lesson(fixture, 5), { broken: true })
  await link.page.getByText('I couldn’t plan this lesson.').waitFor()
  await link.page.evaluate(() => { window.broken = false })
  await link.press('Space')
  await link.page.waitForSelector('.white-line')
  await link.at('/5')
  assert.deepEqual([...new Set(link.errors)], ['no plan'])
  await link.page.close()
  const start = await open('#learn/7x7', { saved: { path: lesson(fixture, 5) }, broken: true })
  await start.page.waitForSelector('[data-action=learn-cube]')
  await start.press('Space')
  await start.page.getByText('Try again').waitFor()
  await start.page.evaluate(() => { window.broken = false })
  await start.press('Space')
  await start.at('/5')
  await start.page.close()
})

test('Continue names the center that a saved hold is for', async () => {
  const plan = centers(fixture, 7), upright = s => { // white up and green in front, as they are saved
    for (const a of ['', 'x', 'x2', "x'", 'z', "z'"]) for (const b of ['', 'y', 'y2', "y'"]) {
      const state = turnBig(s, ...[a, b].filter(Boolean))
      if (state[24] === 'U' && state[2 * 49 + 24] === 'F') return state
    }
  }
  const later = (kind) => upright(plan.states[plan.steps.findIndex(kind)])
  for (const [start, name] of [
    [fixture, /white center/i],
    [later(s => s.center === 'D'), /yellow center/i],
    [later(s => s.partner), /last two centers/i],
    [solved, /all centers done/i],
  ]) {
    const { page, errors } = await open('#learn/7x7', { saved: { path: lesson(start, 'hold') } })
    await page.getByText(name).waitFor()
    assert.deepEqual(errors, [])
    await page.close()
  }
})
