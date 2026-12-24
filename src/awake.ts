// The browser releases screen locks in the background. A request may
// still be pending when the page hides or the lesson ends.
export function keepAwake() {
  let lock: WakeLockSentinel | undefined
  let request = 0
  const release = () => {
    request++
    void lock?.release()
    lock = undefined
  }
  const update = async () => {
    release()
    if (document.hidden) return
    const id = request
    const next = await navigator.wakeLock?.request('screen').catch(() => undefined)
    if (id === request) lock = next
    else void next?.release()
  }
  document.addEventListener('visibilitychange', update)
  void update()
  return () => {
    document.removeEventListener('visibilitychange', update)
    release()
  }
}
