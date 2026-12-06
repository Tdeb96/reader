// Normal reading view. Position is a (chapter, word) pair, the exact same
// coordinate the speed reader uses — scroll here, hit FLASH, and the words
// start flashing from the sentence you were looking at.
//
// The only permanent chrome is the bottom "you are here" strip: it names the
// current sentence and is the one-tap way into the flash view, so it has to
// be right every time, not just when you remember to check it.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  db, getChapters, getChapterText, getOrCreateReaderSettings, saveReaderSettings,
  saveReadingPosition, noteBookLoaded, type Book, type BookChapter, type ReaderSettings,
} from '../../db/database'
import {
  tokenizeChapter, formatWordCount, wordIndexAtCharOffset,
  currentSentenceRange, sentenceNumber, pct,
} from '../../lib/reading'
import { readerPalette, highlightTint } from '../../lib/readingTheme'
import SetupSheet, { SetupButton, type SetupContext } from '../../components/read/SetupSheet'
import PartialSheet from '../../components/read/PartialSheet'
import BionicText from '../../components/read/BionicText'

export default function Reader() {
  const { bookId: bookIdParam } = useParams()
  const bookId = Number(bookIdParam)
  const navigate = useNavigate()

  const [book, setBook] = useState<Book | null>(null)
  const [chapters, setChapters] = useState<BookChapter[]>([])
  const [chapterIndex, setChapterIndex] = useState<number | null>(null)
  const [text, setText] = useState<string | null>(null)
  const [wordIndex, setWordIndex] = useState(0)
  const [settings, setSettings] = useState<ReaderSettings | null>(null)
  const [showContents, setShowContents] = useState(false)
  const [showSetup, setShowSetup] = useState(false)
  // Word to scroll to once the chapter's paragraphs are on screen — set when
  // opening the book at its saved position or jumping to another chapter.
  const [pendingScrollWord, setPendingScrollWord] = useState<number | null>(null)

  // The page scrolls inside its own container, not the window — the shell is a
  // fixed-height flex column so the document itself never scrolls.
  const scrollRef = useRef<HTMLDivElement>(null)
  const paraRefs = useRef<(HTMLParagraphElement | null)[]>([])
  // The marked sentence itself, so scrolling can tell whether you've read past it.
  const markerRef = useRef<HTMLSpanElement>(null)
  // The saver reads through refs so the scroll listener and the unmount
  // cleanup never capture a stale position.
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
    setChapterIndex(startChapter)
    setWordIndex(startChapter === b.progressChapter ? b.progressWord : 0)
    setPendingScrollWord(startChapter === b.progressChapter ? b.progressWord : 0)
  }

  useEffect(() => { load() }, [bookId])

  // Load the chapter's text whenever the chapter changes.
  useEffect(() => {
    if (chapterIndex == null) return
    let cancelled = false
    setText(null)
    getChapterText(bookId, chapterIndex).then(t => { if (!cancelled) setText(t) })
    return () => { cancelled = true }
  }, [bookId, chapterIndex])

  useEffect(() => {
    if (chapterIndex != null) { positionRef.current = { chapterIndex, wordIndex }; readyRef.current = true }
  }, [chapterIndex, wordIndex])

  // Scroll to the saved position once its paragraph actually exists.
  useEffect(() => {
    if (pendingScrollWord == null || text == null) return
    if (pendingScrollWord === 0) {
      scrollRef.current?.scrollTo({ top: 0 })
      setPendingScrollWord(null)
      return
    }
    // Centre the marked sentence itself where possible, so opening the book
    // puts the exact spot the speed reader left off on in front of you.
    const idx = tokens.paragraphs.findIndex(p => p.end > pendingScrollWord)
    const el = markerRef.current ?? (idx >= 0 ? paraRefs.current[idx] : null)
    if (el) el.scrollIntoView({ block: 'center' })
    setPendingScrollWord(null)
  }, [pendingScrollWord, text, tokens])

  // Track the topmost paragraph still on screen as the reading position, and
  // persist it — this is what makes "close the book, come back later" work
  // without the reader ever pressing anything.
  useEffect(() => {
    const scroller = scrollRef.current
    if (text == null || !scroller) return
    let timer: number | undefined
    const onScroll = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        // "Topmost visible" is relative to the scroll container.
        const cutoff = scroller.getBoundingClientRect().top + 40
        // The marked sentence is the saved position, and scrolling around must
        // not move it — otherwise tapping a word, glancing up and coming back
        // would silently hand the speed reader a different word. Reading
        // *past* the mark does carry it along, which is what keeps "close it
        // and come back later" working without ever tapping.
        const mark = markerRef.current?.getBoundingClientRect()
        if (mark && mark.bottom >= cutoff) return
        const idx = paraRefs.current.findIndex(el => el && el.getBoundingClientRect().bottom > cutoff)
        if (idx < 0) return
        const para = tokens.paragraphs[idx]
        if (!para) return
        setWordIndex(para.start)
        void saveReadingPosition(bookId, positionRef.current.chapterIndex, para.start)
      }, 250)
    }
    scroller.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.clearTimeout(timer)
      scroller.removeEventListener('scroll', onScroll)
    }
  }, [bookId, text, tokens])

  // Backstop saves: leaving the page, and the app being backgrounded (on iOS
  // a PWA can be killed from the background without unmounting anything).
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

  function goToChapter(index: number) {
    setShowContents(false)
    setChapterIndex(index)
    setWordIndex(0)
    setPendingScrollWord(0)
    void saveReadingPosition(bookId, index, 0)
  }

  async function updateSettings(changes: Partial<ReaderSettings>) {
    setSettings(s => s ? { ...s, ...changes } : s)
    await saveReaderSettings(changes)
  }

  function setPosition(word: number) {
    setWordIndex(word)
    if (chapterIndex != null) void saveReadingPosition(bookId, chapterIndex, word)
  }

  /** Move the mark to the exact word that was tapped. The paragraph is plain
   *  text rather than a span per word — a chapter is thousands of words — so
   *  the tap point is turned into a caret offset and then into a word index. */
  function markTappedWord(e: React.MouseEvent<HTMLParagraphElement>, paraIndex: number) {
    const para = tokens.paragraphs[paraIndex]
    if (!para) return
    const el = e.currentTarget
    const doc = document as Document & {
      caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null
      caretRangeFromPoint?: (x: number, y: number) => Range | null
    }

    let node: Node | null = null
    let offset = 0
    const pos = doc.caretPositionFromPoint?.(e.clientX, e.clientY)
    if (pos) { node = pos.offsetNode; offset = pos.offset }
    else {
      const range = doc.caretRangeFromPoint?.(e.clientX, e.clientY)
      if (range) { node = range.startContainer; offset = range.startOffset }
    }
    // No caret API (or a tap in the paragraph's margin): fall back to its start.
    if (!node || !el.contains(node)) { setPosition(para.start); return }

    // Character offset within the whole paragraph, which may be split into
    // three nodes when it holds the mark.
    const measure = document.createRange()
    measure.setStart(el, 0)
    measure.setEnd(node, offset)
    const charOffset = measure.toString().length

    setPosition(para.start + wordIndexAtCharOffset(para.text, charOffset))
  }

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
  const minutesLeftInChapter = wordsLeftInChapter / settings.wpm
  const chapterPct = pct(wordIndex, chapter?.wordCount ?? 1)
  const prev = chapters.filter(c => c.index < chapterIndex).pop()
  const next = chapters.find(c => c.index > chapterIndex)

  const [sentStart, sentEnd] = currentSentenceRange(wordIndex, tokens.sentenceStarts, tokens.words.length)
  const currentSentenceText = tokens.words.slice(sentStart, sentEnd).join(' ')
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
      {/* Simplified header: where you are and the way into Contents. No
          progress bar — the % is enough, and the bottom strip carries the
          rest of the instrumentation. */}
      <div style={{
        position: 'sticky', top: 0, zIndex: 5, background: palette.bg,
        padding: '10px 22px 0',
      }}>
        <div className="max-w-md mx-auto w-full" style={{ display: 'flex', alignItems: 'center', gap: 11, marginBottom: 16 }}>
          <button onClick={() => navigate('/read')} style={{ background: 'none', border: 'none', color: palette.dim, cursor: 'pointer', padding: 0 }} aria-label="Library">
            <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
              <polyline points="13,4 7,10 13,16" />
            </svg>
          </button>
          <span style={{ flex: 1, font: "600 10px var(--ui-font)", letterSpacing: '.26em', color: palette.dim, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {(chapter?.title ?? '').toUpperCase()}
          </span>
          <span style={{ font: "500 10px var(--ui-font)", letterSpacing: '.18em', color: palette.dim, whiteSpace: 'nowrap' }}>
            {Math.round(overallPct)}% · {Math.round(minutesLeftInChapter)}M LEFT
          </span>
          <button
            onClick={() => setShowContents(true)}
            style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', font: "600 10px var(--ui-font)", letterSpacing: '.18em', color: palette.accent }}
          >
            CONTENTS
          </button>
        </div>
      </div>

      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto">
        <div className="p-5 pt-0 max-w-md mx-auto w-full pb-8">
          {text == null ? (
            <p style={{ font: "500 13px var(--ui-font)", letterSpacing: '.16em', color: palette.dim }}>LOADING…</p>
          ) : (
            <>
              {tokens.paragraphs.map((p, i) => {
                const isRead = p.end <= sentStart
                const holdsMark = sentStart >= p.start && sentStart < p.end
                // Only the paragraph holding the marked sentence is split up;
                // the rest stay as a single BionicText run (a single text
                // node when bionic is off), which is what keeps a 5,000-word
                // chapter cheap to render. A sentence never spans a paragraph
                // break — tokenizeChapter forces one there too.
                const beforeWords = holdsMark ? tokens.words.slice(p.start, sentStart) : null
                const afterWords = holdsMark ? tokens.words.slice(sentEnd, p.end) : null
                return (
                  <p
                    key={i}
                    ref={el => { paraRefs.current[i] = el }}
                    onClick={e => markTappedWord(e, i)}
                    style={{
                      margin: `0 0 ${settings.paragraphSpacing}px`, cursor: 'pointer',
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
              })}

              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, borderTop: `1px solid ${palette.hairline}`, marginTop: 20, paddingTop: 14 }}>
                <button
                  onClick={() => prev && goToChapter(prev.index)}
                  disabled={!prev}
                  style={{ background: 'none', border: 'none', padding: 0, cursor: prev ? 'pointer' : 'default', opacity: prev ? 1 : .25, font: "600 12px var(--ui-font)", letterSpacing: '.14em', color: palette.text }}
                >
                  ‹ PREVIOUS
                </button>
                <button
                  onClick={() => next && goToChapter(next.index)}
                  disabled={!next}
                  style={{ background: 'none', border: 'none', padding: 0, cursor: next ? 'pointer' : 'default', opacity: next ? 1 : .25, font: "600 12px var(--ui-font)", letterSpacing: '.14em', color: palette.text }}
                >
                  NEXT ›
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* You-are-here strip — the only permanent chrome, and the one-tap way
          into the flash view. It names the exact sentence so FLASH always
          starts on the line you were actually reading, not a paragraph away. */}
      <div style={{
        flexShrink: 0, borderTop: `1px solid ${palette.hairline}`,
        background: palette.bg,
        padding: '11px 16px',
        paddingBottom: 'max(var(--safe-bottom-ui), 11px)',
      }}>
        <div className="max-w-md mx-auto w-full" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <p style={{ margin: 0, font: "500 9px var(--ui-font)", letterSpacing: '.24em', color: palette.dim }}>
              YOU ARE HERE · SENTENCE {sentIndex} OF {sentTotal}
            </p>
            <p style={{
              margin: '2px 0 0', font: "400 14px/1.35 var(--ui-font)", color: palette.text,
              display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
            }}>
              {currentSentenceText}
            </p>
          </div>
          <button
            onClick={() => navigate(`/read/${bookId}/speed`)}
            style={{
              width: 56, height: 46, flexShrink: 0, cursor: 'pointer',
              border: `1px solid ${palette.accent}`, background: 'none',
              display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2,
            }}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke={palette.accent} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M13 2L4 14h6l-1 8 9-12h-6z" />
            </svg>
            <span style={{ font: "700 9px var(--ui-font)", letterSpacing: '.14em', color: palette.accent }}>FLASH</span>
          </button>
          <div style={{ width: 46, height: 46, flexShrink: 0, border: `1px solid ${palette.hairline}`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <SetupButton palette={palette} onClick={() => setShowSetup(true)} />
          </div>
        </div>
      </div>

      {showContents && (
        <PartialSheet palette={palette} topPercent={16} onClose={() => setShowContents(false)}>
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', borderBottom: `1px solid ${palette.hairline}`, paddingBottom: 9 }}>
            <p style={{ margin: 0, font: "700 17px/1 var(--ui-font)", letterSpacing: '.06em', color: palette.text }}>CONTENTS</p>
            <span style={{ font: "600 11px var(--ui-font)", letterSpacing: '.16em', color: palette.dim }}>{chapters.length} CHAPTERS</span>
          </div>
          {chapters.map(c => (
            <button
              key={c.index}
              onClick={() => goToChapter(c.index)}
              style={{
                width: '100%', display: 'flex', gap: 10, alignItems: 'baseline', textAlign: 'left',
                background: 'none', border: 'none', cursor: 'pointer',
                borderBottom: `1px solid ${palette.hairline}`, padding: '11px 0',
              }}
            >
              <span style={{ width: 24, font: "500 11px var(--ui-font)", color: c.index === chapterIndex ? palette.accent : palette.dim }}>
                {String(c.index + 1).padStart(2, '0')}
              </span>
              <span style={{ flex: 1, font: "600 14px/1.25 var(--ui-font)", letterSpacing: '.04em', color: c.index === chapterIndex ? palette.accent : palette.text }}>
                {c.title.toUpperCase()}
              </span>
              <span style={{ font: "500 11px var(--ui-font)", color: palette.dim }}>
                {formatWordCount(c.wordCount)}
              </span>
            </button>
          ))}
        </PartialSheet>
      )}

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
