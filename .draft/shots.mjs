import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'
import { createServer, runnerImport } from 'vite'

const outDir = '.draft'
await mkdir(outDir, { recursive: true })

const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
await server.listen()
const url = server.resolvedUrls.local[0]

const { turnBig } = (await runnerImport('./src/big-moves.ts', { configFile: false })).module

const initSeed = () => {
  let s = 42
  Math.random = () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 0x100000000
  }
}

const browser = await chromium.launch({
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--mute-audio'],
})

try {
  // Build a deterministic, well-mixed 7x7 cube state so 3Rw' and 3Rw2 show the exact same cube.
  const solved7 = [...'URFDLB'].map((f) => f.repeat(49)).join('')
  const sampleState = turnBig(
    solved7,
    '3Rw', 'Uw2', "Fw'", '3Lw', 'D', "3Bw'", 'R2', "3Uw'", 'F', "Lw'", '3Fw2', 'U',
  )

  for (const [name, move] of [
    ['7x7-3Rw-prime', "3Rw'"],
    ['7x7-3Rw2', '3Rw2'],
  ]) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, locale: 'en-US' })
    await page.addInitScript(initSeed)
    const afterState = turnBig(sampleState, move)
    const restMoves = [move, 'U', "R'", 'Fw', '2U']
    const target = turnBig(sampleState, ...restMoves)
    await page.goto(url + '#7x7/solver')
    await page.evaluate(
      ({ start, moves, target }) => {
        localStorage.progress = JSON.stringify({
          start,
          index: 0,
          practice: false,
          route: { moves, target, shuffle: true },
        })
      },
      { start: sampleState, moves: restMoves.join(' '), target },
    )
    await page.goto(url + '#7x7/solve')
    await page.waitForSelector('[data-action=play]')
    await page.keyboard.press('Space')
    await page.waitForSelector('.solve.big-turn .after-view canvas')
    // Capture cleanly within the initial 900ms rest window so the cube is at rest with the arrow visible.
    await page.waitForTimeout(260)
    await page.screenshot({ path: `${outDir}/${name}.png` })
    const title = await page.locator('.lesson-copy h2').innerText()
    const tag = await page.locator('.big-move-tag').innerText()
    console.log(`${name}.png | move=${move} | tag=${tag} | title=${title} | afterHash=${afterState.slice(0, 16)}`)
    await page.close()
  }
} finally {
  await browser.close()
  await server.close()
}
