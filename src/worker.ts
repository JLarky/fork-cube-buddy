import { createEngine } from './engine'

const ready = createEngine()
self.onmessage = async ({ data }: MessageEvent<ImageData>) => {
  self.postMessage((await ready).detectAll(data))
}
