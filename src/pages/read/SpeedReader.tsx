// RSVP speed reader. Words are flashed one chunk at a time in a fixed screen
// position so the eye never has to track across a line; by default the pivot
// letter is held in the centre column and tinted with the scheme's accent,
// which is what keeps the word recognisable at 400+ wpm. That pivot alignment
// is why words look off-centre — it's the point, and it's switchable in setup.
//
// The sentence you just finished stays ghosted above the flashed word and the
// one you're in sits lit below it, both always on screen — not just while
// paused — so losing the thread never means losing the page.
//
// Reading happens either by holding a bar (HOLD TO READ, release to pause) or
// by tapping it once to toggle (holdMode: 'tap', for when holding isn't
// comfortable); REVERSE runs backwards for when you misread something. Each
// hold can warm up from a base pace to a faster one over a few seconds, so you
// ease back in rather than starting at full speed.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  db, getChapters, getChapterText, getOrCreateReaderSettings, saveReaderSettings,
  saveReadingPosition, noteBookLoaded, type Book, type BookChapter, type ReaderSettings,
} from '../../db/database'
import {
  tokenizeChapter, flashDurationMs, pivotIndex, rewindSentences,
  currentSentenceRange, previousSentenceRange, rampedWpm, formatDuration, pct,
} from '../../lib/reading'
import { readerPalette } from '../../lib/readingTheme'
import { fitFlashFontSize } from '../../lib/textFit'
import SetupSheet, { SetupButton, type SetupContext } from '../../components/read/SetupSheet'

const WPM_STEP = 25
const WPM_MIN = 100
const WPM_MAX = 1200
// Reversing is scanning, not reading — a steady clip slightly quicker than the
// forward base pace, with no ramp and no punctuation stretching.
const REVERSE_FACTOR = 0.8
// Relative bar heights for the warm-up ramp sparkline — purely decorative,
// ascending so "further along" reads as "taller".
const RAMP_BAR_HEIGHTS = [38, 48, 58, 66, 78, 88, 100]

type Direction = 0 | 1 | -1

