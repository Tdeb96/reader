// A bottom sheet that covers only part of the screen, not the whole page —
// used for Contents and the quick Setup panel. The page underneath stays
// partly visible (dimmed) above the sheet, so text never fully disappears
// behind a control surface; tapping that dimmed strip closes the sheet, same
// as tapping outside a native sheet.
//
// `topPercent` is where the sheet's top edge sits, as a percentage of the
// parent's height — the parent must be `position: relative` (both Reader and
// SpeedReader already are). Content above that line gets a translucent scrim;
// nothing below it is touched, since the sheet itself paints over it.

import type { ReactNode } from 'react'
import type { ReaderPalette } from '../../lib/readingTheme'

export default function PartialSheet({ palette, topPercent, onClose, children }: {
  palette: ReaderPalette
  topPercent: number
  onClose: () => void
  children: ReactNode
}) {
  return (
    <div style={{ position: 'absolute', inset: 0, zIndex: 20 }}>
      <div
        onClick={onClose}
        style={{
          position: 'absolute', left: 0, right: 0, top: 0, height: `${topPercent}%`,
          background: 'rgba(0,0,0,.4)', cursor: 'pointer',
        }}
      />
      <div style={{
        position: 'absolute', left: 0, right: 0, bottom: 0, top: `${topPercent}%`,
        display: 'flex', flexDirection: 'column',
        background: palette.bg,
        borderTop: `1px solid ${palette.hairline}`,
        boxShadow: '0 -12px 28px rgba(0,0,0,.4)',
      }}>
        {/* Drag-handle affordance — the sheet doesn't actually drag (tap the
            dimmed strip or DONE to close), but the bar signals "this slides". */}
        <div style={{ width: 34, height: 3, background: palette.faint, margin: '10px auto 0', flexShrink: 0 }} />
        <div style={{
          flex: 1, minHeight: 0, overflowY: 'auto',
          padding: '10px 20px 0',
          paddingBottom: 'max(var(--safe-bottom-ui), 24px)',
        }}>
          {children}
        </div>
      </div>
    </div>
  )
}
