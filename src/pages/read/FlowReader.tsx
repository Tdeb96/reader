// Flow mode: the third way to read a book, alongside normal reading and the
// RSVP speed reader. Full paragraph text stays on screen — unlike the speed
// reader, nothing is reduced to a single flashed word — but the page scrolls
// itself at a steady pace, so there's nothing to swipe or hold. It sits
// between the other two: still real sentences and paragraphs like normal
// reading, but hands-free and rhythmic like the speed reader.
//
// Position is derived, not measured: because this view drives the scroll
// itself rather than reading it back from a user's gesture, the current word
// is just the pace integrated over time (cursorWordRef), with no need to
// scan paragraph DOM rects the way the normal reader's manual-scroll tracking
// does. Pausing lets the browser's native scroll take over — the user can
// look around freely — and resuming re-reads cursorWordRef from wherever the
// scroll actually is, so a manual look-back isn't lost when play resumes.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  db, getChapters, getChapterText, getOrCreateReaderSettings, saveReaderSettings,
  saveReadingPosition, noteBookLoaded, type Book, type BookChapter, type ReaderSettings,
} from '../../db/database'
import { tokenizeChapter, currentSentenceRange, sentenceNumber, pct, formatDuration } from '../../lib/reading'
import { readerPalette, highlightTint } from '../../lib/readingTheme'
import SetupSheet, { SetupButton, type SetupContext } from '../../components/read/SetupSheet'
import BionicText from '../../components/read/BionicText'

const WPM_STEP = 10
const WPM_MIN = 80
const WPM_MAX = 400

