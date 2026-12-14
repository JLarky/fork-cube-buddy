// Render the app icons, the README logo and the favicon: node scripts/icons.mjs
// The sticker colors trail behind the cube, as on the start pages. Only the
// home-screen icons, which must be opaque, sit on the black card.
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const colors = ['#f13946', '#ff8327', '#ffda32', '#09c78a', '#2784ff', '#fffdf6']
const outline = 'M4 15 26 3l22 12v24L26 51 4 39Z'
// Each face is a parallelogram: an origin and two edges in the icon's 52×54 box.
const faces = [
  [[26, 3], [-22, 12], [22, 12], '#ffce42'],
  [[4, 15], [22, 12], [0, 24], '#5089ff'],
  [[26, 27], [22, -12], [0, 24], '#3ad6a3'],
]
const gap = 0.1
function stickers() {
  const out = []
  for (const [[x, y], [ax, ay], [bx, by], color] of faces)
    for (let i = 0; i < 2; i++)
      for (let j = 0; j < 2; j++) {
        const at = (u, v) => [x + ax * u + bx * v, y + ay * u + by * v].map((n) => n.toFixed(2)).join(' ')
        const [u0, u1, v0, v1] = [i / 2 + gap, (i + 1) / 2 - gap, j / 2 + gap, (j + 1) / 2 - gap]
        out.push(`<path d="M${at(u0, v0)}L${at(u1, v0)}L${at(u1, v1)}L${at(u0, v1)}Z" fill="${color}" stroke="${color}"/>`)
      }
  return out.join('')
}
// The cube, tilted like the original icon. The gaps between stickers are
// empty, so the cube reads on any background.
const cubeArt = () =>
  `<g transform="rotate(-8,26,27)" stroke-width="2" stroke-linejoin="round">${stickers()}</g>`
const place = 'translate(96 108) scale(5.4)'
const stripes = (white) =>
  colors
    .slice(0, white ? 6 : 5)
    .map((c, i) => `<rect x="${200 + i * 6}" y="${i * 22}" width="600" height="22" fill="${c}"/>`)
    .join('')
// The stripes stop a little short of the cube instead of running under it.
const art = ({ card, white = card, size = 512, height = size }) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 ${(512 - height) / 2} 512 ${height}" width="${size}" height="${(size * height) / 512}">
  <defs><mask id="clear" maskUnits="userSpaceOnUse" x="0" y="0" width="512" height="512">
    <rect width="512" height="512" fill="white"/>
    <g transform="${place} rotate(-8,26,27)"><path d="${outline}" fill="black" stroke="black" stroke-width="1" stroke-linejoin="round"/></g>
  </mask></defs>
  ${card ? '<rect width="512" height="512" fill="#0f0f10"/>' : ''}
  <g mask="url(#clear)"><g transform="translate(0 228) rotate(-16 256 66)">${stripes(white)}</g></g>
  <g transform="${place}">${cubeArt()}</g>
</svg>`
const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 52 54">
  ${cubeArt()}
</svg>
`

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' })
const page = await browser.newPage()
async function render(svg, size, path, height = size) {
  await page.setViewportSize({ width: size, height })
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block}</style>${svg}`)
  await page.screenshot({ path: root + path, omitBackground: true })
  console.log('wrote', path)
}
try {
  for (const size of [152, 167, 180]) await render(art({ card: true, size }), size, `public/apple-touch-icon-${size}.png`)
  for (const size of [192, 512]) await render(art({ card: true, size }), size, `public/cube-${size}.png`)
  mkdirSync(root + 'artwork', { recursive: true })
  await render(art({ card: false, size: 640, height: 320 }), 640, 'artwork/logo.png', 400)
  writeFileSync(root + 'public/cube.svg', favicon)
  console.log('wrote public/cube.svg')
} finally {
  await browser.close()
}
