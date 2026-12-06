// Colour schemes for the reading surfaces.
//
// Aurora (first, the default) matches Mission Control: dark glass over the moving aurora background.
// The others are solid schemes for when the background should be perfectly still or light.
//
// This is a deliberate, scoped exception to the one-design-language rule:
// the reader and the speed reader are the only screens you stare at for an
// hour straight, and the right contrast for a dark bedroom is the wrong one
// for direct sun. Navigation surfaces (library, setup, every fitness page)
// stay in the standard instrument-cluster palette — only the two reading
// surfaces re-theme, and every scheme keeps the same flat, hairline-ruled,
// single-accent structure.

export interface ReaderPalette {
  key: string
  label: string
  note: string        // when this scheme is the comfortable one
  bg: string
  text: string        // body text
  dim: string         // captions, chrome, already-read text
  faint: string       // tick tracks, inactive marks
  accent: string      // pivot letter, progress, "you are here"
  hairline: string
  isLight?: boolean   // light-on-dark reversed — chrome tints go darker, not lighter
}

export const READER_THEMES: ReaderPalette[] = [
  {
    key: 'aurora',
    label: 'Aurora',
    note: 'Matches Mission Control — glass over the aurora',
    bg: 'rgba(6,10,22,.74)',
    text: '#f3f6fb',
    dim: 'rgba(232,238,250,.56)',
    faint: 'rgba(255,255,255,.14)',
    accent: '#facc15',
    hairline: 'rgba(255,255,255,.12)',
  },
  // ── Dark ────────────────────────────────────────────────────────
  {
    key: 'instrument',
    label: 'Instrument',
    note: 'Flat black, amber accent',
    bg: '#070707',
    text: '#ffffff',
    dim: 'rgba(255,255,255,.44)',
    faint: 'rgba(255,255,255,.14)',
    accent: 'oklch(0.8 0.15 75)',
    hairline: 'rgba(255,255,255,.12)',
  },
  {
    key: 'midnight',
    label: 'Midnight',
    note: 'Lowest light — dark rooms',
    bg: '#000000',
    text: 'rgba(255,255,255,.70)',
    dim: 'rgba(255,255,255,.32)',
    faint: 'rgba(255,255,255,.1)',
    accent: 'oklch(0.70 0.11 75)',
    hairline: 'rgba(255,255,255,.09)',
  },
  {
    key: 'bold',
    label: 'Bold',
    note: 'Maximum contrast',
    bg: '#000000',
    text: '#ffffff',
    dim: 'rgba(255,255,255,.6)',
    faint: 'rgba(255,255,255,.22)',
    accent: 'oklch(0.86 0.17 78)',
    hairline: 'rgba(255,255,255,.22)',
  },
  {
    key: 'sepia',
    label: 'Sepia',
    note: 'Warm, low blue — evenings',
    bg: '#15110a',
    text: '#e7d5b0',
    dim: 'rgba(231,213,176,.46)',
    faint: 'rgba(231,213,176,.14)',
    accent: 'oklch(0.82 0.13 68)',
    hairline: 'rgba(231,213,176,.16)',
  },
  {
    key: 'ember',
    label: 'Ember',
    note: 'Warmest — no blue light at all',
    bg: '#120b08',
    text: '#e9cdb8',
    dim: 'rgba(233,205,184,.44)',
    faint: 'rgba(233,205,184,.13)',
    accent: 'oklch(0.72 0.15 45)',
    hairline: 'rgba(233,205,184,.15)',
  },
  {
    key: 'ink',
    label: 'Ink',
    note: 'Cool and soft — long sessions',
    bg: '#0d1117',
    text: '#c9d6e2',
    dim: 'rgba(201,214,226,.46)',
    faint: 'rgba(201,214,226,.13)',
    accent: 'oklch(0.78 0.12 78)',
    hairline: 'rgba(201,214,226,.14)',
  },
  {
    key: 'nocturne',
    label: 'Nocturne',
    note: 'Deep navy — quiet on the eye',
    bg: '#0a0f1d',
    text: '#c6d0e8',
    dim: 'rgba(198,208,232,.44)',
    faint: 'rgba(198,208,232,.12)',
    accent: 'oklch(0.76 0.11 250)',
    hairline: 'rgba(198,208,232,.14)',
  },
  {
    key: 'moss',
    label: 'Moss',
    note: 'Muted green — restful',
    bg: '#0b1310',
    text: '#c8dbcf',
    dim: 'rgba(200,219,207,.44)',
    faint: 'rgba(200,219,207,.12)',
    accent: 'oklch(0.78 0.12 150)',
    hairline: 'rgba(200,219,207,.14)',
  },
  {
    key: 'quiet',
    label: 'Quiet',
    note: 'Grey on grey — nothing shouts',
    bg: '#141414',
    text: 'rgba(255,255,255,.78)',
    dim: 'rgba(255,255,255,.36)',
    faint: 'rgba(255,255,255,.12)',
    accent: 'rgba(255,255,255,.9)',
    hairline: 'rgba(255,255,255,.13)',
  },
  // ── Light ───────────────────────────────────────────────────────
  {
    key: 'paper',
    label: 'Paper',
    note: 'Light on dark reversed — daylight',
    bg: '#e9e4d8',
    text: '#191713',
    dim: 'rgba(25,23,19,.52)',
    faint: 'rgba(25,23,19,.16)',
    accent: 'oklch(0.52 0.15 55)',
    hairline: 'rgba(25,23,19,.2)',
    isLight: true,
  },
  {
    key: 'parchment',
    label: 'Parchment',
    note: 'Warmer paper — indoor light',
    bg: '#f4ecd8',
    text: '#2b2317',
    dim: 'rgba(43,35,23,.5)',
    faint: 'rgba(43,35,23,.15)',
    accent: 'oklch(0.5 0.14 50)',
    hairline: 'rgba(43,35,23,.2)',
    isLight: true,
  },
  {
    key: 'mist',
    label: 'Mist',
    note: 'Cool grey — bright rooms',
    bg: '#dfe4e8',
    text: '#14191d',
    dim: 'rgba(20,25,29,.5)',
    faint: 'rgba(20,25,29,.15)',
    accent: 'oklch(0.48 0.12 250)',
    hairline: 'rgba(20,25,29,.2)',
    isLight: true,
  },
]

