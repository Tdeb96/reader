import Dexie, { type Table } from 'dexie'

// ── Reading app ───────────────────────────────────────────────────

export interface Book {
  id?: number
  title: string
  author?: string
  addedAt: number
  lastOpenedAt?: number
  chapterCount: number
  wordCount: number          // total across all chapters — denominator for "% read"
  // Reading position, saved whenever the reader or speed reader pauses/unmounts.
  progressChapter: number    // spine index
  progressWord: number       // word index *within* that chapter
  // Sync with the library on the home server (src/lib/sync.ts)
  serverId?: number          // the book's id on the server; unset = not uploaded yet
  progressAt?: number        // when the position last changed (ms) — the newer side wins
  progressFrom?: 'here' | 'server'  // who set the current position: this device, or a sync from the server
  syncedAt?: number          // when a position from the server arrived on this device
}

// Chapter metadata and chapter text are deliberately separate tables. Dexie
// hands back whole rows, so anything that reads a chapter row would otherwise
// pull the chapter's full text with it — the contents list, the library's
// "% read" and the progress maths all only want the counts. Only the page
// actually displaying a chapter loads its text.
export interface BookChapter {
  id?: number
  bookId: number
  index: number              // spine order
  title: string
  wordCount: number
  wordOffset: number         // cumulative words in all preceding chapters
}

export interface ChapterText {
  id?: number
  bookId: number
  index: number
  text: string               // plain text, one paragraph per line
}

export interface ReaderSettings {
  id?: number
  wpm: number                // speed-reader words per minute
  wordsPerFlash: number      // 1–3 words shown per flash
  slowPunctuation: boolean   // hold longer on sentence/clause endings
  readerFontSize: number     // px, normal reading view
  flashFontSize: number      // px, speed reader word
  theme: string              // ReaderTheme key — see src/lib/readingTheme.ts
  brightness: number         // 55–100, applied as a CSS brightness() filter
  alignPivot: boolean        // pin the pivot letter to the centre column (Spritz) vs. centre the whole word
  lineHeight: number         // reading-view line spacing multiplier ×100
  paragraphSpacing: number   // px between paragraphs in the reading view
  justify: boolean           // justify reading-view body text instead of ragged right
  rampEnabled: boolean       // whether each hold warms up in speed at all
  rampTo: number             // speed reader warms up from wpm to this over rampSeconds, when rampEnabled
  rampSeconds: number        // warm-up duration for the ramp, from the start of each hold
  holdMode: 'hold' | 'tap'   // 'hold': press and hold to read. 'tap': tap once to start, tap again to stop
  flowWpm: number            // flow mode's auto-scroll pace — separate from wpm, since scanning full
                              // lines while they move needs a slower, more comfortable pace than RSVP
  bionicReading: boolean     // bold the leading letters of each word in the reader and flow views
}

// One small database for the reader. (Bloc kept these tables beside its fitness ones; this app is just the reader.)
class ReaderDB extends Dexie {
  books!: Table<Book>
  bookChapters!: Table<BookChapter>
  chapterTexts!: Table<ChapterText>
  readerSettings!: Table<ReaderSettings>

  constructor() {
    super('reader')
    this.version(1).stores({
      books: '++id, addedAt, lastOpenedAt',
      bookChapters: '++id, bookId',
      chapterTexts: '++id, bookId',
      readerSettings: '++id',
    })
    this.version(2).stores({
      books: '++id, addedAt, lastOpenedAt, serverId',
    })
  }
}

export const db = new ReaderDB()

// ── Reading helpers ───────────────────────────────────────────────

export const DEFAULT_READER_SETTINGS: Omit<ReaderSettings, 'id'> = {
  wpm: 350,
  wordsPerFlash: 1,
  slowPunctuation: true,
  readerFontSize: 19,
  flashFontSize: 46,
  theme: 'aurora',
  brightness: 100,
  alignPivot: true,
  lineHeight: 150,
  paragraphSpacing: 15,
  justify: false,
  rampEnabled: false,
  rampTo: 450,           // pre-filled a step above the default wpm, ready the moment it's switched on
  rampSeconds: 20,
  holdMode: 'hold',
  flowWpm: 220,
  bionicReading: false,
}

