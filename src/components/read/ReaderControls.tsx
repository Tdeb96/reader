// The full reading-preferences form — everything worth having, used only by
// the canonical /read/settings page. The quick panel (SetupSheet) is a
// curated subset of this for in-book tweaking; this page is the complete set,
// including things you'd only ever set once (colour scheme, brightness, word
// alignment) and reachable independent of any open book.

import type { ReaderSettings } from '../../db/database'
import { READER_THEMES, readerPalette, type ReaderPalette } from '../../lib/readingTheme'
import { pivotIndex } from '../../lib/reading'
import BionicText from './BionicText'

const SAMPLE = 'comprehension'

function Label({ children, palette }: { children: React.ReactNode; palette: ReaderPalette }) {
  return (
    <p style={{ margin: '0 0 9px', font: "500 11px 'Barlow Condensed'", letterSpacing: '.24em', color: palette.dim }}>
      {children}
    </p>
  )
}

/** A native range input, made invisible and layered over a flat 4px track +
 *  circular thumb drawn to spec — the drag interaction (and accessibility)
 *  stays native, only the paint is custom. */
function FlatSlider({ value, min, max, step, onChange, palette }: {
  value: number; min: number; max: number; step: number
  onChange: (v: number) => void; palette: ReaderPalette
}) {
  const pctFilled = ((value - min) / (max - min)) * 100
  return (
    <div style={{ position: 'relative', height: 14, display: 'flex', alignItems: 'center' }}>
      <div style={{ position: 'absolute', left: 0, right: 0, height: 4, background: palette.faint }} />
      <div style={{ position: 'absolute', left: 0, width: `${pctFilled}%`, height: 4, background: palette.accent }} />
      <div style={{
        position: 'absolute', left: `calc(${pctFilled}% - 7px)`, width: 14, height: 14,
        borderRadius: '50%', background: palette.accent, pointerEvents: 'none',
      }} />
      <input
        type="range" min={min} max={max} step={step} value={value}
        onChange={e => onChange(Number(e.target.value))}
        style={{ position: 'relative', width: '100%', margin: 0, opacity: 0, height: 24, cursor: 'pointer' }}
      />
    </div>
  )
}

function Readout({ label, value, palette }: { label: string; value: string; palette: ReaderPalette }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 6 }}>
      <span style={{ font: "500 12px 'Barlow Condensed'", letterSpacing: '.06em', color: palette.dim }}>{label}</span>
      <span style={{ font: "700 15px 'Barlow Condensed'", color: palette.text }}>{value}</span>
    </div>
  )
}

/** A labelled row with a round on/off toggle — pause-on-punctuation and the
 *  warm-up ramp are both this shape: a title, a one-line explanation, and a
 *  single switch, no in-between state. */
