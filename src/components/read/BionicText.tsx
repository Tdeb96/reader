// Renders a run of words either as plain text — bionic off, a single text
// node, cheap even for a 5,000-word chapter — or with each word's leading
// letters bolded to anchor the eye — bionic on, necessarily a node per word,
// since CSS can't selectively weight part of a text run. Reader.tsx and
// FlowReader.tsx both build every paragraph (and its plain/marked-sentence
// runs) out of this, rather than each rolling their own word loop.

import { Fragment } from 'react'
import { bionicBoldLength } from '../../lib/reading'

export default function BionicText({ words, bionic }: { words: string[]; bionic: boolean }) {
  if (!bionic) return <>{words.join(' ')}</>
  return (
    <>
      {words.map((w, i) => {
        const n = bionicBoldLength(w)
        return (
          <Fragment key={i}>
            <b style={{ fontWeight: 700 }}>{w.slice(0, n)}</b>{w.slice(n)}{i < words.length - 1 ? ' ' : ''}
          </Fragment>
        )
      })}
    </>
  )
}
