// The app shell's height is a measured number, not a viewport unit.
//
// On an installed iOS PWA, viewport units and `position: fixed` don't agree
// with the real screen when the page's content is shorter than the viewport:
// the bottom bar ended up floating well above the bottom edge, consistently,
// on exactly those screens. `window.innerHeight` is the one value that is
// always the true height of the window, so the shell is sized from it and
// everything inside is laid out — never pinned to a viewport that might be
// reported differently.

export function trackAppHeight(): void {
  const apply = () => {
    document.documentElement.style.setProperty('--app-height', `${window.innerHeight}px`)
  }

  apply()
  window.addEventListener('resize', apply)
  window.addEventListener('orientationchange', apply)
  // iOS keeps reporting the pre-rotation height for a beat after the event.
  window.addEventListener('orientationchange', () => setTimeout(apply, 300))
  window.visualViewport?.addEventListener('resize', apply)
}
