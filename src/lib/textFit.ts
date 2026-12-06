// Fit-to-width sizing for the flashed chunk.
//
// A two- or three-word chunk, or a single long word, is easily wider than a
// phone screen at the configured flash size. Measuring is done on a canvas
// rather than by rendering and reading back `scrollWidth`, because this runs
// once per flash — up to ~16 times a second — and a layout read per word would
// mean a forced reflow per word.

const REF_SIZE = 100   // measure once at a reference size; width scales linearly

let ctx: CanvasRenderingContext2D | null | undefined

function measure(text: string): number {
  if (text === '') return 0
  if (ctx === undefined) ctx = document.createElement('canvas').getContext('2d')
  if (!ctx) return text.length * REF_SIZE * 0.42   // no canvas: rough condensed-type estimate
  ctx.font = `600 ${REF_SIZE}px 'Barlow Condensed', sans-serif`
  return ctx.measureText(text).width
}

/** Largest font size at or below `baseSize` at which `text` fits `maxWidth`.
 *
 *  With pivot alignment the text isn't simply centred: the pivot letter holds
 *  the middle column and the two sides are equal-width columns, so the binding
 *  constraint is the *longer* side, doubled — a word can be well within the
 *  screen overall and still overflow its side of the pivot. */
export function fitFlashFontSize(
  text: string,
  pivot: number | null,
  maxWidth: number,
  baseSize: number,
  minSize = 16,
): number {
  if (text === '' || maxWidth <= 0) return baseSize

  let requiredAtRef: number
  if (pivot == null) {
    requiredAtRef = measure(text)
  } else {
    const before = measure(text.slice(0, pivot))
    const pivotChar = measure(text.slice(pivot, pivot + 1))
    const after = measure(text.slice(pivot + 1))
    requiredAtRef = 2 * Math.max(before, after) + pivotChar
  }
  if (requiredAtRef <= 0) return baseSize

  const fitting = Math.floor((maxWidth / requiredAtRef) * REF_SIZE)
  return Math.max(minSize, Math.min(baseSize, fitting))
}