function formatElapsed(ms: number): string {
  const s = Math.floor(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export default function SpeedReader() {
  const { bookId: bookIdParam } = useParams()
  const bookId = Number(bookIdParam)
  const navigate = useNavigate()

  const [book, setBook] = useState<Book | null>(null)
  const [chapters, setChapters] = useState<BookChapter[]>([])
  const [chapterIndex, setChapterIndex] = useState<number | null>(null)
  const [text, setText] = useState<string | null>(null)
  const [settings, setSettings] = useState<ReaderSettings | null>(null)
  const [direction, setDirection] = useState<Direction>(0)
  const [edge, setEdge] = useState<'start' | 'end' | null>(null)
  const [showSetup, setShowSetup] = useState(false)
  // Word index of the chunk currently on screen. The timer runs `cursor` ahead
  // of (or behind) this, so the two are tracked separately: `cursor` is where
  // the next flash comes from, `shown` is what the reader is actually looking
  // at and therefore what gets saved on pause.
  const [shown, setShown] = useState(0)
  const cursor = useRef(0)
  // Live, ramped wpm while reading forward — for the "WPM NOW" readout only;
  // the flash loop recomputes its own copy each step rather than reading this.
  const [liveWpm, setLiveWpm] = useState(0)
  // Elapsed time into the current hold, updated alongside liveWpm on each
  // flash tick — read at render time instead of Date.now(), which would be
  // an impure call during render.
  const [rampElapsedMs, setRampElapsedMs] = useState(0)
  // When the current forward hold began, so the ramp can measure elapsed time
  // since THIS hold — every new hold warms up again from the base pace.
  const holdStartedAt = useRef<number>(0)
  // Width of the flash field, so a chunk that would overflow can be scaled to
  // fit. Tracked live because rotating the phone changes it.
  const flashFieldRef = useRef<HTMLDivElement>(null)
  const [fieldWidth, setFieldWidth] = useState(0)
  // Held state is read inside async chapter loads, which outlive a render.
  const held = useRef<Direction>(0)
  const positionRef = useRef({ chapterIndex: 0, wordIndex: 0 })
  // false until the book's saved position is loaded: a screen closed before that has nothing to save
  const readyRef = useRef(false)

  const tokens = useMemo(() => tokenizeChapter(text ?? ''), [text])
  const chapter = chapters.find(c => c.index === chapterIndex)

  async function load() {
    const [b, chs, s] = await Promise.all([
      db.books.get(bookId).then(b => { noteBookLoaded(bookId); return b }),
      getChapters(bookId),
      getOrCreateReaderSettings(),
    ])
    if (!b) { navigate('/read', { replace: true }); return }
    setBook(b)
    setChapters(chs)
    setSettings(s)
    const startChapter = chs.some(c => c.index === b.progressChapter) ? b.progressChapter : (chs[0]?.index ?? 0)
    const startWord = startChapter === b.progressChapter ? b.progressWord : 0
    setChapterIndex(startChapter)
    setText(await getChapterText(bookId, startChapter))
    cursor.current = startWord
    setShown(startWord)
  }

  useEffect(() => { load() }, [bookId])

  useEffect(() => {
    if (chapterIndex != null) { positionRef.current = { chapterIndex, wordIndex: shown }; readyRef.current = true }
  }, [chapterIndex, shown])

  // Persist on leaving and on backgrounding — same backstop as the reader.
  useEffect(() => {
    const save = () => {
      if (!readyRef.current) return
      const { chapterIndex: ci, wordIndex: wi } = positionRef.current
      void saveReadingPosition(bookId, ci, wi)
    }
    document.addEventListener('visibilitychange', save)
    return () => {
      document.removeEventListener('visibilitychange', save)
      save()
    }
  }, [bookId])

  /** Continue into the next chapter without breaking the hold. */
  async function advanceChapter() {
    setDirection(0)
    const next = chapters.find(c => c.index > (chapterIndex ?? 0))
    if (!next) { setEdge('end'); return }
    setChapterIndex(next.index)
    setText(await getChapterText(bookId, next.index))
    cursor.current = 0
    setShown(0)
    void saveReadingPosition(bookId, next.index, 0)
    if (held.current === 1) setDirection(1)
  }

  /** Reverse past the start of a chapter into the end of the previous one —
   *  the sentence you misread is often the one before the chapter break. */
  async function retreatChapter() {
    setDirection(0)
    const prev = chapters.filter(c => c.index < (chapterIndex ?? 0)).pop()
    if (!prev) { setEdge('start'); return }
    const prevText = await getChapterText(bookId, prev.index)
    const end = Math.max(0, tokenizeChapter(prevText).words.length - (settings?.wordsPerFlash ?? 1))
    setChapterIndex(prev.index)
    setText(prevText)
    cursor.current = end
    setShown(end)
    void saveReadingPosition(bookId, prev.index, end)
    if (held.current === -1) setDirection(-1)
  }

  // Measure the flash field, and re-measure once the webfont lands — Barlow
  // Condensed is far narrower than the fallback, so a fit computed before it
  // loads would be needlessly small.
  useEffect(() => {
    const el = flashFieldRef.current
    if (!el) return
    const update = () => setFieldWidth(el.clientWidth)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    void document.fonts?.ready.then(update)
    return () => observer.disconnect()
  }, [book])

  // The flash loop. Each chunk schedules its own successor, so long words and
  // sentence endings can hold longer than the nominal wpm interval. When
  // rampEnabled, forward reading ramps from settings.wpm to settings.rampTo
  // over settings.rampSeconds, measured from when this hold began; otherwise
  // — like reverse, always — it stays flat at the base pace.
  useEffect(() => {
    if (direction === 0 || !settings || tokens.words.length === 0) return
    let timer: number | undefined
    const step = () => {
      const i = cursor.current
      if (direction === 1) {
        if (i >= tokens.words.length) { void advanceChapter(); return }
        const elapsed = Date.now() - holdStartedAt.current
        const wpmNow = rampedWpm(settings.wpm, settings.rampEnabled ? settings.rampTo : settings.wpm, settings.rampSeconds, elapsed)
        setLiveWpm(wpmNow)
        setRampElapsedMs(elapsed)
        const chunk = tokens.words.slice(i, i + settings.wordsPerFlash)
        setShown(i)
        cursor.current = i + chunk.length
        timer = window.setTimeout(step, flashDurationMs(chunk, wpmNow, settings.slowPunctuation))
      } else {
        if (i <= 0) { void retreatChapter(); return }
        const start = Math.max(0, i - settings.wordsPerFlash)
        setShown(start)
        cursor.current = start
        timer = window.setTimeout(step, (60000 / settings.wpm) * (i - start) * REVERSE_FACTOR)
      }
    }
    step()
    return () => window.clearTimeout(timer)
  }, [direction, tokens, settings])

  /** Shared by the release of a hold, an aborted gesture, and opening setup —
   *  all three mean "stop reading now", regardless of hold or tap mode. */
  function stopReading() {
    if (held.current === 0) return
    held.current = 0
    setDirection(0)
    cursor.current = shown
    if (chapterIndex != null) void saveReadingPosition(bookId, chapterIndex, shown)
  }

  function startDirection(dir: Exclude<Direction, 0>) {
    return (e: React.PointerEvent) => {
      if (tokens.words.length === 0) return
      // Capture so a finger drifting off the bar doesn't read as a release.
      e.currentTarget.setPointerCapture(e.pointerId)
      // Tap mode: pressing the already-active direction again is the "stop"
      // gesture; pressing the other one is "change your mind", same as hold
      // mode switching between REVERSE and READ mid-gesture.
      if (settings?.holdMode === 'tap' && held.current === dir) { stopReading(); return }
      held.current = dir
      setEdge(null)
      if (dir === 1) holdStartedAt.current = Date.now()
      // Resume from the word on screen, not one already queued in the timer.
      cursor.current = shown
      setDirection(dir)
    }
  }

  function endDirection() {
    // In tap mode the button is a toggle — releasing the tap must not also
    // pause it, or holding for tap-mode users would be indistinguishable from
    // tapping and it would never actually run continuously.
    if (settings?.holdMode === 'tap') return
    stopReading()
  }

  function rewind(sentences: number) {
    const target = rewindSentences(shown, tokens.sentenceStarts, sentences)
    cursor.current = target
    setShown(target)
    setEdge(null)
    if (chapterIndex != null) void saveReadingPosition(bookId, chapterIndex, target)
  }

  async function updateSettings(changes: Partial<ReaderSettings>) {
    setSettings(s => s ? { ...s, ...changes } : s)
    await saveReaderSettings(changes)
  }

  const changeWpm = (delta: number) => {
    if (!settings) return
    void updateSettings({ wpm: Math.max(WPM_MIN, Math.min(WPM_MAX, settings.wpm + delta)) })
  }

  if (!book || !settings || chapterIndex == null) return null

  const palette = readerPalette(settings.theme)
  const playing = direction !== 0
  const words = tokens.words
  const chunk = words.slice(shown, shown + settings.wordsPerFlash)
  const joined = chunk.join(' ')
  // Fixation mark: the recognition point of the chunk's middle word, so a
  // multi-word chunk is marked near its centre rather than inside its first
  // word — which would hang the rest of the chunk off to the right.
  const markWord = Math.floor((chunk.length - 1) / 2)
  const markIndex = chunk.slice(0, markWord).reduce((n, w) => n + w.length + 1, 0)
    + pivotIndex(chunk[markWord] ?? '')
  // The fixed-column layout only earns its keep for a single word: holding one
  // letter of a three-word group in the centre column pushes the group hard to
  // one side and forces a much smaller size for no fixation benefit. Multi-word
  // chunks are centred as a group, with the mark still tinted.
  const columnPivot = settings.alignPivot && chunk.length === 1

  // Two- and three-word chunks, and long single words, routinely exceed the
  // screen at the configured size — scale them down so a chunk is never cut off.
  const flashSize = fitFlashFontSize(
    joined,
    columnPivot ? markIndex : null,
    fieldWidth,
    settings.flashFontSize,
  )

  const [sentStart, sentEnd] = currentSentenceRange(shown, tokens.sentenceStarts, words.length)
  const sentence = words.slice(sentStart, sentEnd)
  const prevRange = previousSentenceRange(shown, tokens.sentenceStarts)
  const ghostSentence = prevRange ? words.slice(prevRange[0], prevRange[1]).join(' ') : ''

  const chapterPct = pct(shown, words.length)
  const overallPct = pct((chapter?.wordOffset ?? 0) + shown, book.wordCount)
  const wordsLeftInChapter = Math.max(0, words.length - shown)
  const wordsLeftInBook = Math.max(0, book.wordCount - ((chapter?.wordOffset ?? 0) + shown))
  const paceWpm = playing ? liveWpm || settings.wpm : settings.wpm
  const rampConfigured = settings.rampEnabled && settings.rampTo > settings.wpm
  const rampProgress = rampConfigured
    ? Math.max(0, Math.min(1, rampElapsedMs / (settings.rampSeconds * 1000)))
    : 0
  const rampBucket = Math.min(RAMP_BAR_HEIGHTS.length - 1, Math.floor(rampProgress * RAMP_BAR_HEIGHTS.length))

  const setupContext: SetupContext = {
    chapterTitle: chapter?.title ?? '',
    chapterNumber: (chapters.findIndex(c => c.index === chapterIndex)) + 1,
    chapterCount: chapters.length,
    chapterPct,
    minutesLeft: wordsLeftInChapter / settings.wpm,
    overallPct,
  }

  const stepper: React.CSSProperties = {
    background: 'none', border: `1px solid ${palette.hairline}`, borderRadius: 2,
    width: 30, height: 30, cursor: 'pointer', padding: 0,
    font: "600 16px/28px var(--ui-font)", color: palette.dim,
  }
  const rewindBtn: React.CSSProperties = {
    background: 'none', border: `1px solid ${palette.hairline}`, borderRadius: 2,
    padding: '8px 11px', cursor: 'pointer',
    font: "600 11px var(--ui-font)", letterSpacing: '.1em', color: palette.dim,
  }

  return (
    <div
      className="flex-1 min-h-0 flex flex-col"
      style={{
        fontFamily: 'var(--ic-font)', background: palette.bg,
        overflow: 'hidden',
        paddingBottom: 'var(--safe-bottom-ui)',
        userSelect: 'none', WebkitUserSelect: 'none',
      }}
    >
      <div className="flex-1 min-h-0 flex flex-col p-5 max-w-md mx-auto w-full">

        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, borderBottom: `1px solid ${palette.hairline}`, paddingBottom: 8 }}>
          <button onClick={() => navigate(`/read/${bookId}`)} style={{ background: 'none', border: 'none', color: palette.dim, cursor: 'pointer', padding: 0 }} aria-label="Back to reader">
            <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
              <polyline points="13,4 7,10 13,16" />
            </svg>
          </button>
          <p style={{
            margin: 0, flex: 1, minWidth: 0, font: "600 10px var(--ui-font)", letterSpacing: '.26em', color: palette.dim,
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>
            {book.title.toUpperCase()} · {(chapter?.title ?? '').toUpperCase()}
          </p>
          <p style={{ margin: 0, font: "600 10px var(--ui-font)", letterSpacing: '.18em', color: playing ? palette.accent : palette.dim, whiteSpace: 'nowrap' }}>
            {playing ? (rampConfigured ? `RAMP ${settings.wpm}→${settings.rampTo}` : 'READING') : 'PAUSED'}
          </p>
          {/* Setup opens in place — leaving the flash view to change a size
              or a colour and coming back would cost you your place. */}
          <SetupButton palette={palette} onClick={() => { stopReading(); setShowSetup(true) }} />
        </div>

        {/* Ghosted previous sentence above, flashed word, current sentence
            below — all three permanently on screen so the thread never
            disappears, not just while paused. */}
        <div className="flex-1 min-h-0" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 20 }}>
          <p style={{
            margin: 0, textAlign: 'center', font: "400 14px/1.5 var(--ui-font)", color: palette.faint,
            overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical',
          }}>
            {ghostSentence}
          </p>

          <div ref={flashFieldRef} style={{ position: 'relative', padding: '18px 0' }}>
            <div style={{ position: 'absolute', top: 0, left: '50%', width: 1, height: 12, background: palette.dim }} />
            <div style={{ position: 'absolute', bottom: 0, left: '50%', width: 1, height: 12, background: palette.dim }} />
            <div style={{ position: 'absolute', top: 11, left: 0, right: 0, height: 1, background: palette.hairline }} />
            <div style={{ position: 'absolute', bottom: 11, left: 0, right: 0, height: 1, background: palette.hairline }} />
            {columnPivot ? (
              <div style={{
                display: 'flex', alignItems: 'baseline',
                font: `600 ${flashSize}px/1.25 var(--ui-font)`, letterSpacing: '.01em',
              }}>
                <span style={{ flex: 1, textAlign: 'right', whiteSpace: 'pre', color: palette.text }}>{joined.slice(0, markIndex)}</span>
                <span style={{ color: palette.accent }}>{joined.slice(markIndex, markIndex + 1)}</span>
                <span style={{ flex: 1, textAlign: 'left', whiteSpace: 'pre', color: palette.text }}>{joined.slice(markIndex + 1)}</span>
              </div>
            ) : (
              <p style={{
                margin: 0, textAlign: 'center', whiteSpace: 'nowrap',
                font: `600 ${flashSize}px/1.25 var(--ui-font)`, letterSpacing: '.01em',
                color: palette.text,
              }}>
                {settings.alignPivot ? (
                  <>
                    {joined.slice(0, markIndex)}
                    <span style={{ color: palette.accent }}>{joined.slice(markIndex, markIndex + 1)}</span>
                    {joined.slice(markIndex + 1)}
                  </>
                ) : joined}
              </p>
            )}
          </div>

          <p style={{ margin: 0, textAlign: 'center', font: "400 15px/1.5 var(--ui-font)", color: palette.dim }}>
            {sentence.map((w, i) => {
              const idx = sentStart + i
              const isFlashed = idx >= shown && idx < shown + settings.wordsPerFlash
              return (
                <span key={i} style={isFlashed ? { color: palette.text, borderBottom: `1px solid ${palette.accent}` } : undefined}>
                  {w}{' '}
                </span>
              )
            })}
          </p>

          {edge && (
            <p style={{ margin: 0, textAlign: 'center', font: "600 12px var(--ui-font)", letterSpacing: '.18em', color: palette.accent }}>
              {edge === 'end' ? 'END OF BOOK' : 'START OF BOOK'}
            </p>
          )}
        </div>

        {/* Readouts */}
        <div style={{ borderTop: `1px solid ${palette.hairline}`, paddingTop: 12, flexShrink: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
            <span style={{ font: "500 10.5px var(--ui-font)", letterSpacing: '.18em', color: palette.dim }}>
              CH {String((chapters.findIndex(c => c.index === chapterIndex)) + 1).padStart(2, '0')} · {Math.round(chapterPct)}%
            </span>
            <span style={{ font: "500 10.5px var(--ui-font)", letterSpacing: '.18em', color: palette.dim }}>
              {formatDuration(wordsLeftInChapter / settings.wpm)} LEFT IN CHAPTER
            </span>
          </div>
          <div style={{
            position: 'relative', height: 7,
            borderBottom: `1px solid ${palette.faint}`,
            background: `repeating-linear-gradient(to right, ${palette.faint} 0 1px, transparent 1px 10%)`,
          }}>
            <div style={{ position: 'absolute', left: 0, bottom: 0, height: 3, width: `${chapterPct}%`, background: playing ? palette.accent : palette.text }} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 5 }}>
            <span style={{ font: "500 10.5px var(--ui-font)", letterSpacing: '.18em', color: palette.dim }}>
              BOOK {Math.round(overallPct)}%
            </span>
            <span style={{ font: "500 10.5px var(--ui-font)", letterSpacing: '.18em', color: palette.dim }}>
              {formatDuration(wordsLeftInBook / paceWpm)} AT THIS PACE
            </span>
          </div>
        </div>

        {/* While reading: warm-up ramp + live pace. While paused: base wpm
            stepper + discrete sentence jumps. */}
        {playing ? (
          rampConfigured ? (
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, marginTop: 14, flexShrink: 0 }}>
              <div style={{ flex: 1 }}>
                <p style={{ margin: '0 0 5px', font: "500 9.5px var(--ui-font)", letterSpacing: '.2em', color: palette.dim }}>
                  WARM-UP RAMP · {formatElapsed(rampElapsedMs)} IN
                </p>
                <div style={{ height: 22, display: 'flex', alignItems: 'flex-end', gap: 2 }}>
                  {RAMP_BAR_HEIGHTS.map((h, i) => (
                    <div key={i} style={{
                      flex: 1, height: `${h}%`,
                      background: i === rampBucket ? palette.accent : i < rampBucket ? palette.dim : palette.faint,
                    }} />
                  ))}
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <p style={{ margin: 0, font: "700 26px/1 var(--ui-font)", color: palette.accent }}>{liveWpm}</p>
                <p style={{ margin: 0, font: "500 9px var(--ui-font)", letterSpacing: '.2em', color: palette.dim }}>WPM NOW</p>
              </div>
            </div>
          ) : (
            <div style={{ textAlign: 'center', marginTop: 14, flexShrink: 0 }}>
              <p style={{ margin: 0, font: "700 26px/1 var(--ui-font)", color: palette.accent }}>{liveWpm}</p>
              <p style={{ margin: 0, font: "500 9px var(--ui-font)", letterSpacing: '.2em', color: palette.dim }}>WPM</p>
            </div>
          )
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 14, flexShrink: 0 }}>
            <button onClick={() => changeWpm(-WPM_STEP)} style={stepper}>−</button>
            <div style={{ textAlign: 'center', width: 52 }}>
              <p style={{ margin: 0, font: "700 20px/1 var(--ui-font)", color: palette.text }}>{settings.wpm}</p>
              <p style={{ margin: 0, font: "500 9px var(--ui-font)", letterSpacing: '.2em', color: palette.dim }}>BASE WPM</p>
            </div>
            <button onClick={() => changeWpm(WPM_STEP)} style={stepper}>+</button>
            <div style={{ flex: 1 }} />
            <button onClick={() => rewind(1)} style={rewindBtn}>« 1 SENT</button>
            <button onClick={() => rewind(2)} style={rewindBtn}>« 2 SENT</button>
          </div>
        )}

        {/* Reverse, hold/tap to read */}
        <div style={{ display: 'flex', gap: 8, marginTop: 12, flexShrink: 0 }}>
          <button
            onPointerDown={startDirection(-1)}
            onPointerUp={endDirection}
            onPointerCancel={stopReading}
            onContextMenu={e => e.preventDefault()}
            style={{
              width: '30%', padding: '24px 0', borderRadius: 2, cursor: 'pointer', touchAction: 'none',
              border: `1px solid ${direction === -1 ? palette.accent : palette.hairline}`,
              background: direction === -1 ? palette.accent : 'none',
              color: direction === -1 ? palette.bg : palette.dim,
              font: "700 12px var(--ui-font)", letterSpacing: '.16em',
            }}
          >
            « REVERSE
          </button>
          <button
            onPointerDown={startDirection(1)}
            onPointerUp={endDirection}
            onPointerCancel={stopReading}
            onContextMenu={e => e.preventDefault()}
            style={{
              flex: 1, padding: '24px 0', borderRadius: 2, cursor: 'pointer', touchAction: 'none',
              border: `1px solid ${direction === 1 ? palette.accent : palette.hairline}`,
              background: direction === 1 ? palette.accent : 'none',
              color: direction === 1 ? palette.bg : palette.text,
              font: "700 15px var(--ui-font)", letterSpacing: '.2em',
            }}
          >
            {direction === 1 ? 'READING' : settings.holdMode === 'tap' ? 'TAP TO READ' : 'HOLD TO READ'}
          </button>
        </div>

        {/* Hold / tap mode toggle */}
        <div style={{ display: 'flex', justifyContent: 'center', gap: 16, marginTop: 9, flexShrink: 0 }}>
          {(['hold', 'tap'] as const).map(mode => {
            const on = settings.holdMode === mode
            return (
              <button
                key={mode}
                onClick={() => updateSettings({ holdMode: mode })}
                style={{
                  background: 'none', border: 'none', cursor: 'pointer', padding: '0 0 2px',
                  font: "600 10.5px var(--ui-font)", letterSpacing: '.16em',
                  color: on ? palette.accent : palette.dim,
                  borderBottom: on ? `1px solid ${palette.accent}` : '1px solid transparent',
                }}
              >
                {mode === 'hold' ? 'HOLD MODE' : 'TAP MODE'}
              </button>
            )
          })}
        </div>
      </div>

      {showSetup && (
        <SetupSheet
          settings={settings}
          palette={palette}
          context={setupContext}
          topPercent={30}
          onChange={updateSettings}
          onClose={() => setShowSetup(false)}
        />
      )}
    </div>
  )
}
