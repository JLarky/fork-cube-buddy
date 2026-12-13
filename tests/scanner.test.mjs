import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runnerImport } from 'vite'

const { module: tracker } = await runnerImport('./src/tracker.ts', { configFile: false })
const { module: palette } = await runnerImport('./src/palette.ts', { configFile: false })
const { Tracker, rotate } = tracker
const { scanPreview } = palette
const paints = {
  U: [240, 236, 241],
  R: [232, 46, 44],
  F: [37, 196, 114],
  D: [245, 220, 40],
  L: [235, 119, 18],
  B: [21, 139, 226],
}
const points = Array.from({ length: 9 }, (_, i) => [45 + (i % 3) * 90, 45 + Math.floor(i / 3) * 90])
function view(pattern, confidence = 1, colors = paints) {
  return { colors: [...pattern].map((c) => colors[c]), points, confidence }
}

test('a rotated face with a green-to-lime exposure shift is one side, even after a retake', () => {
  const t = new Tracker()
  const first = view('FRDBFLFFU')
  const next = view('FRDBFLFFU', 0.9, { ...paints, F: [155, 220, 50] })
  next.colors = rotate(next.colors, 1)
  t.update([first], true)
  t.update([next], true)
  assert.deepEqual(Object.keys(t.samples), ['F'])
  t.forget('F')
  assert.deepEqual(t.samples, {})
})

test('genuinely different sides can share the same stripe pattern', () => {
  const t = new Tracker()
  for (const pattern of ['UUUUUUUUU', 'BBBRRRFFF', 'RRRFFFLLL', 'DDDDDDDDD', 'FFFLLLBBB', 'LLLBBBRRR'])
    t.update([view(pattern)], true)
  assert.equal(Object.keys(t.samples).length, 6)
})

test('a weaker seventh view can displace an earlier covered center, not a real color', () => {
  const t = new Tracker()
  const fake = view('UUUUUUUUU')
  fake.colors[4] = [159, 102, 79]
  t.update([fake], true)
  for (const face of 'RFDBL') t.update([view(face.repeat(9))], true)
  t.update([view('UUUUUUUUU', 0.72)], true)
  for (const [face, color] of Object.entries(paints)) assert.deepEqual(t.samples[face], Array(9).fill(color))
})

test('failed assembly lets repeated clear readings replace a sharper fingertip', () => {
  const t = new Tracker()
  const covered = view('FFFFFFFFF')
  covered.colors[0] = [162, 102, 84]
  for (let i = 0; i < 10; i++) t.update([covered])
  const clear = view('FFFFFFFFF', 0.72)
  t.update([clear], false, true)
  assert.deepEqual(t.samples.F, covered.colors)
  for (let i = 0; i < 4; i++) t.update([clear], false, true)
  assert.deepEqual(t.samples.F, clear.colors)
})

test('thumbnail swatches group shades, flag outliers and never overwrite the scan', () => {
  const samples = Object.fromEntries(Object.keys(paints).map((f) => [f, view(f.repeat(9)).colors]))
  samples.D[0] = [174, 151, 34]
  samples.L[0] = [144, 71, 16]
  samples.R[0] = [180, 39, 193]
  const raw = structuredClone(samples)
  const preview = scanPreview(samples, Object.values(paints))
  assert.deepEqual(preview(samples.L[0]), preview(paints.L))
  assert.deepEqual(preview(samples.D[0]), preview(paints.D))
  assert.equal(preview(samples.R[0]), undefined)
  const colors = Object.values(samples).flat().map(preview).filter(Boolean).map(String)
  assert.equal(new Set(colors).size, 6)
  assert.deepEqual(samples, raw)
})
