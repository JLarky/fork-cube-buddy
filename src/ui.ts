import {
  createElement,
  Camera,
  ChevronDown,
  ChevronLeft,
  ArrowRight,
  ArrowLeft,
  ArrowUp,
  Check,
  Box,
  Globe,
  Volume2,
  VolumeX,
  Shuffle,
  Zap,
  Puzzle,
  Palette,
  ScanLine,
  SwitchCamera,
  FlipHorizontal,
  CirclePlay,
  ImagePlus,
  Undo2,
  BookOpen,
  ListOrdered,
  Lightbulb,
  RotateCcw,
  Home,
  PaintBucket,
  Trophy,
  Pencil,
  LockKeyhole,
  Pause,
} from 'lucide'
import { COLORS, hex, paintName } from './palette'
import type { CubeStyle } from './cube'
import type { RGB } from './engine'

const icons = {
  Camera,
  FlipHorizontal,
  ChevronDown,
  ChevronLeft,
  ArrowRight,
  ArrowLeft,
  ArrowUp,
  Check,
  Box,
  Globe,
  Volume2,
  VolumeX,
  Shuffle,
  Zap,
  Puzzle,
  Palette,
  ScanLine,
  SwitchCamera,
  CirclePlay,
  ImagePlus,
  Undo2,
  BookOpen,
  ListOrdered,
  Lightbulb,
  RotateCcw,
  Home,
  PaintBucket,
  Trophy,
  Pencil,
  LockKeyhole,
  Pause,
}
export type Icon = keyof typeof icons
export const icon = (name: Icon, size = 23) =>
  createElement(icons[name], { width: size, height: size, 'stroke-width': 2.35, 'aria-hidden': 'true' })
    .outerHTML
export const $ = <T extends HTMLElement = HTMLElement>(q: string) => document.querySelector<T>(q)!
export let german = localStorage.language
  ? localStorage.language === 'de'
  : navigator.language.startsWith('de')
export const t = (en: string, de: string) => (german ? de : en)

// Format visible instruction text only. Speech and accessible labels use the
// original phrases. Match whole words so counterclockwise stays one color.
export function turnWords(text: string) {
  return (
    text
      .replace(
        /\b(twice|zweimal|halfway|half turn|halb|halbe (?:Runde|Drehung))\b/gi,
        '<span class="turn-twice">$&</span>',
      )
      .replace(
        /\b(left|link(?:s|e|en)|counterclockwise|gegen den Uhrzeigersinn)\b/gi,
        '<span class="turn-left">$&</span>',
      )
      // “The right way” and “right under” aren't directions.
      .replace(
        /\b(right(?! (?:way|spot|order|centers|color|under|after)\b)|recht(?:s|e|en)|clockwise|im Uhrzeigersinn)\b/gi,
        '<span class="turn-right">$&</span>',
      )
  )
}

export function language(lang: string) {
  localStorage.language = lang
  german = lang === 'de'
}
export const colorName = (c: string) => paintName(c, german)
export const dot = (c: string) => `<i class="dot" style="--c:${COLORS[c]}"></i>`
export const btn = (action: string, text: string, symbol?: Icon, style = 'secondary', disabled = false) =>
  `<button data-action="${action}" class="btn ${style}" ${disabled ? 'disabled' : ''}>${symbol ? icon(symbol) : ''}${text}</button>`
export const tool = (action: string, label: string, symbol: Icon, disabled = false) =>
  `<button class="tool" data-action="${action}" aria-label="${label}" title="${label}" ${disabled ? 'disabled' : ''}>${icon(symbol)}</button>`
export const mirrorTool = () =>
  tool('mirror', t('Mirror camera preview', 'Kamerabild spiegeln'), 'FlipHorizontal')
export const back = (action: string) => btn(action, t('Back', 'Zurück'), 'ChevronLeft', 'link back')
export const next = (action: string, label = t('Next', 'Weiter'), disabled = false) =>
  btn(action, label + icon('ArrowRight'), undefined, 'primary', disabled)
export const grid = (colors: string | (RGB | undefined)[]) =>
  `<div class="grid">${[...colors].map((c) => (!c ? '<i class="unread">?</i>' : `<i style="--c:${typeof c === 'string' ? COLORS[c] : hex(c)}"></i>`)).join('')}</div>`

export function cubeStyle(): CubeStyle {
  const style = localStorage.cubeStyle
  return style === 'classic' || style === 'speed' ? style : 'simplified'
}

