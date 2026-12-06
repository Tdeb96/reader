// Shared reading-app text mechanics: chapter tokenising, sentence boundaries,
// and speed-reader timing. Both the normal reader and the speed reader work
// off the same word index into a chapter, so both need the same tokeniser —
// a word index means something different if the two disagree on what a word is.

export interface Paragraph {
  text: string
  start: number   // index of its first word in ChapterTokens.words
  end: number     // exclusive
}

export interface ChapterTokens {
  words: string[]
  paragraphs: Paragraph[]
  sentenceStarts: number[]   // ascending word indices, always beginning with 0
}

// Trailing-period words that don't end a sentence. Not exhaustive — a missed
// case costs one slightly-early sentence boundary, which the rewind buttons
// make harmless.
const ABBREVIATIONS = new Set([
  'mr', 'mrs', 'ms', 'dr', 'prof', 'sr', 'jr', 'st', 'vs', 'etc', 'eg', 'ie',
  'no', 'vol', 'fig', 'inc', 'ltd', 'co', 'approx', 'dept', 'est', 'min', 'max',
])

const SENTENCE_END = /[.!?…]["'”’)\]»]*$/
const CLAUSE_END = /[,;:—–]["'”’)\]»]*$/

function endsSentence(word: string): boolean {
  if (!SENTENCE_END.test(word)) return false
  const bare = word.replace(/[^A-Za-z.]/g, '')
  // "J." / "H.G." — initials, not a full stop.
  if (/^([A-Za-z]\.)+$/.test(bare)) return false
  return !ABBREVIATIONS.has(bare.replace(/\.+$/, '').toLowerCase())
}

/** Split chapter text (one paragraph per line) into words plus the paragraph
 *  and sentence boundaries that index into them. */
export function tokenizeChapter(text: string): ChapterTokens {
  const words: string[] = []
  const paragraphs: Paragraph[] = []

  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (trimmed === '') continue
    const start = words.length
    words.push(...trimmed.split(/\s+/))
    paragraphs.push({ text: trimmed, start, end: words.length })
  }

  const sentenceStarts: number[] = words.length > 0 ? [0] : []
  for (let i = 0; i < words.length - 1; i++) {
    if (endsSentence(words[i])) sentenceStarts.push(i + 1)
  }
  // A paragraph break is always a sentence break, even when the previous
  // paragraph ended without punctuation (headings, verse, dialogue fragments).
  for (const p of paragraphs) {
    if (p.start > 0 && !sentenceStarts.includes(p.start)) sentenceStarts.push(p.start)
  }
  sentenceStarts.sort((a, b) => a - b)

  return { words, paragraphs, sentenceStarts }
}

/** Which word of a paragraph a character offset falls in — the reading view
 *  turns a tap into a caret offset, and the saved position is a word index.
 *  An offset sitting on whitespace belongs to the word that follows it. */
export function wordIndexAtCharOffset(text: string, offset: number): number {
  const before = text.slice(0, Math.max(0, offset))
  const complete = before.match(/\S+/g)?.length ?? 0
  if (complete === 0) return 0
  // Ending mid-word means the offset is inside that last word, not after it.
  const insideWord = /\S$/.test(before)
  const total = text.match(/\S+/g)?.length ?? 0
  return Math.max(0, Math.min(total - 1, insideWord ? complete - 1 : complete))
}

/** Position in `sentenceStarts` of the sentence containing `wordIndex`. */
function sentenceSlot(wordIndex: number, sentenceStarts: number[]): number {
  let slot = 0
  for (let i = 0; i < sentenceStarts.length; i++) {
    if (sentenceStarts[i] <= wordIndex) slot = i
    else break
  }
  return slot
}

/** Word index `count` sentences back. Mid-sentence, the first step back lands
 *  on the current sentence's own start (re-read what you just lost); from at
 *  or near a sentence start every step moves to an earlier sentence. */
export function rewindSentences(wordIndex: number, sentenceStarts: number[], count: number): number {
  if (sentenceStarts.length === 0) return 0
  const slot = sentenceSlot(wordIndex, sentenceStarts)
  const midSentence = wordIndex - sentenceStarts[slot] >= 3
  const steps = midSentence ? count - 1 : count
  return sentenceStarts[Math.max(0, slot - steps)]
}

/** Start of the sentence containing `wordIndex` — used to show the reader
 *  the sentence they're currently inside while paused. */
export function currentSentenceRange(wordIndex: number, sentenceStarts: number[], wordCount: number): [number, number] {
  if (sentenceStarts.length === 0) return [0, wordCount]
  const slot = sentenceSlot(wordIndex, sentenceStarts)
  return [sentenceStarts[slot], sentenceStarts[slot + 1] ?? wordCount]
}

/** 1-based position of the sentence containing `wordIndex`, and how many
 *  sentences the chapter has — the "SENTENCE 2 OF 41" readout. */
export function sentenceNumber(wordIndex: number, sentenceStarts: number[]): { index: number; total: number } {
  if (sentenceStarts.length === 0) return { index: 1, total: 1 }
  return { index: sentenceSlot(wordIndex, sentenceStarts) + 1, total: sentenceStarts.length }
}

/** Range of the sentence just before the one containing `wordIndex`, or
 *  `null` at the very start of the chapter — the ghosted line the speed
 *  reader keeps above the flashed word, so the sentence you just finished
 *  never disappears the instant you cross into the next one. */
export function previousSentenceRange(wordIndex: number, sentenceStarts: number[]): [number, number] | null {
  if (sentenceStarts.length === 0) return null
  const slot = sentenceSlot(wordIndex, sentenceStarts)
  if (slot === 0) return null
  return [sentenceStarts[slot - 1], sentenceStarts[slot]]
}

/** Live wpm partway through a warm-up ramp: linear from `base` up to `rampTo`
 *  over `rampSeconds` of continuous holding, then flat. `rampTo <= base`
 *  means no ramp is configured, so it returns `base` immediately — every
 *  caller can use this unconditionally rather than branching on whether a
 *  ramp is set up. Each hold restarts the ramp from `elapsedMs = 0`: warming
 *  up is about easing back in, not a one-time ratchet for the whole book. */
export function rampedWpm(base: number, rampTo: number, rampSeconds: number, elapsedMs: number): number {
  if (rampTo <= base || rampSeconds <= 0) return base
  const progress = Math.max(0, Math.min(1, elapsedMs / (rampSeconds * 1000)))
  return Math.round(base + (rampTo - base) * progress)
}

/** How long a flashed chunk stays on screen. Long words and sentence endings
 *  hold longer — at a fixed interval, punctuation blurs past and comprehension
 *  falls off a cliff. */
export function flashDurationMs(chunk: string[], wpm: number, slowPunctuation: boolean): number {
  if (chunk.length === 0) return 0
  const base = (60000 / Math.max(60, wpm)) * chunk.length
  const longest = Math.max(...chunk.map(w => w.length))
  let multiplier = 1
  if (longest > 8) multiplier += 0.25
  if (longest > 13) multiplier += 0.25
  if (slowPunctuation) {
    const last = chunk[chunk.length - 1]
    if (SENTENCE_END.test(last)) multiplier += 0.9
    else if (CLAUSE_END.test(last)) multiplier += 0.4
  }
  return base * multiplier
}

/** Optimal recognition point — the letter the eye should be fixed on, which
 *  the flash view holds in a fixed screen column so the eye never tracks. */
export function pivotIndex(word: string): number {
  const n = word.length
  if (n <= 1) return 0
  if (n <= 5) return 1
  if (n <= 9) return 2
  if (n <= 13) return 3
  return 4
}

/** How many leading characters of a word to bold in bionic reading — a fixed
 *  anchor point near the front of each word that the eye can lock onto,
 *  letting the rest of the word (and the ones around it) resolve in
 *  peripheral vision. Short words bold almost entirely (there's no "rest" to
 *  skip); longer words settle around 40%, which is the commonly-cited ratio
 *  for this technique. Not a scientifically precise cutoff — a reasonable,
 *  documented approximation, same spirit as pivotIndex() above. */
export function bionicBoldLength(word: string): number {
  const n = word.length
  if (n <= 3) return 1
  if (n <= 5) return 2
  if (n <= 7) return 3
  return Math.min(n, Math.ceil(n * 0.4))
}

export function formatDuration(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return '0M'
  if (minutes < 1) return '<1M'
  if (minutes < 60) return `${Math.round(minutes)}M`
  const h = Math.floor(minutes / 60)
  const m = Math.round(minutes % 60)
  return m === 0 ? `${h}H` : `${h}H${String(m).padStart(2, '0')}`
}

export function formatWordCount(words: number): string {
  if (words < 1000) return String(words)
  if (words < 10000) return `${(words / 1000).toFixed(1)}K`
  return `${Math.round(words / 1000)}K`
}

export function pct(part: number, whole: number): number {
  if (whole <= 0) return 0
  return Math.max(0, Math.min(100, (part / whole) * 100))
}