function ToggleRow({ title, description, on, onToggle, palette }: {
  title: string; description: string; on: boolean; onToggle: () => void; palette: ReaderPalette
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
      <div style={{ flex: 1 }}>
        <p style={{ margin: 0, font: "600 13px 'Barlow Condensed'", letterSpacing: '.06em', color: palette.text }}>
          {title}
        </p>
        <p style={{ margin: '2px 0 0', font: "400 12px/1.4 'Barlow Condensed'", color: palette.dim }}>
          {description}
        </p>
      </div>
      <button
        onClick={onToggle}
        aria-pressed={on}
        style={{
          width: 32, height: 32, borderRadius: '50%', flexShrink: 0, cursor: 'pointer',
          border: on ? 'none' : `1px solid ${palette.hairline}`,
          background: on ? palette.accent : 'transparent',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}
      >
        {on && (
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke={palette.bg} strokeWidth="2.5">
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
          </svg>
        )}
      </button>
    </div>
  )
}

/** Segmented option row — the palette-aware equivalent of Kit's ChipRow. */
function Options<T extends string | number>({ options, labels, active, onChange, palette }: {
  options: T[]
  labels: Record<string, string>
  active: T
  onChange: (v: T) => void
  palette: ReaderPalette
}) {
  return (
    <div style={{ display: 'flex', gap: 7 }}>
      {options.map(opt => {
        const on = opt === active
        return (
          <button
            key={String(opt)}
            onClick={() => onChange(opt)}
            style={{
              flex: 1, cursor: 'pointer', borderRadius: 2, padding: '8px 4px', background: 'none',
              border: `1px solid ${on ? palette.accent : palette.hairline}`,
              font: "600 11px 'Barlow Condensed'", letterSpacing: '.1em',
              color: on ? palette.accent : palette.dim,
            }}
          >
            {labels[String(opt)].toUpperCase()}
          </button>
        )
      })}
    </div>
  )
}

export default function ReaderControls({ settings, palette, onChange }: {
  settings: ReaderSettings
  palette: ReaderPalette
  onChange: (changes: Partial<ReaderSettings>) => void
}) {
  const pivot = pivotIndex(SAMPLE)
  const section: React.CSSProperties = { borderTop: `1px solid ${palette.hairline}`, marginTop: 16, paddingTop: 14 }

  return (
    <div>
      {/* ── Colour scheme ─────────────────────────────────────────────
          A grid of swatches rather than a list: each tile is painted in its
          own scheme, so you pick by looking rather than by reading a name —
          which is the only way a dozen options stays browsable. */}
      <div style={section}>
        <Label palette={palette}>COLOUR SCHEME</Label>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 7 }}>
          {READER_THEMES.map(t => {
            const on = t.key === settings.theme
            return (
              <button
                key={t.key}
                onClick={() => onChange({ theme: t.key })}
                aria-label={t.label}
                style={{
                  display: 'block', width: '100%', cursor: 'pointer', padding: 0, borderRadius: 2,
                  background: t.bg,
                  border: on ? `2px solid ${palette.accent}` : `1px solid ${t.hairline}`,
                  // keep the tile the same size whether or not it's selected
                  boxSizing: 'border-box',
                }}
              >
                <span style={{
                  display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                  gap: 1, padding: on ? '12px 0 10px' : '13px 0 11px',
                }}>
                  <span style={{ font: "600 20px/1 'Barlow Condensed'", color: t.text }}>Aa</span>
                  <span style={{ font: "500 9px 'Barlow Condensed'", letterSpacing: '.1em', color: t.dim }}>
                    {t.label.toUpperCase()}
                  </span>
                </span>
              </button>
            )
          })}
        </div>
        <p style={{ margin: '9px 0 0', font: "400 12px/1.4 'Barlow Condensed'", color: palette.dim }}>
          {readerPalette(settings.theme).note}.
        </p>
      </div>

      {/* ── Brightness ────────────────────────────────────────────── */}
      <div style={section}>
        <Label palette={palette}>BRIGHTNESS</Label>
        <Readout label="Screen level" value={`${settings.brightness}%`} palette={palette} />
        <FlatSlider value={settings.brightness} min={40} max={100} step={5} onChange={v => onChange({ brightness: v })} palette={palette} />
        <p style={{ margin: '7px 0 0', font: "400 12px/1.4 'Barlow Condensed'", color: palette.dim }}>
          Dims the reading surfaces below what the phone's own brightness will go to — useful
          at night without turning the whole system display down.
        </p>
      </div>

      {/* ── Speed ─────────────────────────────────────────────────── */}
      <div style={section}>
        <Label palette={palette}>SPEED</Label>
        <Readout label="Base words per minute" value={String(settings.wpm)} palette={palette} />
        <FlatSlider value={settings.wpm} min={100} max={1000} step={25} onChange={v => onChange({ wpm: v })} palette={palette} />

        <div style={{ height: 16 }} />
        <ToggleRow
          title="WARM-UP RAMP"
          description="Each hold starts at the base speed and speeds up over a few seconds, instead of starting at full pace."
          on={settings.rampEnabled}
          onToggle={() => onChange({
            rampEnabled: !settings.rampEnabled,
            // Turning it on with "ramp to" left at or below the base speed
            // would read as on but do nothing — give it real headroom.
            ...(!settings.rampEnabled && settings.rampTo <= settings.wpm ? { rampTo: settings.wpm + 100 } : {}),
          })}
          palette={palette}
        />
        {settings.rampEnabled && (
          <>
            <div style={{ height: 12 }} />
            <Readout label="Ramp to" value={String(Math.max(settings.rampTo, settings.wpm))} palette={palette} />
            <FlatSlider value={Math.max(settings.rampTo, settings.wpm)} min={settings.wpm} max={1200} step={25} onChange={v => onChange({ rampTo: v })} palette={palette} />
            <p style={{ margin: '7px 0 0', font: "400 12px/1.4 'Barlow Condensed'", color: palette.dim }}>
              {`Warms up from ${settings.wpm} to ${Math.max(settings.rampTo, settings.wpm)} wpm over ${settings.rampSeconds}s, measured from the start of each hold.`}
            </p>
            <div style={{ height: 12 }} />
            <Readout label="Warm-up duration" value={`${settings.rampSeconds}s`} palette={palette} />
            <FlatSlider value={settings.rampSeconds} min={5} max={60} step={5} onChange={v => onChange({ rampSeconds: v })} palette={palette} />
          </>
        )}
      </div>

      {/* ── Words per flash ───────────────────────────────────────── */}
      <div style={section}>
        <Label palette={palette}>WORDS PER FLASH</Label>
        <Options
          options={[1, 2, 3]}
          labels={{ 1: '1 word', 2: '2 words', 3: '3 words' }}
          active={settings.wordsPerFlash}
          onChange={v => onChange({ wordsPerFlash: v })}
          palette={palette}
        />
      </div>

      {/* ── Alignment ─────────────────────────────────────────────── */}
      <div style={section}>
        <Label palette={palette}>WORD ALIGNMENT</Label>
        <Options
          options={['pivot', 'centre']}
          labels={{ pivot: 'Pivot letter', centre: 'Centre word' }}
          active={settings.alignPivot ? 'pivot' : 'centre'}
          onChange={v => onChange({ alignPivot: v === 'pivot' })}
          palette={palette}
        />
        <p style={{ margin: '7px 0 0', font: "400 12px/1.4 'Barlow Condensed'", color: palette.dim }}>
          {settings.alignPivot
            ? `Words sit off-centre on purpose: the tinted pivot letter stays in the same column every flash, so your eye never moves. Longer words hang further left.${
                settings.wordsPerFlash > 1 ? ' With more than one word per flash the group is centred instead, with the pivot letter still marked.' : ''
              }`
            : 'Each flash is centred as a whole. Steadier to look at, but your eye has to re-find the start of every word.'}
        </p>
      </div>

      {/* ── Timing ────────────────────────────────────────────────── */}
      <div style={section}>
        <Label palette={palette}>TIMING</Label>
        <ToggleRow
          title="PAUSE ON PUNCTUATION"
          description="Hold longer on commas, sentence endings and long words."
          on={settings.slowPunctuation}
          onToggle={() => onChange({ slowPunctuation: !settings.slowPunctuation })}
          palette={palette}
        />
      </div>

      {/* ── Hold vs. tap ──────────────────────────────────────────── */}
      <div style={section}>
        <Label palette={palette}>READING GESTURE</Label>
        <Options
          options={['hold', 'tap']}
          labels={{ hold: 'Hold to read', tap: 'Tap to toggle' }}
          active={settings.holdMode}
          onChange={v => onChange({ holdMode: v })}
          palette={palette}
        />
        <p style={{ margin: '7px 0 0', font: "400 12px/1.4 'Barlow Condensed'", color: palette.dim }}>
          {settings.holdMode === 'hold'
            ? 'Press and hold the bar to read; release to pause.'
            : 'Tap once to start reading, tap again to pause — for when holding a bar down isn’t comfortable.'}
        </p>
      </div>

      {/* ── Flash size + live preview ─────────────────────────────── */}
      <div style={section}>
        <Label palette={palette}>FLASH SIZE</Label>
        <Readout label="Flashed word" value={`${settings.flashFontSize}px`} palette={palette} />
        <FlatSlider value={settings.flashFontSize} min={28} max={80} step={2} onChange={v => onChange({ flashFontSize: v })} palette={palette} />
        <div style={{ position: 'relative', padding: '15px 0', marginTop: 8 }}>
          <div style={{ position: 'absolute', top: 0, left: '50%', width: 1, height: 9, background: palette.dim }} />
          <div style={{ position: 'absolute', bottom: 0, left: '50%', width: 1, height: 9, background: palette.dim }} />
          {settings.alignPivot ? (
            <div style={{ display: 'flex', alignItems: 'baseline', font: `600 ${settings.flashFontSize}px/1.25 'Barlow Condensed'` }}>
              <span style={{ flex: 1, textAlign: 'right', whiteSpace: 'pre', color: palette.text, overflow: 'hidden' }}>{SAMPLE.slice(0, pivot)}</span>
              <span style={{ color: palette.accent }}>{SAMPLE.slice(pivot, pivot + 1)}</span>
              <span style={{ flex: 1, textAlign: 'left', whiteSpace: 'pre', color: palette.text, overflow: 'hidden' }}>{SAMPLE.slice(pivot + 1)}</span>
            </div>
          ) : (
            <p style={{ margin: 0, textAlign: 'center', font: `600 ${settings.flashFontSize}px/1.25 'Barlow Condensed'`, color: palette.text }}>
              {SAMPLE}
            </p>
          )}
        </div>
      </div>

      {/* ── Reading view ──────────────────────────────────────────── */}
      <div style={section}>
        <Label palette={palette}>READING VIEW</Label>
        <Readout label="Word size" value={`${settings.readerFontSize}px`} palette={palette} />
        <FlatSlider value={settings.readerFontSize} min={13} max={34} step={1} onChange={v => onChange({ readerFontSize: v })} palette={palette} />
        <div style={{ height: 12 }} />
        <Readout label="Line spacing" value={(settings.lineHeight / 100).toFixed(2)} palette={palette} />
        <FlatSlider value={settings.lineHeight} min={110} max={240} step={5} onChange={v => onChange({ lineHeight: v })} palette={palette} />
        <div style={{ height: 12 }} />
        <Readout label="Paragraph gap" value={`${settings.paragraphSpacing}px`} palette={palette} />
        <FlatSlider value={settings.paragraphSpacing} min={4} max={40} step={1} onChange={v => onChange({ paragraphSpacing: v })} palette={palette} />
        <div style={{ height: 12 }} />
        <Options
          options={['ragged', 'justified']}
          labels={{ ragged: 'Ragged right', justified: 'Justified' }}
          active={settings.justify ? 'justified' : 'ragged'}
          onChange={v => onChange({ justify: v === 'justified' })}
          palette={palette}
        />
        <div style={{ height: 16 }} />
        <ToggleRow
          title="BIONIC READING"
          description="Bolds the first few letters of each word as an anchor for the eye. Applies to the reader and flow views, not the flash view."
          on={settings.bionicReading}
          onToggle={() => onChange({ bionicReading: !settings.bionicReading })}
          palette={palette}
        />
        {/* Live sample in the exact type the reading view will use */}
        <div style={{ marginTop: 12 }}>
          {[
            'The whole of what you are is nothing but the sum of everything you have read, and the light you read it by.',
            'Set the size here and the reading view matches it exactly, paragraph gaps and all.',
          ].map((line, i) => (
            <p key={i} style={{
              margin: `0 0 ${settings.paragraphSpacing}px`,
              font: `400 ${settings.readerFontSize}px/${settings.lineHeight / 100} 'Barlow Condensed'`,
              textAlign: settings.justify ? 'justify' : 'left',
              color: palette.text,
            }}>
              <BionicText words={line.split(' ')} bionic={settings.bionicReading} />
            </p>
          ))}
        </div>
      </div>
    </div>
  )
}
