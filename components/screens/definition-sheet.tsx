'use client'

import { useEffect, useState } from 'react'
import { Modal } from '@/components/ui/modal'
import { api, isAbortError, type WordInfo } from '@/lib/game/client/api'
import { formatPoints } from '@/lib/game/client/copy'
import { scoreWord } from '@/lib/game/core/scoring'

type Lookup = { status: 'loading' } | { status: 'done'; info: WordInfo } | { status: 'error' }

/** Definitions don't change: keep them for the life of the page. */
const cache = new Map<string, WordInfo>()

function useDefinition(word: string | null): Lookup | null {
  const [lookup, setLookup] = useState<Lookup | null>(null)
  useEffect(() => {
    if (!word) {
      setLookup(null)
      return
    }
    const hit = cache.get(word)
    if (hit) {
      setLookup({ status: 'done', info: hit })
      return
    }
    setLookup({ status: 'loading' })
    const ctrl = new AbortController()
    api.word(word, ctrl.signal).then(
      (info) => {
        cache.set(word, info)
        setLookup({ status: 'done', info })
      },
      (err) => {
        if (!isAbortError(err)) setLookup({ status: 'error' })
      },
    )
    return () => ctrl.abort()
  }, [word])
  return lookup
}

/** Bottom sheet with a word's definitions (tap a word on a results screen). */
export function DefinitionSheet({ word, onClose }: { word: string | null; onClose(): void }) {
  const lookup = useDefinition(word)
  const [shown, setShown] = useState(word)
  // Keep the last word while the sheet animates closed.
  useEffect(() => {
    if (word) setShown(word)
  }, [word])
  const w = word ?? shown ?? ''

  return (
    <Modal
      open={!!word}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      title={w.toUpperCase()}
      description={w ? `${w.length} letters · ${formatPoints(scoreWord(w.length))} points` : undefined}
      variant="sheet"
      closeLabel="Close"
    >
      <div aria-live="polite" aria-busy={lookup?.status === 'loading'}>
        {!lookup || lookup.status === 'loading' ? (
          <p>Looking it up…</p>
        ) : lookup.status === 'error' ? (
          <p>Couldn&apos;t load a definition right now. Check your connection and try again.</p>
        ) : lookup.info.entries.length === 0 ? (
          <p>No definition available for this word. It&apos;s in the game&apos;s word list, but our dictionary has no entry for it.</p>
        ) : (
          <>
            <ol className="flex list-decimal flex-col gap-3 pl-5">
              {lookup.info.entries.slice(0, 6).map((e, i) => (
                <li key={i}>
                  {e.partOfSpeech ? <em>{e.partOfSpeech}. </em> : null}
                  {e.definition}
                  {e.example ? <p className="mt-1 opacity-80">&ldquo;{e.example}&rdquo;</p> : null}
                </li>
              ))}
            </ol>
            {lookup.info.source === 'wiktionary' ? (
              <p className="mt-4 text-sm opacity-80">
                From{' '}
                <a href={`https://en.wiktionary.org/wiki/${encodeURIComponent(w)}`} target="_blank" rel="noreferrer">
                  Wiktionary
                </a>
                , CC BY-SA 4.0.
              </p>
            ) : null}
          </>
        )}
      </div>
    </Modal>
  )
}
