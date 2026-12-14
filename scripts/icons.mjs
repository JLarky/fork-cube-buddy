// Render the app icons and the README logo: node scripts/icons.mjs
// A black card with the six sticker colors trailing behind the cube, as on
// the start pages. The logo is a rounded tile, so it reads on light and dark.
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const colors = ['#f13946', '#ff8327', '#ffda32', '#09c78a', '#2784ff', '#fffdf6']
const stripes = colors.map((c, i) => `<rect x="${230 + i * 6}" y="${i * 22}" width="600" height="22" fill="${c}"/>`).join('')
const cube = `<g transform="translate(96 108) scale(5.4)" fill="none" stroke="#0f0f10" stroke-width="3.4" stroke-linejoin="round" stroke-linecap="round">
  <g transform="rotate(-8,26,27)">
    <path d="M4 15 26 3l22 12v24L26 51 4 39Z" fill="#ffce42"/>
    <path d="M4 15 26 27v24L4 39Z" fill="#5089ff"/>
    <path d="M48 15 26 27v24l22-12Z" fill="#3ad6a3"/>
    <path d="m15 9 22 12v24M37 9 15 21v24M4 27l22 12 22-12" stroke-width="2.6"/>
  </g>
</g>`
const art = (radius) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs><clipPath id="card"><rect width="512" height="512" rx="${radius}"/></clipPath></defs>
  <g clip-path="url(#card)">
    <rect width="512" height="512" fill="#0f0f10"/>
    <g transform="translate(0 228) rotate(-16 256 66)">${stripes}</g>
    ${cube}
  </g>
</svg>`

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' })
const page = await browser.newPage()
async function render(svg, size, path) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(
    `<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`,
  )
  await page.screenshot({ path: root + path, omitBackground: true })
  console.log('wrote', path)
}
try {
  for (const size of [152, 167, 180]) await render(art(0), size, `public/apple-touch-icon-${size}.png`)
  for (const size of [192, 512]) await render(art(0), size, `public/cube-${size}.png`)
  mkdirSync(root + 'artwork', { recursive: true })
  await render(art(112), 512, 'artwork/logo.png')
} finally {
  await browser.close()
}