export default function FlowReader() {
  const { bookId: bookIdParam } = useParams()
  const bookId = Number(bookIdParam)
  const navigate = useNavigate()

  const [book, setBook] = useState<Book | null>(null)
  const [chapters, setChapters] = useState<BookChapter[]>([])
  const [chapterIndex, setChapterIndex] = useState<number | null>(null)
  const [text, setText] = useState<string | null>(null)
  const [settings, setSettings] = useState<ReaderSettings | null>(null)
  const [playing, setPlaying] = useState(false)
  const [wordIndex, setWordIndex] = useState(0)
  const [edge, setEdge] = useState<'start' | 'end' | null>(null)
  const [showSetup, setShowSetup] = useState(false)

  const scrollRef = useRef<HTMLDivElement>(null)
  const paraRefs = useRef<(HTMLParagraphElement | null)[]>([])
  const markerRef = useRef<HTMLSpanElement>(null)
  // The scroll-driving state lives in refs, not React state: the animation
  // loop runs every frame and must never wait on a re-render.
  const cursorWordRef = useRef(0)
  const pxPerWordRef = useRef(0)
  const rafRef = useRef<number | undefined>(undefined)
  const lastFrameRef = useRef(0)
  const settingsRef = useRef<ReaderSettings | null>(null)
  const positionRef = useRef({ chapterIndex: 0, wordIndex: 0 })
  // false until the book's saved position is loaded: a screen closed before that has nothing to save
  const readyRef = useRef(false)

  const tokens = useMemo(() => tokenizeChapter(text ?? ''), [text])
  const chapter = chapters.find(c => c.index === chapterIndex)

  useEffect(() => { settingsRef.current = settings }, [settings])
  useEffect(() => {
    if (chapterIndex != null) { positionRef.current = { chapterIndex, wordIndex }; readyRef.current = true }
  }, [chapterIndex, wordIndex])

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
    setWordIndex(startWord)
    cursorWordRef.current = startWord
  }

  useEffect(() => { load() }, [bookId])

  useEffect(() => {
    if (chapterIndex == null) return
    let cancelled = false
    setText(null)
    getChapterText(bookId, chapterIndex).then(t => { if (!cancelled) setText(t) })
    return () => { cancelled = true }
  }, [bookId, chapterIndex])

  // Calibrate pixels-per-word from the rendered chapter's actual height —
  // approximate (paragraph spacing and headings aren't pure word-density),
  // but close enough that a steady wpm reads as a steady scroll. Re-measures
  // on resize and once the webfont lands, same as the speed reader's field
  // width — Barlow Condensed is narrower than the fallback it replaces.
  useEffect(() => {
    const el = scrollRef.current
    if (!el || text == null || tokens.words.length === 0) return
    const measure = () => { pxPerWordRef.current = el.scrollHeight / tokens.words.length }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    void document.fonts?.ready.then(measure)
    return () => observer.disconnect()
  }, [text, tokens])

  async function advanceChapter() {
    setPlaying(false)
    const next = chapters.find(c => c.index > (chapterIndex ?? 0))
    if (!next) { setEdge('end'); return }
    setChapterIndex(next.index)
    setWordIndex(0)
    cursorWordRef.current = 0
    void saveReadingPosition(bookId, next.index, 0)
    setPlaying(true)
  }

  // The animation loop. Advances cursorWordRef by the configured pace every
  // frame and scrolls straight to the matching pixel offset — no easing, no
  // scrollIntoView, since either would fight a loop that already runs every
  // frame. React state (wordIndex, for the sentence highlight and the % / time
  // readouts) is synced on a slower interval so a highlight re-render doesn't
  // happen 60 times a second for no visible benefit.
  useEffect(() => {
    // tokens.words.length === 0 also covers the moment right after advancing
    // a chapter, while its text is still being fetched — without this guard
    // the end-of-chapter check below (cursor >= word count) would misread
    // "not loaded yet" as "already finished" and cascade straight through
    // every remaining chapter before any of them actually render.
    if (!playing || tokens.words.length === 0) return
    const el = scrollRef.current
    if (!el) return
    lastFrameRef.current = performance.now()

    const tick = (now: number) => {
      const dt = (now - lastFrameRef.current) / 1000
      lastFrameRef.current = now
      const wpm = settingsRef.current?.flowWpm ?? 220
      cursorWordRef.current += (wpm / 60) * dt

      if (cursorWordRef.current >= tokens.words.length) {
        void advanceChapter()
        return
      }
      const top = cursorWordRef.current * pxPerWordRef.current
      el.scrollTop = Math.min(top, el.scrollHeight - el.clientHeight)
      rafRef.current = requestAnimationFrame(tick)
    }
    rafRef.current = requestAnimationFrame(tick)

    const syncState = window.setInterval(() => {
      const w = Math.floor(cursorWordRef.current)
      setWordIndex(w)
      void saveReadingPosition(bookId, positionRef.current.chapterIndex, w)
    }, 400)

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current)
      window.clearInterval(syncState)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, tokens, bookId])

  function togglePlaying() {
    if (tokens.words.length === 0) return
    if (playing) {
      // Save exactly where the loop left off, then hand scrolling back to
      // the browser so a pause can be used to look around freely.
      const w = Math.floor(cursorWordRef.current)
      setWordIndex(w)
      void saveReadingPosition(bookId, chapterIndex ?? 0, w)
      setPlaying(false)
    } else {
      // Resume from wherever the view actually is — if a paused look-around
      // scrolled elsewhere, that's the read position now, not the old mark.
      // wordIndex is synced here too, not just cursorWordRef: the sentence
      // count, %, and "left in chapter" readouts all read wordIndex, and
      // without this they'd keep showing the pre-pause position for up to
      // 400ms (the next sync tick) instead of updating the instant play resumes.
      const el = scrollRef.current
      if (el && pxPerWordRef.current > 0) {
        const w = Math.max(0, Math.min(tokens.words.length - 1, el.scrollTop / pxPerWordRef.current))
        cursorWordRef.current = w
        setWordIndex(Math.floor(w))
      }
      setEdge(null)
      setPlaying(true)
    }
  }

  // While paused, the design lets the reader scroll around freely to look
  // back at something (see the module comment) — but nothing was keeping
  // the bottom bar's sentence count, %, and "left in chapter" in sync with
  // that scrolling, so they sat frozen at wherever playback happened to stop
  // and read as wrong for as long as the pause lasted. This mirrors the
  // resume-time recompute above, just driven by scroll events instead of
  // the play button.
  useEffect(() => {
    if (playing) return
    const el = scrollRef.current
    if (!el) return
    let raf: number | undefined
    const onScroll = () => {
      if (raf != null) return
      raf = requestAnimationFrame(() => {
        raf = undefined
        if (pxPerWordRef.current <= 0 || tokens.words.length === 0) return
        const w = Math.max(0, Math.min(tokens.words.length - 1, Math.round(el.scrollTop / pxPerWordRef.current)))
        cursorWordRef.current = w
        setWordIndex(w)
      })
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      el.removeEventListener('scroll', onScroll)
      if (raf != null) cancelAnimationFrame(raf)
    }
  }, [playing, tokens])

  async function updateSettings(changes: Partial<ReaderSettings>) {
    setSettings(s => s ? { ...s, ...changes } : s)
    await saveReaderSettings(changes)
  }

  function changeWpm(delta: number) {
    if (!settings) return
    void updateSettings({ flowWpm: Math.max(WPM_MIN, Math.min(WPM_MAX, settings.flowWpm + delta)) })
  }

  // Backstop saves: leaving the page, and the app being backgrounded. Reads
  // positionRef rather than cursorWordRef — the sync interval keeps it within
  // 400ms of the live scroll position while playing, and togglePlaying writes
  // it directly on pause, so it's always close enough without this effect
  // needing to know whether playback is currently running.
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

  if (!book || chapterIndex == null || !settings) return null
  const palette = readerPalette(settings.theme)
  const highlight = highlightTint(palette)

  // wordIndex is already chapter-relative (Book.progressWord is "word index
  // *within* that chapter") — only overallPct, a book-wide position, needs
  // wordOffset added. Subtracting it again here double-counts it, which
  // happens to cancel out in chapter 1 (wordOffset === 0) and gets more
  // wrong every chapter after that.
  const overallPct = pct((chapter?.wordOffset ?? 0) + wordIndex, book.wordCount)
  const wordsLeftInChapter = Math.max(0, (chapter?.wordCount ?? 0) - wordIndex)
  const minutesLeftInChapter = wordsLeftInChapter / settings.flowWpm
  const chapterPct = pct(wordIndex, chapter?.wordCount ?? 1)

  const [sentStart, sentEnd] = currentSentenceRange(wordIndex, tokens.sentenceStarts, tokens.words.length)
  const { index: sentIndex, total: sentTotal } = sentenceNumber(wordIndex, tokens.sentenceStarts)

  const setupContext: SetupContext = {
    chapterTitle: chapter?.title ?? '',
    chapterNumber: (chapters.findIndex(c => c.index === chapterIndex)) + 1,
    chapterCount: chapters.length,
    chapterPct,
    minutesLeft: minutesLeftInChapter,
    overallPct,
  }

  return (
    <div
      className="flex-1 min-h-0 flex flex-col"
      style={{ fontFamily: 'var(--ic-font)', background: palette.bg, position: 'relative' }}
    >
      <div style={{
        position: 'sticky', top: 0, zIndex: 5, background: palette.bg,
        padding: '10px 22px 0',
      }}>
        <div className="max-w-md mx-auto w-full" style={{ display: 'flex', alignItems: 'center', gap: 11, marginBottom: 16 }}>
          <button onClick={() => navigate(`/read/${bookId}`)} style={{ background: 'none', border: 'none', color: palette.dim, cursor: 'pointer', padding: 0 }} aria-label="Back to reader">
            <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
              <polyline points="13,4 7,10 13,16" />
            </svg>
          </button>
          <span style={{ flex: 1, font: "600 10px var(--ui-font)", letterSpacing: '.26em', color: palette.dim, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {(chapter?.title ?? '').toUpperCase()}
          </span>
          <span style={{ font: "600 10px var(--ui-font)", letterSpacing: '.18em', color: playing ? palette.accent : palette.dim, whiteSpace: 'nowrap' }}>
            {playing ? 'FLOWING' : 'PAUSED'}
          </span>
          <SetupButton palette={palette} onClick={() => { setPlaying(false); setShowSetup(true) }} />
        </div>
      </div>

      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto" onClick={togglePlaying}>
        <div className="p-5 pt-0 max-w-md mx-auto w-full pb-8">
          {text == null ? (
            <p style={{ font: "500 13px var(--ui-font)", letterSpacing: '.16em', color: palette.dim }}>LOADING…</p>
          ) : (
            tokens.paragraphs.map((p, i) => {
              const isRead = p.end <= sentStart
              const holdsMark = sentStart >= p.start && sentStart < p.end
              const beforeWords = holdsMark ? tokens.words.slice(p.start, sentStart) : null
              const afterWords = holdsMark ? tokens.words.slice(sentEnd, p.end) : null
              return (
                <p
                  key={i}
                  ref={el => { paraRefs.current[i] = el }}
                  style={{
                    margin: `0 0 ${settings.paragraphSpacing}px`,
                    font: `400 ${settings.readerFontSize}px/${settings.lineHeight / 100} var(--ui-font)`,
                    letterSpacing: '.01em',
                    textAlign: settings.justify ? 'justify' : 'left',
                    color: isRead ? palette.dim : palette.text,
                  }}
                >
                  {holdsMark ? (
                    <>
                      {beforeWords && beforeWords.length > 0 && (
                        <><BionicText words={beforeWords} bionic={settings.bionicReading} />{' '}</>
                      )}
                      <span ref={markerRef} style={{ background: highlight }}>
                        <BionicText words={tokens.words.slice(sentStart, sentEnd)} bionic={settings.bionicReading} />
                      </span>
                      {afterWords && afterWords.length > 0 && (
                        <>{' '}<BionicText words={afterWords} bionic={settings.bionicReading} /></>
                      )}
                    </>
                  ) : (
                    <BionicText words={tokens.words.slice(p.start, p.end)} bionic={settings.bionicReading} />
                  )}
                </p>
              )
            })
          )}
          {edge === 'end' && (
            <p style={{ margin: '20px 0 0', textAlign: 'center', font: "600 12px var(--ui-font)", letterSpacing: '.18em', color: palette.accent }}>
              END OF BOOK
            </p>
          )}
        </div>
      </div>

      <div style={{
        flexShrink: 0, borderTop: `1px solid ${palette.hairline}`,
        background: palette.bg,
        padding: '11px 16px',
        paddingBottom: 'max(var(--safe-bottom-ui), 11px)',
      }}>
        <div className="max-w-md mx-auto w-full">
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
            <span style={{ font: "500 10.5px var(--ui-font)", letterSpacing: '.18em', color: palette.dim }}>
              SENTENCE {sentIndex} OF {sentTotal} · {Math.round(overallPct)}%
            </span>
            <span style={{ font: "500 10.5px var(--ui-font)", letterSpacing: '.18em', color: palette.dim }}>
              {formatDuration(minutesLeftInChapter)} LEFT IN CHAPTER
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button
              onClick={() => changeWpm(-WPM_STEP)}
              style={{ width: 30, height: 30, flexShrink: 0, border: `1px solid ${palette.hairline}`, background: 'none', color: palette.dim, cursor: 'pointer', font: "600 16px/28px var(--ui-font)" }}
            >
              −
            </button>
            <div style={{ width: 54, textAlign: 'center', flexShrink: 0 }}>
              <p style={{ margin: 0, font: "700 17px/1 var(--ui-font)", color: palette.text }}>{settings.flowWpm}</p>
              <p style={{ margin: 0, font: "500 8.5px var(--ui-font)", letterSpacing: '.14em', color: palette.dim }}>WPM</p>
            </div>
            <button
              onClick={() => changeWpm(WPM_STEP)}
              style={{ width: 30, height: 30, flexShrink: 0, border: `1px solid ${palette.hairline}`, background: 'none', color: palette.dim, cursor: 'pointer', font: "600 16px/28px var(--ui-font)" }}
            >
              +
            </button>
            <button
              onClick={togglePlaying}
              style={{
                flex: 1, height: 46, cursor: 'pointer',
                border: `1px solid ${playing ? palette.hairline : palette.accent}`,
                background: playing ? 'none' : palette.accent,
                color: playing ? palette.text : palette.bg,
                font: "700 13px var(--ui-font)", letterSpacing: '.2em',
              }}
            >
              {playing ? 'PAUSE' : edge === 'end' ? 'RESTART' : 'FLOW ▸'}
            </button>
          </div>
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