export async function getOrCreateReaderSettings(): Promise<ReaderSettings> {
  const existing = await db.readerSettings.toArray()
  if (existing.length > 0) {
    // Backfill any field added after a settings row was first written.
    const s = existing[0]
    const patch = Object.fromEntries(
      Object.entries(DEFAULT_READER_SETTINGS).filter(([k]) => s[k as keyof ReaderSettings] == null),
    )
    // rampEnabled is new: a row written before it existed already has a real
    // rampTo from the old implicit scheme (rampTo > wpm meant "on"), so infer
    // its starting value from that instead of defaulting everyone back to off.
    if ('rampEnabled' in patch) patch.rampEnabled = s.rampTo != null && s.wpm != null && s.rampTo > s.wpm
    if (Object.keys(patch).length > 0 && s.id) {
      await db.readerSettings.update(s.id, patch)
      return { ...s, ...patch }
    }
    return s
  }
  const id = await db.readerSettings.add({ ...DEFAULT_READER_SETTINGS })
  return db.readerSettings.get(id) as Promise<ReaderSettings>
}

/** Broadcast so surfaces that don't own the settings — the reading app's nav
 *  bar, the library — re-theme the moment a scheme is picked, rather than on
 *  the next navigation. */
export const READER_SETTINGS_EVENT = 'reader:settings'

export async function saveReaderSettings(changes: Partial<ReaderSettings>): Promise<void> {
  const s = await getOrCreateReaderSettings()
  if (s.id) await db.readerSettings.update(s.id, changes)
  window.dispatchEvent(new CustomEvent(READER_SETTINGS_EVENT))
}

export async function getBooks(): Promise<Book[]> {
  const all = await db.books.toArray()
  // Most recently opened first, then most recently imported — a never-opened
  // book still needs a stable slot in the list.
  return all.sort((a, b) => (b.lastOpenedAt ?? b.addedAt) - (a.lastOpenedAt ?? a.addedAt))
}

/** Chapter titles and word counts, in spine order — no chapter text. */
export async function getChapters(bookId: number): Promise<BookChapter[]> {
  const rows = await db.bookChapters.where('bookId').equals(bookId).toArray()
  return rows.sort((a, b) => a.index - b.index)
}

export async function getChapterText(bookId: number, index: number): Promise<string> {
  const row = await db.chapterTexts.where('bookId').equals(bookId).filter(c => c.index === index).first()
  return row?.text ?? ''
}

/** How far through the whole book the saved position is, 0–100. */
export function bookProgressPct(book: Book, chapters: BookChapter[]): number {
  if (book.wordCount <= 0) return 0
  const chapter = chapters.find(c => c.index === book.progressChapter)
  const wordsRead = (chapter?.wordOffset ?? 0) + book.progressWord
  return Math.max(0, Math.min(100, (wordsRead / book.wordCount) * 100))
}

export async function getBookProgressPct(book: Book): Promise<number> {
  if (book.id == null) return 0
  return bookProgressPct(book, await getChapters(book.id))
}

/** Fired after every saved position; src/lib/sync.ts sends it to the server (debounced). */
export const READING_POSITION_EVENT = 'reader:position'

/** When each book was last loaded by a reading screen on this device (see saveReadingPosition). */
const loadedAt = new Map<number, number>()
export function noteBookLoaded(bookId: number): void { loadedAt.set(bookId, Date.now()) }

/** Fired when a reading screen's position is out of date (you read further on another device since it
 *  loaded). The app then reloads that screen at the newer position instead of saving the old one. */
export const STALE_POSITION_EVENT = 'reader:stale'

export async function saveReadingPosition(bookId: number, chapterIndex: number, wordIndex: number): Promise<void> {
  const cur = await db.books.get(bookId)
  if (!cur) return
  // Unchanged: nothing to record (screens also save when hidden or closed).
  if (cur.progressChapter === chapterIndex && cur.progressWord === wordIndex) return
  // A newer position came from the server after this screen loaded the book: this screen is stale.
  if (cur.progressFrom === 'server' && (cur.syncedAt ?? 0) > (loadedAt.get(bookId) ?? 0)) {
    window.dispatchEvent(new CustomEvent(STALE_POSITION_EVENT, { detail: { bookId } }))
    return
  }
  const now = Date.now()
  await db.books.update(bookId, {
    progressChapter: chapterIndex,
    progressWord: wordIndex,
    lastOpenedAt: now,
    progressAt: now,
    progressFrom: 'here',
  })
  window.dispatchEvent(new CustomEvent(READING_POSITION_EVENT, { detail: { bookId } }))
}

export async function deleteBook(bookId: number): Promise<void> {
  await db.transaction('rw', [db.books, db.bookChapters, db.chapterTexts], async () => {
    await db.bookChapters.where('bookId').equals(bookId).delete()
    await db.chapterTexts.where('bookId').equals(bookId).delete()
    await db.books.delete(bookId)
  })
}
