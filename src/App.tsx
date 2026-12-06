import { useEffect, useState } from 'react'
import { HashRouter, Routes, Route, NavLink, Navigate, useLocation } from 'react-router-dom'
import { getBooks, STALE_POSITION_EVENT } from './db/database'
import { syncLibrary } from './lib/sync'
import { useReaderSettings } from './lib/useReaderSettings'
import { dimAlpha, chromeSurface, type ReaderPalette } from './lib/readingTheme'
import Library from './pages/read/Library'
import Reader from './pages/read/Reader'
import SpeedReader from './pages/read/SpeedReader'
import FlowReader from './pages/read/FlowReader'
import ReadingSettings from './pages/read/ReadingSettings'

const IconLibrary = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 4h5a2 2 0 012 2v13a2 2 0 00-2-2H4z" />
    <path d="M20 4h-5a2 2 0 00-2 2v13a2 2 0 012-2h5z" />
  </svg>
)
const IconRead = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 4h11a2 2 0 012 2v14H7a2 2 0 01-2-2z" />
    <path d="M9 8h6M9 12h6M9 16h3" />
  </svg>
)
const IconFlash = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M13 2L4 14h6l-1 8 9-12h-6z" />
  </svg>
)
const IconFlow = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 7c2.5-2.5 5-2.5 7 0s4.5 2.5 7 0" />
    <path d="M3 13c2.5-2.5 5-2.5 7 0s4.5 2.5 7 0" />
    <path d="M3 19c2.5-2.5 5-2.5 7 0s4.5 2.5 7 0" />
  </svg>
)
const IconSettings = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z" />
  </svg>
)

interface NavItem { to: string; label: string; Icon: () => React.ReactElement; end?: boolean }

/** `palette` re-themes the bar for the reading app, whose colour scheme is
 *  user-chosen — a black nav under a light reading surface is exactly the
 *  bright seam the schemes exist to avoid. Omitted elsewhere. Brightness is
 *  NOT applied here: a filter on a fixed element unpins it from the bottom of
 *  the screen in iOS WebKit. The reading app's scrim dims this bar instead.
 *  The bar is the shell's last flex child — never `position: fixed`. */
function BottomNav({ items, palette }: { items: NavItem[]; palette?: ReaderPalette }) {
  const line = palette?.hairline ?? 'var(--ic-hairline)'
  const on = palette?.accent ?? 'var(--ic-accent)'
  const off = palette?.dim ?? 'rgba(255,255,255,.32)'
  return (
    <nav
      className="flex"
      style={{
        flexShrink: 0,
        // The bar carries a faint tint off the page background so the whole
        // strip — including the home-indicator inset below the labels — reads
        // as one bar glued to the bottom edge. Painted flat with the same
        // background it always had, it read as a floating row over dead space.
        background: chromeSurface(palette),
        borderTop: `1px solid ${line}`,
        paddingBottom: 'var(--safe-bottom-ui)', fontFamily: 'var(--ic-font)',
      }}
    >
      {/* Keyed by label, not `to`: the reading nav's destinations depend on the
          current book, and two items can briefly share a path before it loads. */}
      {items.map(({ to, label, Icon, end }) => (
        <NavLink
          key={label}
          to={to}
          end={end}
          className="flex-1 flex flex-col items-center pt-2.5 pb-1 gap-1"
        >
          {({ isActive }) => (
            <>
              <span style={{ color: isActive ? on : off }}>
                <Icon />
              </span>
              <span style={{
                font: "600 11px var(--ui-font)", letterSpacing: '.15em',
                color: isActive ? on : off,
              }}>
                {label.toUpperCase()}
              </span>
              <div style={{ width: 14, height: 2, marginTop: 2, background: isActive ? on : 'transparent' }} />
            </>
          )}
        </NavLink>
      ))}
    </nav>
  )
}

function ReadingApp() {
  const location = useLocation()
  const [currentBookId, setCurrentBookId] = useState<number | null>(null)
  const { settings, palette } = useReaderSettings()
  const dim = dimAlpha(settings?.brightness ?? 100)

  // Sync on start (and sync.ts syncs again whenever the app comes back to the foreground). When a newer
  // position from another device makes the open screen stale, remount it so it picks the new one up.
  const [screenKey, setScreenKey] = useState(0)
  useEffect(() => {
    syncLibrary()
    let last = 0
    const stale = () => {   // one reload per episode: the closing screen reports stale too
      if (Date.now() - last < 2000) return
      last = Date.now()
      setScreenKey(k => k + 1)
    }
    window.addEventListener(STALE_POSITION_EVENT, stale)
    return () => window.removeEventListener(STALE_POSITION_EVENT, stale)
  }, [])

  // Re-read on every navigation: importing or opening a book changes which
  // one "continue" should resume, and that happens on the pages below.
  useEffect(() => {
    getBooks().then(books => setCurrentBookId(books[0]?.id ?? null))
  }, [location.pathname])

  // The safe-area strip behind the status bar shows the body's background, not
  // the page's — so under a light scheme it would stay a black band unless the
  // body follows the reading palette too. Reset on the way out.
  useEffect(() => {
    document.body.style.background = palette.key === 'aurora' ? 'transparent' : palette.bg
    return () => { document.body.style.background = '' }
  }, [palette.bg])

  const bookPath = currentBookId != null ? `/read/${currentBookId}` : '/read'
  const nav: NavItem[] = [
    { to: '/read', label: 'Library', Icon: IconLibrary, end: true },
    { to: bookPath, label: 'Read', Icon: IconRead, end: true },
    { to: `${bookPath}${currentBookId != null ? '/speed' : ''}`, label: 'Speed', Icon: IconFlash },
    { to: `${bookPath}${currentBookId != null ? '/flow' : ''}`, label: 'Flow', Icon: IconFlow },
    { to: '/read/settings', label: 'Setup', Icon: IconSettings },
  ]

  // The reader and speed reader each carry their own permanent bottom chrome
  // (the reader's "you are here" strip, the speed reader's hold bar) in place
  // of the nav — a nav bar under either is both visual noise and a mis-tap
  // waiting to happen. Only the library and the full settings page keep it.
  const segments = location.pathname.split('/').filter(Boolean)
  const hideNav = segments.length >= 2 && segments[1] !== 'settings'

  return (
    <>
      <div key={screenKey} className="flex-1 min-h-0 flex flex-col overflow-y-auto">
        <Routes>
          <Route index element={<Library />} />
          <Route path="settings" element={<ReadingSettings />} />
          <Route path=":bookId" element={<Reader />} />
          <Route path=":bookId/speed" element={<SpeedReader />} />
          <Route path=":bookId/flow" element={<FlowReader />} />
          <Route path="*" element={<Navigate to="/read" replace />} />
        </Routes>
      </div>
      {!hideNav && <BottomNav items={nav} palette={palette} />}

      {/* Brightness, as a scrim over the whole reading app rather than a
          filter on each surface — see dimAlpha(). Painted last and above
          everything so it dims the nav and the setup sheet too. */}
      {dim > 0 && (
        <div style={{
          position: 'absolute', inset: 0, zIndex: 100, pointerEvents: 'none',
          background: `rgba(0,0,0,${dim})`,
        }} />
      )}
    </>
  )
}

// Served as static files under /reader/ on the home server, so routes live in the hash (#/read/12/speed).
export default function App() {
  return (
    <HashRouter>
      <Routes>
        <Route path="/read/*" element={<ReadingApp />} />
        <Route path="*" element={<Navigate to="/read" replace />} />
      </Routes>
    </HashRouter>
  )
}
