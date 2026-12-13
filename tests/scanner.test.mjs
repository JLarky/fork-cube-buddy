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

test('solid sides in changing light cannot stand in for white and blue', () => {
  const t = new Tracker()
  for (const f of 'FRDL') t.update([view(f.repeat(9))], true)
  for (const [face, shade] of [
    ['F', [110, 229, 118]],
    ['D', [221, 216, 92]],
    ['F', [154, 245, 55]],
  ]) {
    t.update([view(face.repeat(9), 0.91, { ...paints, [face]: shade })], true)
    assert.deepEqual(Object.keys(t.samples).sort(), [...'DFLR'])
  }
  t.update([view('BBBBBBBBB', 0.82)], true)
  assert.equal(Object.keys(t.samples).length, 5)
  t.update([view('UUUUUUUUU', 0.81)], true)
  assert.deepEqual(t.samples.U[4], paints.U)
  assert.deepEqual(t.samples.B[4], paints.B)
  assert.equal(Object.keys(t.samples).length, 6)
  t.forget('D')
  assert.equal(Object.keys(t.samples).length, 5)
})

test('two solid shades sharing a physical edge are distinct', () => {
  const t = new Tracker()
  const lime = view('FFFFFFFFF', 1, { ...paints, F: [130, 212, 24] })
  lime.points = points.map(([x, y]) => [x + 270, y])
  t.update([view('FFFFFFFFF'), lime], true)
  assert.equal(Object.keys(t.samples).length, 2)
})

test('cast white and cyan blue are resolved by the full palette, not the solver position', () => {
  const warm = [230, 219, 160]
  const cyan = [50, 222, 243]
  const raw = [cyan, paints.R, paints.F, paints.D, paints.L, warm]
  const saved = structuredClone(raw)
  palette.usePalette(raw)
  assert.deepEqual(
    [...'URFDLB'].map((f) => palette.paintName(f, false)),
    ['Blue', 'Red', 'Green', 'Yellow', 'Orange', 'White'],
  )
  assert.equal(palette.paintName('U', true), 'Blau')
  assert.equal(palette.paintName('B', true), 'Weiß')
  const preview = scanPreview({ U: Array(9).fill(cyan), B: Array(9).fill(warm) }, raw)
  assert.ok(preview(cyan)[2] - preview(cyan)[1] > 45)
  assert.ok(Math.min(...preview(warm)) > 245)
  assert.deepEqual(raw, saved)
})
