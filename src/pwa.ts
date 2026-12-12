if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  // Resolve at the document, not the hashed script under assets/.
  navigator.serviceWorker
    .register('./sw.js', { scope: './', updateViaCache: 'none' })
    .catch((error) => console.warn('Cube Buddy offline mode unavailable:', error))
}
