// Reader settings for surfaces that don't own them — the reading app's bottom
// nav and the library. Re-reads whenever any screen saves a change, so picking
// a colour scheme in setup re-themes the whole reading app immediately.

import { useEffect, useState } from 'react'
import { getOrCreateReaderSettings, READER_SETTINGS_EVENT, type ReaderSettings } from '../db/database'
import { readerPalette, type ReaderPalette } from './readingTheme'

export function useReaderSettings(): { settings: ReaderSettings | null; palette: ReaderPalette } {
  const [settings, setSettings] = useState<ReaderSettings | null>(null)

  useEffect(() => {
    let alive = true
    const load = () => { void getOrCreateReaderSettings().then(s => { if (alive) setSettings(s) }) }
    load()
    window.addEventListener(READER_SETTINGS_EVENT, load)
    return () => {
      alive = false
      window.removeEventListener(READER_SETTINGS_EVENT, load)
    }
  }, [])

  return { settings, palette: readerPalette(settings?.theme ?? '') }
}
