// EPUB import — unzip, walk the OPF spine, and flatten each document to plain
// text. Bloc's reader never renders the publisher's HTML/CSS (the whole app is
// one instrument-cluster design language, and the speed reader needs a flat
// word stream anyway), so extracting text at import time means the reading
// pages only ever deal with strings.

import { unzipSync, strFromU8 } from 'fflate'
import { db, type Book, type BookChapter, type ChapterText } from '../db/database'

export interface ParsedChapter {
  title: string
  text: string
}

export interface ParsedBook {
  title: string
  author?: string
  chapters: ParsedChapter[]
}

// Elements whose boundaries are paragraph breaks in the flattened text.
const BLOCK_TAGS = new Set([
  'P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'BLOCKQUOTE', 'SECTION',
  'ARTICLE', 'HEADER', 'FOOTER', 'ASIDE', 'NAV', 'TR', 'TD', 'TH', 'PRE', 'HR',
  'FIGCAPTION', 'FIGURE', 'TABLE', 'UL', 'OL', 'DL', 'DD', 'DT',
])
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'HEAD', 'TITLE', 'SVG'])

/** Resolve an OPF-relative href against the OPF's own directory, collapsing
 *  `.`/`..` segments — zip entry names are always fully normalised paths. */
function resolvePath(baseDir: string, href: string): string {
  const clean = decodeURIComponent(href.split('#')[0])
  const parts = (baseDir ? `${baseDir}/${clean}` : clean).split('/')
  const out: string[] = []
  for (const part of parts) {
    if (part === '' || part === '.') continue
    if (part === '..') out.pop()
    else out.push(part)
  }
  return out.join('/')
}

function dirOf(path: string): string {
  const i = path.lastIndexOf('/')
  return i === -1 ? '' : path.slice(0, i)
}

/** Zip entry lookup that tolerates case/encoding drift between the OPF's
 *  hrefs and the archive's actual entry names. */
function readEntry(files: Record<string, Uint8Array>, path: string): string | undefined {
  const direct = files[path]
  if (direct) return strFromU8(direct)
  const lower = path.toLowerCase()
  const match = Object.keys(files).find(k => k.toLowerCase() === lower)
  return match ? strFromU8(files[match]) : undefined
}

function parseXml(xml: string): Document {
  return new DOMParser().parseFromString(xml, 'application/xml')
}

/** Tag lookup that works whether or not the document uses namespace prefixes. */
function tagText(doc: Document, name: string): string | undefined {
  const local = name.includes(':') ? name.split(':')[1] : name
  const nodes = [
    ...Array.from(doc.getElementsByTagName(name)),
    ...Array.from(doc.getElementsByTagName(local)),
  ]
  const withText = nodes.find(n => (n.textContent ?? '').trim() !== '')
  return withText?.textContent?.trim()
}

function elementsByLocalName(root: Document | Element, local: string): Element[] {
  return Array.from(root.getElementsByTagName('*')).filter(
    el => el.localName.toLowerCase() === local,
  )
}

/** Flatten an HTML body to text, inserting newlines at block boundaries. */
function extractText(root: Element): string {
  const out: string[] = []
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      // Newlines inside a text node are source indentation, not content — a
      // <p> written across several lines in the XHTML is still one paragraph.
      out.push((node.nodeValue ?? '').replace(/\s+/g, ' '))
      return
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return
    const el = node as Element
    const tag = el.tagName.toUpperCase()
    if (SKIP_TAGS.has(tag)) return
    if (tag === 'BR') { out.push('\n'); return }
    const isBlock = BLOCK_TAGS.has(tag)
    if (isBlock) out.push('\n')
    for (const child of Array.from(el.childNodes)) walk(child)
    if (isBlock) out.push('\n')
  }
  walk(root)
  return out.join('')
}

/** One paragraph per line, no blank lines, no runs of whitespace. */
function normalizeText(raw: string): string {
  return raw
    .replace(/\r/g, '\n')
    .replace(/[\u00a0\u2007\u202f]/g, ' ')   // non-breaking spaces
    .replace(/[ \t]+/g, ' ')
    .split('\n')
    .map(line => line.trim())
    .filter(line => line !== '')
    .join('\n')
}

function countWords(text: string): number {
  const trimmed = text.trim()
  return trimmed === '' ? 0 : trimmed.split(/\s+/).length
}

/** href → label map from the EPUB 3 nav document or the EPUB 2 NCX, used to
 *  name chapters whose document has no heading of its own. */
