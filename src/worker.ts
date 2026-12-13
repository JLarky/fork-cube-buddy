import { createEngine } from './engine'

const ready = createEngine()
self.onmessage = async ({ data }: MessageEvent<{ frame: ImageData; live: boolean }>) => {
  self.postMessage((await ready).detectAll(data.frame, data.live))
}
