'use client'

import * as React from 'react'
import {
  BoardLayout,
  Countdown,
  EntrySlots,
  FeedbackBanner,
  FoundWords,
  GameControls,
  PlayerList,
  Rack,
  RoundTimer,
  ScoreBadge,
  WordProgress,
} from '@/components/game'
import { Button } from '@/components/ui/button'
import { scoreWord } from '@/lib/game/core/scoring'
import type { Feedback, FoundWord, PuzzleTotals, RackTile } from '@/lib/game/types'
import { PLAYERS, SCRAMBLES, TOTALS_10, TOTALS_6, TOTALS_7, found as mkFound, rackFrom } from '../mock'

/** Dev-only playable mock of the board (visual QA). Not the real game: no engine, a tiny fake word list. */
const FAKE_WORDS: Record<number, string[]> = {
  5: ['crate', 'trace', 'cater', 'react', 'care', 'race', 'acre', 'rate', 'tear', 'cat', 'car', 'arc', 'art', 'rat', 'tar', 'ear', 'era', 'are', 'eat', 'tea'],
  6: ['garden', 'danger', 'ranged', 'grand', 'range', 'anger', 'dare', 'read', 'dear', 'gear', 'rage', 'near', 'earn', 'end', 'den', 'red', 'nag', 'rag', 'age'],
  7: ['senator', 'treason', 'atoners', 'stoner', 'tenors', 'astern', 'stone', 'notes', 'roast', 'tears', 'rate', 'tone', 'ant', 'tea', 'sea', 'ore', 'eat', 'net', 'ten', 'not'],
  8: ['triangle', 'integral', 'alerting', 'relating', 'trailing', 'grain', 'giant', 'later', 'alter', 'train', 'tiger', 'liner', 'tile', 'rain', 'gate', 'tag', 'net', 'ear'],
  9: ['education', 'auctioned', 'cautioned', 'caution', 'auction', 'notice', 'action', 'atone', 'dance', 'actor', 'coat', 'cute', 'tide', 'ion', 'cut', 'act'],
  10: ['strawberry', 'brewery', 'barters', 'straw', 'warts', 'swear', 'wears', 'beast', 'start', 'tray', 'wary', 'brew', 'stab', 'best', 'bat', 'raw', 'saw', 'yes'],
}
const TOTALS: Record<number, PuzzleTotals> = {
  5: { words: 20, maxScore: 9_000, byLength: { 3: 12, 4: 4, 5: 4 } },
  6: TOTALS_6,
  7: TOTALS_7,
  8: { words: 142, maxScore: 120_000, byLength: { 3: 31, 4: 46, 5: 33, 6: 19, 7: 9, 8: 4 } },
  9: { words: 260, maxScore: 230_000, byLength: { 3: 45, 4: 80, 5: 64, 6: 40, 7: 20, 8: 8, 9: 3 } },
  10: TOTALS_10,
}
const points = scoreWord

export function BoardDemo({
  len,
  mode,
  overlay,
  urgent,
  typed,
  prefound,
}: {
  len: number
  mode: 'solo' | 'multi'
  overlay: 'none' | 'countdown' | 'paused'
  urgent: boolean
  typed: number
  prefound: number
}) {
  const [tiles, setTiles] = React.useState<RackTile[]>(() => rackFrom(SCRAMBLES[len]))
  const [picked, setPicked] = React.useState<number[]>(() => Array.from({ length: Math.min(typed, len) }, (_, i) => i))
  const [words, setWords] = React.useState<FoundWord[]>(() =>
    mkFound(FAKE_WORDS[len].filter((w) => w.length < len).slice(0, prefound)),
  )
  const [feedback, setFeedback] = React.useState<Feedback | null>(null)
  const nonce = React.useRef(1)
  const [t0] = React.useState(() => Date.now())
  const duration = 120_000
  const endsAt = urgent ? t0 + 9_000 : t0 + 87_000
  const [over, setOver] = React.useState(overlay)
  const [startsAt] = React.useState(() => Date.now() + 3_000)
  const score = words.reduce((s, w) => s + w.points, 0)

  const byId = React.useMemo(() => new Map(tiles.map((t) => [t.id, t])), [tiles])
  const letters = picked.map((id) => byId.get(id)!.letter)
  const word = letters.join('')

  const select = React.useCallback((id: number) => {
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
  }, [])
  const removeAt = React.useCallback((i: number) => setPicked((p) => p.filter((_, j) => j !== i)), [])
  const clear = React.useCallback(() => setPicked([]), [])
  const shuffle = React.useCallback(() => setTiles((t) => [...t].sort(() => Math.random() - 0.5)), [])
  const submit = React.useCallback(() => {
    const w = word
    let fb: Feedback
    if (w.length < 3) fb = { kind: 'too-short', word: w, nonce: nonce.current++ }
    else if (words.some((x) => x.word === w)) fb = { kind: 'duplicate', word: w, nonce: nonce.current++ }
    else if (!FAKE_WORDS[len].includes(w)) fb = { kind: 'not-a-word', word: w, nonce: nonce.current++ }
    else {
      const pangram = w.length === len
      fb = { kind: pangram ? 'pangram' : 'valid', word: w, points: points(w.length), nonce: nonce.current++ }
      setWords((ws) => [...ws, { word: w, points: points(w.length), pangram }])
    }
    setFeedback(fb)
    setPicked([])
  }, [word, words, len])

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (over !== 'none') return
      if (e.key === 'Enter') return submit()
      if (e.key === 'Escape') return clear()
      if (e.key === 'Backspace') return setPicked((p) => p.slice(0, -1))
      if (e.key === ' ') {
        e.preventDefault()
        return shuffle()
      }
      if (/^[a-z]$/i.test(e.key)) {
        const ch = e.key.toLowerCase()
        setPicked((p) => {
          const t = tiles.find((x) => x.letter === ch && !p.includes(x.id))
          return t ? [...p, t.id] : p
        })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [over, submit, clear, shuffle, tiles])

  const used = React.useMemo(() => new Set(picked), [picked])

  return (
    <BoardLayout
      status={
        <>
          <RoundTimer endsAt={endsAt} durationMs={duration} paused={over === 'paused'} />
          <ScoreBadge score={score} />
        </>
      }
      opponents={mode === 'multi' ? <PlayerList players={PLAYERS} meId="p-me" phase="playing" variant="strip" /> : undefined}
      progress={<WordProgress found={words} totals={TOTALS[len]} />}
      words={<FoundWords words={words} />}
      feedback={<FeedbackBanner feedback={feedback} />}
      entry={<EntrySlots length={len} letters={letters} onSlotSelect={removeAt} feedback={feedback} />}
      rack={<Rack tiles={tiles} usedIds={used} onSelect={select} />}
      controls={
        <GameControls
          canSubmit={letters.length >= 3}
          canClear={letters.length > 0}
          onSubmit={submit}
          onShuffle={shuffle}
          onClear={clear}
        />
      }
      overlay={
        over === 'countdown' ? (
          <Countdown startsAt={startsAt} onDone={() => setTimeout(() => setOver('none'), 600)} />
        ) : over === 'paused' ? (
          <div className="grid justify-items-center gap-4 text-center">
            <h2 className="text-display-md">Paused</h2>
            <p className="text-fg-muted">The clock stops while you&apos;re away.</p>
            <Button variant="primary" size="lg" onClick={() => setOver('none')}>
              Resume
            </Button>
          </div>
        ) : null
      }
    />
  )
}
