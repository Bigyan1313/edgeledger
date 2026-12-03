// Adding EdgeLedger to a phone's home screen. Android may offer a one-tap
// install (the browser fires beforeinstallprompt, once, early in the page's
// life — so it is caught here, at load, not when a screen mounts). iPhone
// never does; there the way in is Safari's Share menu.

let deferred = null
const listeners = new Set()
const notify = () => listeners.forEach(f => f())

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; notify() })
  window.addEventListener('appinstalled', () => { deferred = null; notify() })
}

export function subscribe(listener) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export const canPromptInstall = () => deferred !== null

export async function promptInstall() {
  if (!deferred) return false
  const event = deferred
  deferred = null
  event.prompt()
  const { outcome } = await event.userChoice
  notify()
  return outcome === 'accepted'
}

// Already opened from the home screen.
export const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true

export const isIos = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

export const isPhone = () => Boolean(window.matchMedia?.('(pointer: coarse)').matches) && window.innerWidth < 768
