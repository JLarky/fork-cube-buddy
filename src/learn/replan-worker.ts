import { centers, prepareNow } from './centers'
import type { Big } from '../size'

// Without a cube, just get ready for one.
self.onmessage = ({ data }: MessageEvent<{ state?: string; n: Big }>) => {
  if (data.state) self.postMessage(centers(data.state, data.n))
  else prepareNow(data.n)
}
