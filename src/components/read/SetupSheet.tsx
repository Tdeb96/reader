// The quick setup panel — a partial sheet reachable from both the reader and
// the speed reader, showing exactly where you are (a small dial + chapter
// readout) above the handful of controls worth tuning mid-book. Anything
// less common lives on the full /read/settings page, one tap away via
// "ALL SETTINGS ›".

import { useNavigate } from 'react-router-dom'
import type { ReaderSettings } from '../../db/database'
import { READER_THEMES, type ReaderPalette } from '../../lib/readingTheme'
import PartialSheet from './PartialSheet'

export interface SetupContext {
  chapterTitle: string
  chapterNumber: number    // 1-based
  chapterCount: number
  chapterPct: number       // progress within the current chapter, 0–100
  minutesLeft: number      // minutes left in the chapter at the current pace
  overallPct: number       // whole-book progress, 0–100 — what the dial shows
}

function ringDash(r: number, pct: number) {
  const circumference = 2 * Math.PI * r
  return { circumference, filled: Math.max(0, Math.min(100, pct)) / 100 * circumference }
}

function HeroDial({ pct, palette }: { pct: number; palette: ReaderPalette }) {
  const { circumference, filled } = ringDash(40, pct)
  return (
    <svg viewBox="0 0 100 100" style={{ width: '100%', display: 'block' }}>
      <circle cx="50" cy="50" r="47" fill="none" stroke={palette.faint} strokeWidth="3" strokeDasharray="1 6.4" />
      <g transform="rotate(-90 50 50)" fill="none">
        <circle cx="50" cy="50" r="40" stroke={palette.faint} strokeWidth="8" />
        <circle cx="50" cy="50" r="40" stroke={palette.accent} strokeWidth="8" strokeDasharray={`${filled} ${circumference}`} strokeLinecap="butt" />
      </g>
      <text x="50" y="55" textAnchor="middle" fontFamily="Barlow Condensed" fontSize="28" fontWeight="700" fill={palette.text}>{Math.round(pct)}</text>
      <text x="50" y="68" textAnchor="middle" fontFamily="Barlow Condensed" fontSize="9" letterSpacing="1.4" fill={palette.dim}>PERCENT</text>
    </svg>
  )
}

function Stepper({ label, value, display, onDelta, palette }: {
  label: string; value: number; display?: string
  onDelta: (delta: 1 | -1) => void; palette: ReaderPalette
}) {
  const btn: React.CSSProperties = {
    border: `1px solid ${palette.hairline}`, background: 'none', width: 26, height: 26,
    font: "600 15px/24px 'Barlow Condensed'", color: palette.dim, cursor: 'pointer', padding: 0,
  }
  return (
    <div>
      <p style={{ margin: '0 0 7px', font: "500 10px 'Barlow Condensed'", letterSpacing: '.22em', color: palette.dim }}>{label}</p>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <button onClick={() => onDelta(-1)} style={btn}>−</button>
        <span style={{ flex: 1, textAlign: 'center', font: "700 17px 'Barlow Condensed'", color: palette.accent }}>{display ?? value}</span>
        <button onClick={() => onDelta(1)} style={btn}>+</button>
      </div>
    </div>
  )
}

/** Same footprint as a Stepper (label caption + one 26px-tall control), so it
 *  drops into the same grid cell — used for the one on/off setting that
 *  belongs in the quick panel (the warm-up ramp) rather than a numeric one. */
function ToggleChip({ label, on, onToggle, palette }: {
  label: string; on: boolean; onToggle: () => void; palette: ReaderPalette
}) {
  return (
    <div>
      <p style={{ margin: '0 0 7px', font: "500 10px 'Barlow Condensed'", letterSpacing: '.22em', color: palette.dim }}>{label}</p>
      <button
        onClick={onToggle}
        aria-pressed={on}
        style={{
          width: '100%', height: 26, border: `1px solid ${on ? palette.accent : palette.hairline}`,
          background: on ? palette.accent : 'none', color: on ? palette.bg : palette.dim,
          cursor: 'pointer', font: "600 11px 'Barlow Condensed'", letterSpacing: '.14em',
        }}
      >
        {on ? 'ON' : 'OFF'}
      </button>
    </div>
  )
}

