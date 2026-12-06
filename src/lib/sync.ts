// Sync between this device's copy (IndexedDB) and the shared library on the home server.
//
// The server holds every book (chapters + text) and the reading position. This device keeps a full
// copy so reading works offline; positions move in both directions and the newer one (progressAt)
// wins. Books added on another device are downloaded, books deleted elsewhere are removed here.
import { db, READING_POSITION_EVENT, type Book } from '../db/database'

const API = `${import.meta.env.BASE_URL}api`

interface ServerBook {
  id: number; title: string; author: string | null; addedAt: number; lastOpenedAt: number | null
  wordCount: number; chapterCount: number; progressChapter: number; progressWord: number; progressAt: number
}
interface ServerChapter { index: number; title: string; wordCount: number; wordOffset: number; text: string }

export type SyncState = 'synced' | 'offline' | 'syncing'
export const SYNC_EVENT = 'reader:sync'
let state: SyncState = 'syncing'
const announce = (s: SyncState) => { state = s; window.dispatchEvent(new CustomEvent(SYNC_EVENT, { detail: s })) }
export const syncState = () => state

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(API + path, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) } })
  if (!r.ok) {
    let detail = `HTTP ${r.status}`
    try { detail = (await r.json()).detail || detail } catch { /* not JSON */ }
    throw new Error(detail)
  }
  return r.json() as Promise<T>
}

async function upload(book: Book): Promise<number> {
  const chapters = await db.bookChapters.where('bookId').equals(book.id!).sortBy('index')
  const texts = new Map((await db.chapterTexts.where('bookId').equals(book.id!).toArray()).map(t => [t.index, t.text]))
  const { id } = await api<{ id: number }>('/books', {
    method: 'POST',
    body: JSON.stringify({
      title: book.title, author: book.author ?? null, addedAt: book.addedAt, lastOpenedAt: book.lastOpenedAt ?? null,
      wordCount: book.wordCount, progressChapter: book.progressChapter, progressWord: book.progressWord,
      progressAt: book.progressAt ?? 0,
      chapters: chapters.map(c => ({ index: c.index, title: c.title, wordCount: c.wordCount, wordOffset: c.wordOffset, text: texts.get(c.index) ?? '' })),
    }),
  })
  await db.books.update(book.id!, { serverId: id })
  return id
}

async function download(sb: ServerBook): Promise<void> {
  const full = await api<ServerBook & { chapters: ServerChapter[] }>(`/books/${sb.id}`)
  await db.transaction('rw', [db.books, db.bookChapters, db.chapterTexts], async () => {
    const bookId = await db.books.add({
      title: full.title, author: full.author ?? undefined, addedAt: full.addedAt, lastOpenedAt: full.lastOpenedAt ?? undefined,
      chapterCount: full.chapters.length, wordCount: full.wordCount,
      progressChapter: full.progressChapter, progressWord: full.progressWord, progressAt: full.progressAt, progressFrom: 'server', syncedAt: Date.now(), serverId: full.id,
    }) as number
    await db.bookChapters.bulkAdd(full.chapters.map(c => ({ bookId, index: c.index, title: c.title, wordCount: c.wordCount, wordOffset: c.wordOffset })))
    await db.chapterTexts.bulkAdd(full.chapters.map(c => ({ bookId, index: c.index, text: c.text })))
  })
}

async function pushPosition(book: Book): Promise<void> {
  if (book.serverId == null) return
  await api(`/books/${book.serverId}/progress`, {
    method: 'PUT',
    body: JSON.stringify({ progressChapter: book.progressChapter, progressWord: book.progressWord, progressAt: book.progressAt ?? Date.now(), lastOpenedAt: book.lastOpenedAt ?? null }),
  })
}

let running: Promise<boolean> | null = null

/** Bring this device and the server in line. Resolves true if anything changed here. */
export function syncLibrary(): Promise<boolean> {
  if (!running) running = doSync().finally(() => { running = null })
  return running
}

async function doSync(): Promise<boolean> {
  announce('syncing')
  let remote: ServerBook[]
  try { remote = await api<ServerBook[]>('/books') } catch { announce('offline'); return false }
  let changed = false
  try {
    const local = await db.books.toArray()
    const remoteById = new Map(remote.map(b => [b.id, b]))
    const localByServer = new Map(local.filter(b => b.serverId != null).map(b => [b.serverId!, b]))

    for (const b of local) {
      if (b.serverId == null) { await upload(b); continue }                       // new on this device
      const r = remoteById.get(b.serverId)
      if (!r) {                                                                     // deleted on another device
        await db.transaction('rw', [db.books, db.bookChapters, db.chapterTexts], async () => {
          await db.bookChapters.where('bookId').equals(b.id!).delete()
          await db.chapterTexts.where('bookId').equals(b.id!).delete()
          await db.books.delete(b.id!)
        })
        changed = true
      } else if ((r.progressAt ?? 0) > (b.progressAt ?? 0)) {                       // read further elsewhere
        await db.books.update(b.id!, { progressChapter: r.progressChapter, progressWord: r.progressWord, progressAt: r.progressAt, progressFrom: 'server', syncedAt: Date.now(), lastOpenedAt: r.lastOpenedAt ?? b.lastOpenedAt })
        changed = true
      } else if ((b.progressAt ?? 0) > (r.progressAt ?? 0)) {                       // read further here
        await pushPosition(b)
      }
    }
    for (const r of remote) {
      if (!localByServer.has(r.id)) { await download(r); changed = true }          // added on another device
    }
    announce('synced')
  } catch {
    announce('offline')
  }
  return changed
}

/** Delete a book everywhere. Needs the server, so a deleted book can't come back on the next sync. */
export async function deleteEverywhere(book: Book): Promise<void> {
  if (book.serverId != null) await api(`/books/${book.serverId}`, { method: 'DELETE' })
  await db.transaction('rw', [db.books, db.bookChapters, db.chapterTexts], async () => {
    await db.bookChapters.where('bookId').equals(book.id!).delete()
    await db.chapterTexts.where('bookId').equals(book.id!).delete()
    await db.books.delete(book.id!)
  })
}

/** Bloc's "Export books for Reader" file → the server library, then down to this device. */
export async function importBlocExport(file: File): Promise<number> {
  const { imported } = await api<{ imported: number }>('/import', { method: 'POST', body: await file.text() })
  await syncLibrary()
  return imported
}

// Positions go up a couple of seconds after reading stops, and right away when the app is hidden.
const pending = new Set<number>()
let timer: ReturnType<typeof setTimeout> | null = null
async function flush() {
  timer = null
  const ids = [...pending]; pending.clear()
  for (const id of ids) {
    const b = await db.books.get(id)
    if (b) { try { await pushPosition(b) } catch { /* offline: the next sync sends it */ } }
  }
}
window.addEventListener(READING_POSITION_EVENT, e => {
  pending.add((e as CustomEvent).detail.bookId)
  if (timer) clearTimeout(timer)
  timer = setTimeout(flush, 2000)
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (timer) { clearTimeout(timer); flush() } }
  else syncLibrary()
})
