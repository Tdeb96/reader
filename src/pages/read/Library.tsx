import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  getBooks, getChapters, getChapterText, bookProgressPct, deleteBook,
  type Book,
} from '../../db/database'
import { importEpub } from '../../lib/epub'
import { formatDuration, formatWordCount, tokenizeChapter, currentSentenceRange } from '../../lib/reading'
import { useReaderSettings } from '../../lib/useReaderSettings'
import { chromeSurface } from '../../lib/readingTheme'

interface BookRow {
  book: Book
  pct: number
  wordsLeft: number
}

interface ContinueInfo {
  book: Book
  pct: number
  chapterTitle: string
  snippet: string
}

export default function Library() {
  const navigate = useNavigate()
  const fileInput = useRef<HTMLInputElement>(null)
  const [rows, setRows] = useState<BookRow[] | null>(null)
  const [continueInfo, setContinueInfo] = useState<ContinueInfo | null>(null)
  // The library carries the reader's chosen scheme too, so opening a book in
  // Paper at midday doesn't flash a black screen on the way in. "Time left" is
  // quoted at the speed actually set, not a generic reading rate.
  const { settings, palette } = useReaderSettings()
  const wpm = settings?.wpm ?? 350
  const [importing, setImporting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null)

  useEffect(() => { load() }, [])

  async function load() {
    const books = await getBooks()
    const built = await Promise.all(books.map(async book => {
      const chapters = await getChapters(book.id!)
      const chapter = chapters.find(c => c.index === book.progressChapter)
      const wordsRead = (chapter?.wordOffset ?? 0) + book.progressWord
      return { book, chapters, chapter, pct: bookProgressPct(book, chapters), wordsLeft: Math.max(0, book.wordCount - wordsRead) }
    }))
    setRows(built.map(({ book, pct, wordsLeft }) => ({ book, pct, wordsLeft })))

    // getBooks() already sorts most-recently-opened first — books that were
    // only imported and never opened have no lastOpenedAt, so skip those.
    const top = built.find(b => b.book.lastOpenedAt)
    if (top) {
      const text = await getChapterText(top.book.id!, top.book.progressChapter)
      const tokens = tokenizeChapter(text)
      const [sentStart, sentEnd] = currentSentenceRange(top.book.progressWord, tokens.sentenceStarts, tokens.words.length)
      setContinueInfo({
        book: top.book,
        pct: top.pct,
        chapterTitle: top.chapter?.title ?? '',
        snippet: tokens.words.slice(sentStart, sentEnd).join(' '),
      })
    } else {
      setContinueInfo(null)
    }
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    // Reset immediately so re-picking the same file after a failure still fires.
    e.target.value = ''
    if (!file) return

    setError(null)
    setImporting(true)
    try {
      const bookId = await importEpub(file)
      await load()
      navigate(`/read/${bookId}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read that file.')
    } finally {
      setImporting(false)
    }
  }

  async function remove(bookId: number) {
    await deleteBook(bookId)
    setConfirmDelete(null)
    await load()
  }

  return (
    <div
      className="flex-1 p-5 max-w-md mx-auto w-full pb-8"
      style={{
        fontFamily: 'var(--ic-font)', background: palette.bg,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, paddingBottom: 8, marginBottom: 16, borderBottom: `1px solid ${palette.hairline}` }}>
        <button onClick={() => navigate('/')} style={{ background: 'none', border: 'none', color: palette.dim, cursor: 'pointer', padding: 0 }} aria-label="All apps">
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
            <polyline points="13,4 7,10 13,16" />
          </svg>
        </button>
        <div>
          <p style={{ margin: 0, font: "600 10.5px 'Barlow Condensed'", letterSpacing: '.28em', color: palette.dim }}>READING</p>
          <p style={{ margin: 0, font: "700 21px/1.1 'Barlow Condensed'", letterSpacing: '.02em', color: palette.text }}>LIBRARY</p>
        </div>
      </div>

      <input
        ref={fileInput}
        type="file"
        accept=".epub,application/epub+zip"
        onChange={onFile}
        style={{ display: 'none' }}
      />

      {continueInfo && (
        <div style={{
          border: `1px solid ${palette.hairline}`, borderRadius: 2, padding: '13px 14px 14px',
          background: chromeSurface(palette), marginBottom: 18,
        }}>
          <p style={{ margin: 0, font: "500 9px 'Barlow Condensed'", letterSpacing: '.24em', color: palette.dim }}>
            CONTINUE · {continueInfo.chapterTitle.toUpperCase()}
          </p>
          <p style={{ margin: '3px 0 0', font: "700 20px/1.05 'Barlow Condensed'", letterSpacing: '.02em', color: palette.text }}>
            {continueInfo.book.title.toUpperCase()}
          </p>
          {continueInfo.snippet && (
            <p style={{ margin: '6px 0 0', font: "400 13px/1.35 'Barlow Condensed'", color: palette.dim }}>
              …{continueInfo.snippet}
            </p>
          )}
          <div style={{
            position: 'relative', height: 7, marginTop: 11,
            borderBottom: `1px solid ${palette.faint}`,
            background: `repeating-linear-gradient(to right, ${palette.faint} 0 1px, transparent 1px 10%)`,
          }}>
            <div style={{ position: 'absolute', left: 0, bottom: 0, height: 3, width: `${continueInfo.pct}%`, background: palette.accent }} />
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <button
              onClick={() => navigate(`/read/${continueInfo.book.id}`)}
              style={{
                flex: 1, border: `1px solid ${palette.accent}`, borderRadius: 2, background: 'none',
                padding: '11px 0', textAlign: 'center', font: "700 12px 'Barlow Condensed'",
                letterSpacing: '.18em', color: palette.accent, cursor: 'pointer',
              }}
            >
              READ ▸
            </button>
            <button
              onClick={() => navigate(`/read/${continueInfo.book.id}/speed`)}
              style={{
                flex: 1, border: `1px solid ${palette.hairline}`, borderRadius: 2, background: 'none',
                padding: '11px 0', textAlign: 'center', font: "700 12px 'Barlow Condensed'",
                letterSpacing: '.18em', color: palette.dim, cursor: 'pointer',
              }}
            >
              FLASH ⚡
            </button>
          </div>
        </div>
      )}

      <button
        onClick={() => fileInput.current?.click()}
        disabled={importing}
        style={{
          width: '100%', background: 'none', cursor: importing ? 'default' : 'pointer',
          border: `1px dashed ${palette.hairline}`, borderRadius: 2, padding: '16px 0',
          font: "600 13px 'Barlow Condensed'", letterSpacing: '.18em',
          color: importing ? palette.accent : palette.text,
        }}
      >
        {importing ? 'IMPORTING…' : '+ IMPORT EPUB'}
      </button>

      {error && (
        <p style={{ margin: '10px 0 0', font: "500 12px 'Barlow Condensed'", letterSpacing: '.06em', color: 'var(--ic-redline)' }}>
          {error.toUpperCase()}
        </p>
      )}

      <div style={{ marginTop: 22 }}>
        <p style={{ margin: 0, font: "500 11px 'Barlow Condensed'", letterSpacing: '.24em', color: palette.dim }}>
          BOOKS {rows ? `· ${rows.length}` : ''}
        </p>

        {rows?.length === 0 && (
          <p style={{ padding: '30px 0', textAlign: 'center', font: "500 13px 'Barlow Condensed'", color: palette.dim }}>
            No books yet — import an EPUB to start.
          </p>
        )}

        {rows?.map(({ book, pct, wordsLeft }) => (
          <div key={book.id} style={{ borderTop: `1px solid ${palette.hairline}`, marginTop: 12, paddingTop: 12 }}>
            <button
              onClick={() => navigate(`/read/${book.id}`)}
              style={{ width: '100%', background: 'none', border: 'none', textAlign: 'left', cursor: 'pointer', padding: 0 }}
            >
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
                <span style={{ flex: 1, font: "700 19px/1.15 'Barlow Condensed'", letterSpacing: '.02em', color: palette.text }}>
                  {book.title.toUpperCase()}
                </span>
                <span style={{ font: "700 17px 'Barlow Condensed'", color: pct > 0 ? palette.accent : palette.dim }}>
                  {Math.round(pct)}%
                </span>
              </div>
              {book.author && (
                <p style={{ margin: '2px 0 0', font: "500 12px 'Barlow Condensed'", letterSpacing: '.1em', color: palette.dim }}>
                  {book.author.toUpperCase()}
                </p>
              )}
              <div style={{
                position: 'relative', height: 7, marginTop: 9,
                borderBottom: `1px solid ${palette.faint}`,
                background: `repeating-linear-gradient(to right, ${palette.faint} 0 1px, transparent 1px 10%)`,
              }}>
                <div style={{ position: 'absolute', left: 0, bottom: 0, height: 3, width: `${pct}%`, background: palette.accent }} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6 }}>
                <span style={{ font: "500 11px 'Barlow Condensed'", letterSpacing: '.12em', color: palette.dim }}>
                  {book.chapterCount} CHAPTERS · {formatWordCount(book.wordCount)} WORDS
                </span>
                <span style={{ font: "500 11px 'Barlow Condensed'", letterSpacing: '.12em', color: palette.dim }}>
                  {formatDuration(wordsLeft / wpm)} LEFT
                </span>
              </div>
            </button>

            <div style={{ display: 'flex', gap: 18, marginTop: 10 }}>
              <button
                onClick={() => navigate(`/read/${book.id}/speed`)}
                style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', font: "600 11px 'Barlow Condensed'", letterSpacing: '.14em', color: palette.accent }}
              >
                SPEED READ
              </button>
              <div style={{ flex: 1 }} />
              {confirmDelete === book.id ? (
                <>
                  <button
                    onClick={() => setConfirmDelete(null)}
                    style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', font: "600 11px 'Barlow Condensed'", letterSpacing: '.14em', color: palette.dim }}
                  >
                    CANCEL
                  </button>
                  <button
                    onClick={() => remove(book.id!)}
                    style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', font: "600 11px 'Barlow Condensed'", letterSpacing: '.14em', color: 'var(--ic-redline)' }}
                  >
                    CONFIRM DELETE
                  </button>
                </>
              ) : (
                <button
                  onClick={() => setConfirmDelete(book.id!)}
                  style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', font: "600 11px 'Barlow Condensed'", letterSpacing: '.14em', color: palette.dim }}
                >
                  DELETE
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
