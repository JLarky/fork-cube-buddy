import { createEngine, type BigStep } from './engine'

export type BigAnswer = BigStep | null

// Send what each step of the search brings, or null if there is no solution
// or no way to look for one (an error here would not reach the page).
self.onmessage = async ({ data: state }: MessageEvent<string>) => {
  const answer = (step: BigAnswer) => self.postMessage(step)
  try {
    const engine = await createEngine()
    if (!engine.bigStart(state)) return answer(null)
    for (;;) {
      const step = engine.bigStep()
      answer(step)
      if (!step.more) return
    }
  } catch {
    answer(null)
  }
}
