import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  getOrCreateReaderSettings, saveReaderSettings, DEFAULT_READER_SETTINGS,
  type ReaderSettings,
} from '../../db/database'
import { readerPalette } from '../../lib/readingTheme'
import ReaderControls from '../../components/read/ReaderControls'

export default function ReadingSettings() {
  const navigate = useNavigate()
  const [settings, setSettings] = useState<ReaderSettings | null>(null)

  useEffect(() => { getOrCreateReaderSettings().then(setSettings) }, [])

  async function update(changes: Partial<ReaderSettings>) {
    setSettings(s => s ? { ...s, ...changes } : s)
    await saveReaderSettings(changes)
  }

  if (!settings) return null
  const palette = readerPalette(settings.theme)

  return (
    <div
      className="flex-1 p-5 max-w-md mx-auto w-full pb-8"
      style={{
        fontFamily: 'var(--ic-font)',
        background: palette.bg,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, paddingBottom: 8, marginBottom: 4, borderBottom: `1px solid ${palette.hairline}` }}>
        <button onClick={() => navigate('/read')} style={{ background: 'none', border: 'none', color: palette.dim, cursor: 'pointer', padding: 0 }} aria-label="Library">
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
            <polyline points="13,4 7,10 13,16" />
          </svg>
        </button>
        <div>
          <p style={{ margin: 0, font: "600 10.5px 'Barlow Condensed'", letterSpacing: '.28em', color: palette.dim }}>READING</p>
          <p style={{ margin: 0, font: "700 21px/1.1 'Barlow Condensed'", letterSpacing: '.02em', color: palette.text }}>SETUP</p>
        </div>
      </div>

      <ReaderControls settings={settings} palette={palette} onChange={update} />

      <div style={{ borderTop: `1px solid ${palette.hairline}`, marginTop: 16, paddingTop: 14 }}>
        <button
          onClick={() => update({ ...DEFAULT_READER_SETTINGS })}
          style={{
            width: '100%', background: 'none', cursor: 'pointer', borderRadius: 2, padding: '10px 18px',
            border: `1px solid ${palette.hairline}`,
            font: "600 12px 'Barlow Condensed'", letterSpacing: '.08em', color: palette.dim,
          }}
        >
          RESTORE DEFAULTS
        </button>
      </div>
    </div>
  )
}