/** Chrome surfaces (the bottom nav) sit one step off the page background so a
 *  bar reads as a bar rather than as empty page — without introducing a card,
 *  a second colour or a hard edge. Layered as a flat gradient over the
 *  background so it works for any palette format (hex, rgba, oklch). */
export function chromeSurface(palette?: ReaderPalette): string {
  const bg = palette?.bg ?? 'var(--ic-bg)'
  const tint = palette?.isLight ? 'rgba(0,0,0,.055)' : 'rgba(255,255,255,.055)'
  return `linear-gradient(${tint}, ${tint}), ${bg}`
}

export function readerPalette(key: string): ReaderPalette {
  return READER_THEMES.find(t => t.key === key) ?? READER_THEMES[0]
}

/** A faint background tint for marking a span of text (the current sentence
 *  in the reader) without introducing a second colour — goes darker on light
 *  schemes, lighter on dark ones, same direction as chromeSurface(). */
export function highlightTint(palette: ReaderPalette): string {
  return palette.isLight ? 'rgba(0,0,0,.07)' : 'rgba(255,255,255,.09)'
}

/** Brightness is applied as a black scrim over the whole reading app, not as a
 *  `filter: brightness()` on each surface. The two are mathematically the same
 *  — compositing black at alpha `1 - b` over colour C gives `C × b` — but a
 *  filter breaks `position: fixed` and `position: sticky` inside (and on) the
 *  element it's applied to in iOS WebKit, which detached the bottom nav from
 *  the bottom of the screen and stopped the reader's header sticking. Don't
 *  reintroduce a filter on any reading surface.
 *
 *  Returns the scrim's alpha: 0 at full brightness (nothing painted). */
export function dimAlpha(brightness: number): number {
  const clamped = Math.max(40, Math.min(100, brightness)) / 100
  return 1 - clamped
}
