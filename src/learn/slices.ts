// Work that takes a while, in short slices: ahead of time while nothing else is
// going on, or the rest of it at once when somebody needs the result.
export type Slices<T> = Generator<undefined, T>
export function sliced<T>(make: () => Slices<T>) {
  let work: Slices<T> | undefined, result: { value: T } | undefined
  const step = () => {
    if (result) return true
    try {
      const { done, value } = (work ??= make()).next()
      if (done) result = { value }
    } catch (error) {
      work = undefined // another try begins afresh
      throw error
    }
    return !!result
  }
  return {
    step,
    get value() {
      while (!step());
      return result!.value
    },
  }
}
export type Sliced = { step: () => boolean }

const SLICE = 8 // ms, so that nothing stutters
// Beside a moving cube the page is hardly ever idle: don't wait for that for long.
// `hurry`: somebody waits for it, so take longer slices with only a breath between them.
const HURRY = 40
export function ahead(list: Iterator<Sliced>, done: () => void, hurry = false, failed: (error: unknown) => void = reportError) {
  const slice = hurry ? HURRY : SLICE
  const idle = (run: () => void) => !hurry && typeof requestIdleCallback === 'function' ? requestIdleCallback(run, { timeout: 32 }) : setTimeout(run, hurry ? 0 : 16)
  let now: IteratorResult<Sliced> | undefined
  const run = () => {
    const end = performance.now() + slice
    try {
      now ??= list.next()
      while (!now.done && performance.now() < end) if (now.value.step()) now = list.next()
    } catch (error) {
      return failed(error)
    }
    if (now.done) done()
    else idle(run)
  }
  idle(run)
}
