import { lines, phrase, type Cue, type LayerMove } from './lines'
import { $, german, t } from './ui'
import en from './voices/en.bin?url'
import de from './voices/de.bin?url'

// A pack starts with one JSON line mapping cues to byte ranges in the
// following MP3 collection. Keep only the compressed audio between turns.
async function load(url: string) {
  const response = await fetch(url)
  if (!response.ok) throw Error('Voice pack unavailable')
  const data = await response.arrayBuffer()
  const end = new Uint8Array(data).indexOf(10)
  const { index }: { index: Record<string, [number, number]> } = JSON.parse(
    new TextDecoder().decode(data.slice(0, end)),
  )
  return (key: Cue) => {
    const [start, stop] = index[key]
    return data.slice(end + 1 + start, end + 1 + stop)
  }
}
const packs = new Map<string, ReturnType<typeof load>>()
let context: AudioContext | undefined
let pending: AbortController | undefined

async function play(url: string, cues: Cue[], signal: AbortSignal) {
  // Start/resume synchronously during the tap. On iOS, waiting for the
  // download first can lose the user gesture needed to enable audio.
  const audio = (context ??= new AudioContext())
  if (audio.state !== 'running') await audio.resume()
  if (signal.aborted) return
  let pack = packs.get(url)
  if (!pack) {
    pack = load(url).catch((err) => {
      packs.delete(url)
      throw err
    })
    packs.set(url, pack)
  }
  const read = await pack
  if (signal.aborted) return
  const clips = await Promise.all(cues.map((key) => audio.decodeAudioData(read(key))))
  if (signal.aborted) return
  let start = audio.currentTime
  for (const clip of clips) {
    const source = audio.createBufferSource()
    source.buffer = clip
    source.connect(audio.destination)
    source.start(start)
    signal.addEventListener('abort', () => source.stop(), { once: true })
    start += clip.duration + 0.1
  }
}

// Only use a system voice when the recordings aren't playable. Safari may
// populate the voice list asynchronously, and may ignore lang without voice.
function fallback(cues: (Cue | LayerMove)[]) {
  const unavailable = () => {
    $('#voice-status').textContent = t('No English voice available.', 'Keine deutsche Stimme verfügbar.')
  }
  if (!window.speechSynthesis) return unavailable()
  const text = cues.map((key) => phrase(key)[german ? 1 : 0]).join(' ')
  const locale = t('en-US', 'de-DE')
  const request = (pending = new AbortController())
  function tryVoice() {
    if (request.signal.aborted) return
    const voices = speechSynthesis.getVoices()
    const tag = (v: SpeechSynthesisVoice) => v.lang.replace('_', '-').toLowerCase()
    const voice =
      voices.find((v) => tag(v) === locale.toLowerCase()) ??
      voices.find((v) => tag(v).split('-')[0] === locale.slice(0, 2))
    if (!voice) return
    request.abort()
    const speech = new SpeechSynthesisUtterance(text)
    speech.voice = voice
    speech.lang = voice.lang.replace('_', '-')
    speech.rate = 0.85
    speechSynthesis.speak(speech)
  }
  tryVoice()
  if (request.signal.aborted) return
  speechSynthesis.addEventListener('voiceschanged', tryVoice, { signal: request.signal })
  const timer = window.setTimeout(() => {
    tryVoice()
    if (request.signal.aborted) return
    request.abort()
    unavailable()
  }, 2000)
  request.signal.addEventListener('abort', () => clearTimeout(timer))
}

export function narrate(cues: (Cue | LayerMove)[]) {
  pending?.abort()
  window.speechSynthesis?.cancel()
  $('#voice-status').textContent = ''
  if (!cues.length) return
  // Wide and inner turns aren't recorded.
  const recorded = cues.filter((key): key is Cue => key in lines)
  if (!window.AudioContext || recorded.length < cues.length) return fallback(cues)
  const request = (pending = new AbortController())
  const fail = () => {
    if (request.signal.aborted) return
    request.abort()
    fallback(cues)
  }
  const timer = window.setTimeout(fail, 4000)
  request.signal.addEventListener('abort', () => clearTimeout(timer))
  play(german ? de : en, recorded, request.signal).then(() => clearTimeout(timer), fail)
}