function buildTocLabels(
  files: Record<string, Uint8Array>,
  navPath: string | undefined,
  ncxPath: string | undefined,
): Record<string, string> {
  const labels: Record<string, string> = {}

  if (ncxPath) {
    const xml = readEntry(files, ncxPath)
    if (xml) {
      const doc = parseXml(xml)
      const base = dirOf(ncxPath)
      for (const point of elementsByLocalName(doc, 'navpoint')) {
        const src = elementsByLocalName(point, 'content')[0]?.getAttribute('src')
        const label = elementsByLocalName(point, 'text')[0]?.textContent?.trim()
        if (src && label) labels[resolvePath(base, src)] ??= label
      }
    }
  }

  if (navPath) {
    const html = readEntry(files, navPath)
    if (html) {
      const doc = new DOMParser().parseFromString(html, 'text/html')
      const base = dirOf(navPath)
      for (const a of Array.from(doc.querySelectorAll('nav a[href]'))) {
        const href = a.getAttribute('href')
        const label = a.textContent?.trim()
        if (href && label) labels[resolvePath(base, href)] ??= label
      }
    }
  }

  return labels
}

export function parseEpub(buffer: ArrayBuffer): ParsedBook {
  const files = unzipSync(new Uint8Array(buffer))

  const containerXml = readEntry(files, 'META-INF/container.xml')
  if (!containerXml) throw new Error('Not an EPUB — META-INF/container.xml is missing.')
  const rootfile = elementsByLocalName(parseXml(containerXml), 'rootfile')[0]?.getAttribute('full-path')
  if (!rootfile) throw new Error('EPUB has no package document.')

  const opfXml = readEntry(files, rootfile)
  if (!opfXml) throw new Error(`EPUB package document is missing: ${rootfile}`)
  const opf = parseXml(opfXml)
  const opfDir = dirOf(rootfile)

  const title = tagText(opf, 'dc:title') ?? 'Untitled'
  const author = tagText(opf, 'dc:creator')

  // manifest id → { path, mediaType, properties }
  const manifest: Record<string, { path: string; mediaType: string; properties: string }> = {}
  let navPath: string | undefined
  for (const item of elementsByLocalName(opf, 'item')) {
    const id = item.getAttribute('id')
    const href = item.getAttribute('href')
    if (!id || !href) continue
    const path = resolvePath(opfDir, href)
    const mediaType = item.getAttribute('media-type') ?? ''
    const properties = item.getAttribute('properties') ?? ''
    manifest[id] = { path, mediaType, properties }
    if (properties.split(/\s+/).includes('nav')) navPath = path
  }

  const spineEl = elementsByLocalName(opf, 'spine')[0]
  const ncxId = spineEl?.getAttribute('toc')
  const ncxPath = (ncxId && manifest[ncxId]?.path)
    ?? Object.values(manifest).find(m => m.mediaType === 'application/x-dtbncx+xml')?.path
  const tocLabels = buildTocLabels(files, navPath, ncxPath)

  const chapters: ParsedChapter[] = []
  const itemrefs = spineEl ? elementsByLocalName(spineEl, 'itemref') : []
  for (const ref of itemrefs) {
    const idref = ref.getAttribute('idref')
    const entry = idref ? manifest[idref] : undefined
    if (!entry) continue
    if (entry.path === navPath) continue   // the table of contents isn't a chapter
    const html = readEntry(files, entry.path)
    if (!html) continue

    const doc = new DOMParser().parseFromString(html, 'text/html')
    const body = doc.body
    if (!body) continue

    const heading = Array.from(body.querySelectorAll('h1, h2, h3, h4'))
      .map(h => h.textContent?.trim() ?? '')
      .find(t => t !== '' && t.length <= 120)

    const text = normalizeText(extractText(body))
    // Cover pages, blank separator documents and image-only plates carry no
    // readable text — keeping them would just be dead entries in the contents.
    if (countWords(text) < 5) continue

    chapters.push({
      title: heading ?? tocLabels[entry.path] ?? `Section ${chapters.length + 1}`,
      text,
    })
  }

  if (chapters.length === 0) throw new Error('No readable text found in this EPUB.')

  return { title, author, chapters }
}

/** Parse and persist an EPUB, returning the new book's id. */
export async function importEpub(file: File): Promise<number> {
  const parsed = parseEpub(await file.arrayBuffer())

  const counts = parsed.chapters.map(c => countWords(c.text))
  const book: Book = {
    title: parsed.title,
    author: parsed.author,
    addedAt: Date.now(),
    chapterCount: parsed.chapters.length,
    wordCount: counts.reduce((sum, n) => sum + n, 0),
    progressChapter: 0,
    progressWord: 0,
  }

  const bookId = await db.books.add(book) as number
  let wordOffset = 0
  const chapterRows: BookChapter[] = parsed.chapters.map((c, index) => {
    const row: BookChapter = { bookId, index, title: c.title, wordCount: counts[index], wordOffset }
    wordOffset += counts[index]
    return row
  })
  const textRows: ChapterText[] = parsed.chapters.map((c, index) => ({ bookId, index, text: c.text }))
  await db.bookChapters.bulkAdd(chapterRows)
  await db.chapterTexts.bulkAdd(textRows)

  return bookId
}
