export function watchUpdates(atHome: () => boolean) {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return () => {}
  const workers = navigator.serviceWorker
  let controller = workers.controller
  let reloading = false
  function reloadIfUpdated() {
    // The first claim isn't an update. After that, compare again on resume
    // and on returning home: a scan or lesson may only exist in memory.
    const current = workers.controller
    controller ??= current
    if (!current || current === controller || reloading || document.hidden || !atHome()) return
    reloading = true
    location.reload()
  }
  workers.addEventListener('controllerchange', reloadIfUpdated)

  let registration: ServiceWorkerRegistration | undefined
  let checking = false
  async function check() {
    if (document.hidden) return
    reloadIfUpdated()
    if (checking || reloading || registration?.installing) return
    checking = true
    try {
      // Resolve at the document, not the hashed script under assets/.
      if (!registration?.active) {
        registration = await workers.register('./sw.js', { scope: './', updateViaCache: 'none' })
      }
      if (navigator.onLine && registration.active && !registration.installing) await registration.update()
    } catch (error) {
      // Offline or in the middle of a deployment. Retry on the next wake.
      if (navigator.onLine) console.warn('Cube Buddy update unavailable:', error)
    } finally {
      checking = false
    }
  }
  // A standalone iOS app can resume the same document for days.
  document.addEventListener('visibilitychange', check)
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) void check()
  })
  window.addEventListener('online', check)
  window.setInterval(check, 30 * 60 * 1000)
  void check()
  return reloadIfUpdated
}
