import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  getBooks, getChapters, getChapterText, bookProgressPct,
  type Book,
} from '../../db/database'
import { importEpub } from '../../lib/epub'
import { syncLibrary, deleteEverywhere, importBlocExport, syncState, SYNC_EVENT, type SyncState } from '../../lib/sync'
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

  const [sync, setSync] = useState<SyncState>(syncState())
  const blocInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    load()
    syncLibrary().then(changed => { if (changed) load() })
    const onSync = (e: Event) => { setSync((e as CustomEvent).detail); if ((e as CustomEvent).detail === 'synced') load() }
    window.addEventListener(SYNC_EVENT, onSync)
    return () => window.removeEventListener(SYNC_EVENT, onSync)
  }, [])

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
      await syncLibrary()   // uploads it to the home server
      await load()
      navigate(`/read/${bookId}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read that file.')
    } finally {
      setImporting(false)
    }
  }

  async function remove(bookId: number) {
    const book = rows?.find(r => r.book.id === bookId)?.book
    try {
      if (book) await deleteEverywhere(book)
    } catch (err) {
      setError(`Could not delete: ${err instanceof Error ? err.message : 'the home server is unreachable'}`)
    }
    setConfirmDelete(null)
    await load()
  }

  async function onBlocFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setError(null); setImporting(true)
    try {
      const n = await importBlocExport(file)
      await load()
      setError(`Imported ${n} book${n === 1 ? '' : 's'} from Bloc.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not import that file.')
    } finally {
      setImporting(false)
    }
  }

  const syncLabel = sync === 'synced' ? 'Synced with the home server' : sync === 'syncing' ? 'Syncing…' : 'Offline — showing this device’s copy'
  const muted = 'rgba(232,238,250,.62)'

  return (
    <div className="flex-1 w-full mx-auto" style={{ maxWidth: 640, padding: '22px 16px 28px', fontFamily: 'var(--ui-font)', color: '#f3f6fb' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 18 }}>
        <h1 style={{ margin: 0, font: '800 28px/1.1 var(--ui-font)', letterSpacing: '-.02em', flex: 1 }}>Library</h1>
        <span title={syncLabel} style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 12.5, color: muted }}>
          <i style={{ width: 8, height: 8, borderRadius: '50%', background: sync === 'synced' ? '#4ade80' : sync === 'syncing' ? '#38bdf8' : '#facc15' }} />
          {sync === 'synced' ? 'Synced' : sync === 'syncing' ? 'Syncing' : 'Offline'}
        </span>
        <a className="pill" href="/" style={{ textDecoration: 'none', padding: '7px 13px', fontSize: 12.5 }}>← Mission Control</a>
      </div>

      <input ref={fileInput} type="file" accept=".epub,application/epub+zip" onChange={onFile} style={{ display: 'none' }} />
      <input ref={blocInput} type="file" accept=".json,application/json" onChange={onBlocFile} style={{ display: 'none' }} />

      {continueInfo && (
        <div className="glass" style={{ padding: '18px 18px 16px', marginBottom: 14 }}>
          <p style={{ margin: 0, fontSize: 12, fontWeight: 700, color: muted, textTransform: 'uppercase', letterSpacing: '.08em' }}>
            Continue · {continueInfo.chapterTitle}
          </p>
          <p style={{ margin: '4px 0 0', font: '800 22px/1.15 var(--ui-font)', letterSpacing: '-.01em' }}>{continueInfo.book.title}</p>
          {continueInfo.snippet && (
            <p style={{ margin: '8px 0 0', font: "400 15px/1.45 'Instrument Serif', Georgia, serif", color: 'rgba(232,238,250,.75)' }}>…{continueInfo.snippet}</p>
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 14 }}>
            <div className="bar-track" style={{ flex: 1 }}><i style={{ width: `${continueInfo.pct}%` }} /></div>
            <span style={{ fontSize: 13, fontWeight: 700 }}>{Math.round(continueInfo.pct)}%</span>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
            <button className="pill primary" onClick={() => navigate(`/read/${continueInfo.book.id}`)}>Read</button>
            <button className="pill" onClick={() => navigate(`/read/${continueInfo.book.id}/speed`)}>⚡ Speed read</button>
            <button className="pill" onClick={() => navigate(`/read/${continueInfo.book.id}/flow`)}>Flow</button>
          </div>
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="pill" onClick={() => fileInput.current?.click()} disabled={importing}>{importing ? 'Importing…' : '+ Add EPUB'}</button>
        <button className="pill" onClick={() => blocInput.current?.click()} disabled={importing}>Import from Bloc</button>
      </div>
      <p style={{ margin: '8px 2px 0', fontSize: 12, color: muted }}>
        Books live on the home server and on every device you read on. {syncLabel}.
      </p>

      {error && <p style={{ margin: '10px 2px 0', fontSize: 13, color: error.startsWith('Imported') ? '#4ade80' : '#fda4af' }}>{error}</p>}

      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, margin: '24px 2px 10px' }}>
        <h2 style={{ margin: 0, font: '800 18px var(--ui-font)' }}>Books</h2>
        <span style={{ fontSize: 13, color: muted }}>{rows ? rows.length : ''}</span>
      </div>

      {rows?.length === 0 && (
        <div className="glass" style={{ padding: '26px 18px', textAlign: 'center', color: muted, fontSize: 14 }}>
          No books yet. Add an EPUB, or import your books from Bloc.
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {rows?.map(({ book, pct, wordsLeft }) => (
          <div key={book.id} className="glass" style={{ padding: '14px 16px' }}>
            <button onClick={() => navigate(`/read/${book.id}`)}
              style={{ width: '100%', background: 'none', border: 'none', textAlign: 'left', cursor: 'pointer', padding: 0, color: 'inherit', font: 'inherit' }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
                <span style={{ flex: 1, font: '700 16.5px/1.25 var(--ui-font)' }}>{book.title}</span>
                <span style={{ fontSize: 14, fontWeight: 800, color: pct > 0 ? '#facc15' : muted }}>{Math.round(pct)}%</span>
              </div>
              {book.author && <p style={{ margin: '2px 0 0', fontSize: 13, color: muted }}>{book.author}</p>}
              <div className="bar-track" style={{ marginTop: 10 }}><i style={{ width: `${pct}%` }} /></div>
              <p style={{ margin: '7px 0 0', fontSize: 12, color: muted }}>
                {book.chapterCount} chapters · {formatWordCount(book.wordCount).toLowerCase()} words · {formatDuration(wordsLeft / wpm)} left
              </p>
            </button>
            <div style={{ display: 'flex', gap: 8, marginTop: 12, alignItems: 'center' }}>
              <button className="pill" style={{ padding: '6px 13px', fontSize: 12.5 }} onClick={() => navigate(`/read/${book.id}/speed`)}>⚡ Speed read</button>
              <div style={{ flex: 1 }} />
              {confirmDelete === book.id ? (
                <>
                  <button className="pill" style={{ padding: '6px 13px', fontSize: 12.5 }} onClick={() => setConfirmDelete(null)}>Cancel</button>
                  <button className="pill" style={{ padding: '6px 13px', fontSize: 12.5, background: 'rgba(251,113,133,.18)', borderColor: 'rgba(251,113,133,.5)', color: '#ffd1d9' }}
                    onClick={() => remove(book.id!)}>Delete everywhere</button>
                </>
              ) : (
                <button className="pill" style={{ padding: '6px 13px', fontSize: 12.5, background: 'none', borderColor: 'transparent', color: muted }}
                  onClick={() => setConfirmDelete(book.id!)}>Delete</button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