export function header(sound: boolean) {
  const styles: Record<CubeStyle, string> = {
    simplified: t('Simplified', 'Vereinfacht'),
    classic: t('Classic', 'Klassisch'),
    speed: t('Speed Cube', 'Speedcube'),
  }
  const style = cubeStyle()
  document.documentElement.lang = t('en', 'de')
  $('header').innerHTML = `
    <button class="brand" data-action="home"><img alt="" src="./cube.svg">Cube Buddy</button>
    <div class="row controls">
      ${'speechSynthesis' in window || 'AudioContext' in window ? tool('sound', sound ? t('Mute', 'Ton aus') : t('Read aloud', 'Vorlesen'), sound ? 'Volume2' : 'VolumeX') : ''}
      <label class="preference">${icon('Box', 20)}<span id="cube-style-name">${styles[style]}</span>${icon('ChevronDown', 17)}
        <select aria-label="${t('Cube style', 'Würfelstil')}" id="cube-style">${Object.entries(styles)
          .map(([id, name]) => `<option value="${id}" ${id === style ? 'selected' : ''}>${name}</option>`)
          .join('')}</select>
      </label>
      <label class="preference language">${icon('Globe', 20)}<span>${t('English', 'Deutsch')}</span><b>${t('EN', 'DE')}</b>${icon('ChevronDown', 17)}
        <select aria-label="${t('Language', 'Sprache')}" id="language"><option value="en">English</option><option value="de" ${german ? 'selected' : ''}>Deutsch</option></select>
      </label>
    </div>`
}

export const home = (resume: boolean) => `<section class="hero">
  <div class="title">
    <h1>${t('Let’s solve<br>your ', 'Löse deinen<br>')}<em>${t('cube!', 'Würfel!')}
      <svg viewBox="0 0 212 21" preserveAspectRatio="none" aria-hidden="true"><path fill="#ffcd38" d="M3 13Q85 -6 201 5Q215 7 208 13Q206 15 196 14C130 10 76 10 6 21Q-4 18 3 13"/></svg></em></h1>
    <p>${t('I’ll show you what to turn and why,<br>one little step at a time.', 'Ich zeige dir, was du drehen musst und warum. Schritt für Schritt.')}</p>
  </div>
  <div class="art">
    <svg class="doodles" viewBox="0 0 540 500" aria-hidden="true">
      <path d="M59 301C24 178 107 51 258 36C380 23 482 112 495 230C513 390 389 467 263 460C170 455 88 404 59 301Z" fill="#e6f0ff"/>
      <g fill="none" stroke-linecap="round" stroke-width="7" stroke="#598afa" transform="translate(-18 -16)"><path d="M94 111 66 92M113 88 100 59M80 137 51 132"/></g>
      <g transform="translate(22 -18)"><path d="M457 55Q463 84 483 89Q490 92 483 95Q462 100 458 127Q455 134 452 127Q447 101 425 97Q417 94 425 90Q447 84 451 55Q454 47 457 55Z" fill="#ffbf23"/>
      <path d="M494 119Q497 135 508 138Q512 140 508 142Q497 145 495 159Q493 164 491 159Q489 145 477 143Q473 141 477 139Q489 134 490 119Q492 115 494 119Z" fill="#ffcb39"/></g>
      <path d="M63 335 Q67 357 84 360Q90 363 84 366Q67 370 65 391Q62 397 59 391Q54 371 39 367Q32 364 39 361Q56 355 57 335Q60 329 63 335" fill="#35c797"/>
      <circle cx="420" cy="43" r="5" fill="#ffbe27"/><circle cx="90" cy="398" r="6" fill="#38c99e"/>
    </svg>
    <div id="model"></div>
    <div class="spin">${t('Drag to spin!', 'Dreh mich!')}<svg viewBox="0 0 89 60" stroke="currentColor" stroke-width="3" stroke-linecap="round" fill="none"><path d="M3 51C63 59 90 2 44 14C27 20 57 59 81 6M66 12 82 4 84 20"/></svg></div>
  </div>
  <div class="actions">
    ${resume ? next('resume', t('Keep solving', 'Weitermachen')) : ''}
    <div class="row start">${btn('scan', t('Scan my cube', 'Würfel scannen'), 'Camera', resume ? 'secondary' : 'primary')}
      ${btn('manual', t('Enter colors', 'Farben wählen'), 'Palette')}</div>
    <div class="row extras">${btn('patterns', t('Patterns', 'Muster'), 'Puzzle', 'link')}
      ${btn('practice', t('Practice', 'Üben'), 'Shuffle', 'link')}</div>
  </div>
</section>`
