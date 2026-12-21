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
  RotateCw,
  Home,
  PaintBucket,
  Trophy,
  Pencil,
  LockKeyhole,
  Pause,
  Plus,
  Timer,
  ChartColumn,
  Copy,
  Video,
  Square,
  Download,
  MicOff,
} from 'lucide'
import { outerRow } from './big-moves'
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
  RotateCw,
  Home,
  PaintBucket,
  Trophy,
  Pencil,
  LockKeyhole,
  Pause,
  Plus,
  Timer,
  ChartColumn,
  Copy,
  Video,
  Square,
  Download,
  MicOff,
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
      .replace(/\b((?:two|three) (?:rows|layers)|(?:zwei|drei) (?:Reihen|Ebenen))\b/g, '<span class="turn-wide">$&</span>')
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
// The rows of a big side for .big: how many inner ones, and how wide the outer.
export const rows = (n: number) => `--inner:${n - 2};--outer:${outerRow(n)}fr`
// Any n×n side. Big cubes (5x5, 7x7) mark their centre with .mid: the
// 3x3 styles single out the fifth tile.
export const grid = (colors: string | (RGB | undefined)[]) => {
  const n = Math.round(Math.sqrt(colors.length))
  const big = n > 3
  const cells = [...colors].map((c, i) => {
    const mid = big && i === (colors.length - 1) >> 1 ? ' mid' : ''
    return !c
      ? `<i class="unread${mid}">${big ? '' : '?'}</i>`
      : `<i${mid ? ' class="mid"' : ''} style="--c:${typeof c === 'string' ? COLORS[c] : hex(c)}"></i>`
  })
  return `<div class="grid${n === 2 ? ' two' : big ? ' big' : ''}"${big ? ` style="${rows(n)}"` : ''}>${cells.join('')}</div>`
}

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
