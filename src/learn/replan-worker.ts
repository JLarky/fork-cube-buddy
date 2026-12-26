import { centers } from './centers'
import type { Big } from '../size'

self.onmessage = ({data}: MessageEvent<{state:string; n:Big}>) => {
  self.postMessage(centers(data.state, data.n))
}
