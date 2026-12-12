import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runnerImport } from 'vite'

const { module: palette } = await runnerImport('./src/palette.ts', { configFile: false })
const { COLORS, displayCorrection, hex, paintName, usePalette } = palette

// Scanner dots and thumbnails have to work even without a white reference.
// Leave enough light in both colors to withstand the 3D cube's own shading.
for (const [light, yellow, orange, red, ...others] of [
  ['deep shade', [54, 43, 7], [47, 21, 4], [48, 9, 6]],
  ['mixed sun and shade', [80, 63, 12], [62, 29, 6], [222, 33, 53], [248, 246, 247], [25, 201, 88]],
  ['warm bulb', [135, 101, 16], [113, 42, 13], [126, 28, 17], [144, 130, 115]],
]) {
  test(`display keeps yellow, orange and red distinct in ${light}`, () => {
    const correct = displayCorrection([yellow, orange, red, ...others])
    const y = correct(yellow)
    const o = correct(orange)
    const r = correct(red)
    assert.ok(y[0] >= 240 && y[1] >= 210 && y[2] < 80, `yellow: ${y}`)
    assert.ok(o[0] >= 240 && o[1] >= 110 && o[1] <= 160 && o[2] < 80, `orange: ${o}`)
    assert.ok(r[0] > r[1] * 3 && o[1] - r[1] > 45, `red: ${r}, orange: ${o}`)
  })
}

test('shadow fill preserves different oranges and does not amplify near-black noise', () => {
  const shades = [[90, 33, 7], [90, 53, 7], [8, 4, 1]]
  const [orange, amber, noise] = shades.map(displayCorrection(shades))
  assert.ok(amber[1] > orange[1] + 20)
  assert.ok(Math.max(...noise) < 30)
})

test('cube paint follows the measured shades, not the solver letters, and leaves saved RGB untouched', () => {
  const raw = [[80, 63, 12], [252, 159, 179], [62, 29, 6], [252, 96, 20], [252, 138, 32], [142, 41, 254]]
  const saved = structuredClone(raw)
  usePalette(raw)
  const correct = displayCorrection(saved)
  assert.equal(COLORS.U, hex(correct(saved[0])))
  assert.equal(COLORS.F, hex(correct(saved[2])))
  assert.equal(paintName('U', false), 'Yellow')
  assert.equal(paintName('F', false), 'Orange')
  for (const [face, index] of [['R', 1], ['D', 3], ['L', 4], ['B', 5]]) {
    assert.equal(COLORS[face], hex(saved[index]))
  }
  assert.deepEqual(raw, saved)
})