export default function SetupSheet({ settings, palette, context, topPercent = 30, onChange, onClose }: {
  settings: ReaderSettings
  palette: ReaderPalette
  context: SetupContext
  topPercent?: number
  onChange: (changes: Partial<ReaderSettings>) => void
  onClose: () => void
}) {
  const navigate = useNavigate()

  return (
    <PartialSheet palette={palette} topPercent={topPercent} onClose={onClose}>
      {/* Hero: where you are, always visible above the controls */}
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 16, borderBottom: `1px solid ${palette.hairline}`, paddingBottom: 14 }}>
        <div style={{ width: 62, flexShrink: 0 }}>
          <HeroDial pct={context.overallPct} palette={palette} />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <p style={{ margin: 0, font: "600 10px 'Barlow Condensed'", letterSpacing: '.26em', color: palette.dim, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {context.chapterTitle.toUpperCase()} · CHAPTER {String(context.chapterNumber).padStart(2, '0')} OF {context.chapterCount}
          </p>
          <p style={{ margin: '2px 0 0', font: "700 19px/1 'Barlow Condensed'", color: palette.text }}>
            {Math.round(context.minutesLeft)}M LEFT IN CHAPTER
          </p>
          <div style={{
            position: 'relative', height: 7, marginTop: 8,
            borderBottom: `1px solid ${palette.faint}`,
            background: `repeating-linear-gradient(to right, ${palette.faint} 0 1px, transparent 1px 10%)`,
          }}>
            <div style={{ position: 'absolute', left: 0, bottom: 0, height: 3, width: `${context.chapterPct}%`, background: palette.accent }} />
          </div>
        </div>
        <button
          onClick={onClose}
          style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', font: "600 11px 'Barlow Condensed'", letterSpacing: '.16em', color: palette.accent }}
        >
          DONE
        </button>
      </div>

      {/* Quick controls: the four values worth tuning mid-book */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px 18px', marginTop: 16 }}>
        <Stepper
          label="WORD SIZE" value={settings.readerFontSize} palette={palette}
          onDelta={d => onChange({ readerFontSize: Math.max(13, Math.min(34, settings.readerFontSize + d)) })}
        />
        <Stepper
          label="LINE SPACING" value={settings.lineHeight} display={(settings.lineHeight / 100).toFixed(2)} palette={palette}
          onDelta={d => onChange({ lineHeight: Math.max(110, Math.min(240, settings.lineHeight + d * 5)) })}
        />
        <Stepper
          label="BASE WPM" value={settings.wpm} palette={palette}
          onDelta={d => onChange({ wpm: Math.max(100, Math.min(1200, settings.wpm + d * 25)) })}
        />
        <ToggleChip
          label="WARM-UP RAMP" on={settings.rampEnabled} palette={palette}
          onToggle={() => onChange({
            rampEnabled: !settings.rampEnabled,
            ...(!settings.rampEnabled && settings.rampTo <= settings.wpm ? { rampTo: settings.wpm + 100 } : {}),
          })}
        />
        <ToggleChip
          label="BIONIC READING" on={settings.bionicReading} palette={palette}
          onToggle={() => onChange({ bionicReading: !settings.bionicReading })}
        />
      </div>

      {settings.rampEnabled && (
        <div style={{ marginTop: 14 }}>
          <Stepper
            label="RAMP TO" value={Math.max(settings.rampTo, settings.wpm)} palette={palette}
            onDelta={d => onChange({ rampTo: Math.max(settings.wpm, Math.min(1200, settings.rampTo + d * 25)) })}
          />
        </div>
      )}

      {/* Words per flash — not in the original mock, kept here rather than
          dropped since it's a real, previously-shipped preference. */}
      <div style={{ marginTop: 16 }}>
        <p style={{ margin: '0 0 7px', font: "500 10px 'Barlow Condensed'", letterSpacing: '.22em', color: palette.dim }}>WORDS PER FLASH</p>
        <div style={{ display: 'flex', gap: 6 }}>
          {[1, 2, 3].map(n => {
            const on = settings.wordsPerFlash === n
            return (
              <button
                key={n}
                onClick={() => onChange({ wordsPerFlash: n })}
                style={{
                  flex: 1, border: `1px solid ${on ? palette.accent : palette.hairline}`, background: 'none',
                  padding: '8px 0', font: "600 11px 'Barlow Condensed'", letterSpacing: '.1em',
                  color: on ? palette.accent : palette.dim, cursor: 'pointer',
                }}
              >
                {n}
              </button>
            )
          })}
        </div>
      </div>

      <p style={{ margin: '18px 0 8px', font: "500 10px 'Barlow Condensed'", letterSpacing: '.22em', color: palette.dim }}>SCHEME</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 6 }}>
        {READER_THEMES.map(t => {
          const on = t.key === settings.theme
          return (
            <button
              key={t.key}
              onClick={() => onChange({ theme: t.key })}
              aria-label={t.label}
              style={{
                background: t.bg, cursor: 'pointer', padding: 0, boxSizing: 'border-box',
                border: on ? `2px solid ${palette.accent}` : `1px solid ${t.hairline}`,
              }}
            >
              <span style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'center', gap: 3, padding: on ? '10px 0' : '11px 0' }}>
                <span style={{ font: "600 15px/1 'Barlow Condensed'", color: t.text }}>Aa</span>
                <span style={{ width: 4, height: 4, background: t.accent }} />
              </span>
            </button>
          )
        })}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 18, borderTop: `1px solid ${palette.hairline}`, paddingTop: 13 }}>
        <div style={{ flex: 1 }}>
          <p style={{ margin: 0, font: "600 13px 'Barlow Condensed'", letterSpacing: '.06em', color: palette.text }}>PAUSE ON PUNCTUATION</p>
          <p style={{ margin: '2px 0 0', font: "400 12px/1.4 'Barlow Condensed'", color: palette.dim }}>Hold longer on commas and sentence endings.</p>
        </div>
        <button
          onClick={() => onChange({ slowPunctuation: !settings.slowPunctuation })}
          style={{
            width: 32, height: 32, borderRadius: '50%', flexShrink: 0, cursor: 'pointer',
            border: settings.slowPunctuation ? 'none' : `1px solid ${palette.hairline}`,
            background: settings.slowPunctuation ? palette.accent : 'transparent',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}
        >
          {settings.slowPunctuation && (
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke={palette.bg} strokeWidth="2.5">
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
          )}
        </button>
      </div>

      <div style={{ textAlign: 'center', margin: '14px 0 4px' }}>
        <button
          onClick={() => navigate('/read/settings')}
          style={{
            background: 'none', border: 'none', cursor: 'pointer', padding: '0 0 2px',
            font: "600 10.5px 'Barlow Condensed'", letterSpacing: '.18em', color: palette.dim,
            borderBottom: `1px solid ${palette.hairline}`,
          }}
        >
          ALL SETTINGS ›
        </button>
      </div>
    </PartialSheet>
  )
}

/** The gear that opens it — same affordance in both reading views. */
export function SetupButton({ palette, onClick }: { palette: ReaderPalette; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: palette.dim }}
      aria-label="Reading setup"
    >
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z" />
      </svg>
    </button>
  )
}
