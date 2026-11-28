'use client'

import * as React from 'react'
import Link from 'next/link'
import { Play, Users, Volume2 } from 'lucide-react'
import {
  Countdown,
  EntrySlots,
  FeedbackBanner,
  FoundWords,
  GameControls,
  PointsTable,
  PlayerList,
  Rack,
  Ranking,
  ResultsHeader,
  RoomCode,
  RoundTimer,
  ScoreBadge,
  TileWord,
  WordGroups,
  WordProgress,
} from '@/components/game'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Kbd } from '@/components/ui/kbd'
import { Modal } from '@/components/ui/modal'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Switch } from '@/components/ui/switch'
import { scoreWord } from '@/lib/game/core/scoring'
import type { Feedback, FeedbackKind } from '@/lib/game/types'
import { ANSWERS_7, FOUND_7, PLAYERS, SCRAMBLES, TOTALS_10, TOTALS_6, TOTALS_7, found, rackFrom } from './mock'

const KINDS: FeedbackKind[] = ['valid', 'pangram', 'not-a-word', 'not-in-rack', 'duplicate', 'too-short', 'round-over']
const SAMPLE: Record<FeedbackKind, Omit<Feedback, 'nonce'>> = {
  valid: { kind: 'valid', word: 'stone', points: scoreWord(5) },
  pangram: { kind: 'pangram', word: 'senator', points: scoreWord(7) },
  'not-a-word': { kind: 'not-a-word', word: 'tosen' },
  'not-in-rack': { kind: 'not-in-rack', word: 'stoned' },
  duplicate: { kind: 'duplicate', word: 'rate' },
  'too-short': { kind: 'too-short', word: 'at' },
  'round-over': { kind: 'round-over', word: 'notes' },
}

function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 scroll-mt-20">
      <div>
        <h2 id={`${id}-title`} className="text-display-sm">
          {title}
        </h2>
        {description ? <p className="mt-1 max-w-prose text-sm text-fg-muted">{description}</p> : null}
      </div>
      {children}
    </section>
  )
}

function Demo({ label, children, className = '' }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-3 rounded-lg bg-felt-950/30 p-4 shadow-[inset_0_0_0_1px_rgb(var(--line)/0.1)] ${className}`}>
      <p className="eyebrow">{label}</p>
      {children}
    </div>
  )
}

const SWATCHES: Array<{ group: string; tokens: string[] }> = [
  { group: 'Felt', tokens: ['felt-950', 'felt-900', 'felt-800', 'felt-700', 'felt-600', 'felt-500', 'felt-400', 'felt-300'] },
  { group: 'Cream', tokens: ['cream-50', 'cream-100', 'cream-200', 'cream-300', 'cream-400'] },
  { group: 'Wood', tokens: ['wood-50', 'wood-100', 'wood-200', 'wood-300', 'wood-400', 'wood-500', 'wood-600', 'wood-700', 'wood-800'] },
  { group: 'Brass & ink', tokens: ['brass-200', 'brass-300', 'brass-400', 'brass-500', 'brass-600', 'brass-700', 'ink-500', 'ink-700', 'ink-900'] },
  {
    group: 'Semantic',
    tokens: ['success', 'success-surface', 'success-ink', 'danger', 'danger-strong', 'danger-surface', 'danger-ink', 'warning', 'warning-surface', 'warning-ink', 'info-surface', 'info-ink', 'bonus', 'bonus-surface', 'bonus-ink', 'focus'],
  },
]

export function Gallery() {
  // Interactive rack/entry demo
  const rack7 = React.useMemo(() => rackFrom(SCRAMBLES[7]), [])
  const [picked, setPicked] = React.useState<number[]>([0, 3, 4])
  const [feedback, setFeedback] = React.useState<Feedback | null>(null)
  const nonce = React.useRef(1)
  const fire = (kind: FeedbackKind, keep = false) => {
    const sample = SAMPLE[kind]
    setFeedback({ ...sample, nonce: nonce.current++ })
    if (!keep) setPicked([])
    else setPicked(Array.from(sample.word, (ch) => rack7.findIndex((t) => t.letter === ch)).filter((i) => i >= 0))
  }
  const toggle = (id: number) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
  const removeAt = (index: number) => setPicked((p) => p.filter((_, i) => i !== index))

  // Timer demos (stable per mount)
  const [t0] = React.useState(() => Date.now())
  const [score, setScore] = React.useState(4_200)
  const [countdownAt, setCountdownAt] = React.useState(() => Date.now() + 3_000)
  const [segLen, setSegLen] = React.useState(7)
  const [segDur, setSegDur] = React.useState(120)
  const [isPublic, setIsPublic] = React.useState(true)
  const [sound, setSound] = React.useState(false)
  const [modal, setModal] = React.useState<null | 'center' | 'sheet'>(null)
  const [kicked, setKicked] = React.useState<string | null>(null)

  return (
    <div className="mx-auto grid w-full max-w-content grid-cols-[minmax(0,1fr)] gap-12 px-gutter pb-24 pt-8">
      <header className="grid gap-3">
        <TileWord word="gallery" size="md" animate className="!w-auto" />
        <h1 className="text-display-lg">Component gallery</h1>
        <p className="max-w-prose text-fg-muted">
          Every v2 presentational component in every state, with mock data (dev only). Full-viewport boards:{' '}
          <Link className="text-fg-accent underline" href="/dev/gallery/board?len=7">7 letters</Link>,{' '}
          <Link className="text-fg-accent underline" href="/dev/gallery/board?len=10&mode=multi">10 letters, multiplayer</Link>,{' '}
          <Link className="text-fg-accent underline" href="/dev/gallery/board?len=6&overlay=countdown">countdown overlay</Link>.
        </p>
        <nav aria-label="Sections" className="flex flex-wrap gap-2 text-sm">
          {['tokens', 'controls', 'tiles', 'board-parts', 'status', 'feedback', 'players', 'results'].map((id) => (
            <a key={id} href={`#${id}`} className="rounded-pill bg-felt-950/40 px-3 py-2 font-bold text-cream-200 hover:text-cream-50">
              {id}
            </a>
          ))}
        </nav>
      </header>

      {/* ------------------------------------------------------------------------------------------ */}
      <Section id="tokens" title="Tokens" description="Colour tokens (rgb channels in app/globals.css), type scale, elevation.">
        <div className="grid gap-4">
          {SWATCHES.map((g) => (
            <Demo key={g.group} label={g.group}>
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-2">
                {g.tokens.map((t) => (
                  <li key={t} className="grid gap-1">
                    <span className="h-10 rounded-sm shadow-[inset_0_0_0_1px_rgb(255_255_255/0.15)]" style={{ background: `rgb(var(--${t}))` }} />
                    <code className="text-2xs text-cream-200">{t}</code>
                  </li>
                ))}
              </ul>
            </Demo>
          ))}
          <Demo label="Type scale (Fraunces 700 display · Figtree UI)">
            <p className="font-display text-display-xl leading-none">Anagrams</p>
            <p className="font-display text-display-lg">Display large</p>
            <p className="font-display text-display-md">Display medium</p>
            <p className="font-display text-display-sm">Display small</p>
            <p className="text-xl font-bold">UI xl bold — Unscramble your way to victory</p>
            <p className="text-base">UI base — A cozy word-play challenge with casino-style elegance.</p>
            <p className="text-sm text-fg-muted">UI small muted — secondary information</p>
            <p className="eyebrow">Eyebrow label</p>
            <p className="tabular text-2xl font-extrabold">0:59 · 12,400</p>
          </Demo>
          <Demo label="Elevation">
            <div className="flex flex-wrap gap-4">
              <span className="grid h-16 w-16 place-items-center rounded-md bg-wood-face font-display text-3xl text-ink-900 shadow-wood">A</span>
              <span className="grid h-16 w-24 place-items-center rounded-md bg-brass-face font-bold text-ink-900 shadow-brass">Brass</span>
              <span className="grid h-16 w-24 place-items-center rounded-md bg-felt-700 font-bold shadow-felt-raised">Raised</span>
              <span className="grid h-16 w-24 place-items-center rounded-md bg-felt-950/50 font-bold shadow-felt-inset">Inset</span>
              <span className="grid h-16 w-24 place-items-center rounded-md felt-panel font-bold">Panel</span>
            </div>
          </Demo>
        </div>
      </Section>

      {/* ------------------------------------------------------------------------------------------ */}
      <Section id="controls" title="Primitives" description="components/ui — buttons, fields, segmented controls, switches, badges, cards, modal.">
        <div className="grid gap-4 lg:grid-cols-2">
          <Demo label="Button variants">
            <div className="flex flex-wrap gap-3">
              <Button variant="primary">Play now</Button>
              <Button variant="secondary">Secondary</Button>
              <Button variant="wood">Wood</Button>
              <Button variant="ghost">Ghost</Button>
              <Button variant="danger">Leave room</Button>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="primary" size="lg">
                <Play aria-hidden="true" /> Large
              </Button>
              <Button variant="secondary" size="sm">
                <Users aria-hidden="true" /> Small
              </Button>
              <Button variant="wood" size="icon" aria-label="Sound on">
                <Volume2 aria-hidden="true" />
              </Button>
              <Button variant="ghost" size="icon-sm" aria-label="Sound on (small)">
                <Volume2 aria-hidden="true" />
              </Button>
              <Button variant="primary" disabled>
                Disabled
              </Button>
              <Button variant="secondary" asChild>
                <Link href="#controls">Link as button</Link>
              </Button>
            </div>
          </Demo>
          <Demo label="Fields">
            <Field label="Display name" htmlFor="g-name" hint="Shown to other players. 1–20 characters.">
              <Input id="g-name" defaultValue="Victor" aria-describedby="g-name-hint" />
            </Field>
            <Field label="Room code" htmlFor="g-code" error="No room with that code.">
              <Input id="g-code" variant="code" placeholder="K7QMX" maxLength={5} invalid aria-describedby="g-code-error" />
            </Field>
          </Demo>
          <Demo label="Segmented control · switch">
            <SegmentedControl
              label="Letters"
              options={[5, 6, 7, 8, 9, 10].map((n) => ({ value: n, label: String(n) }))}
              value={segLen}
              onChange={setSegLen}
            />
            <SegmentedControl
              label="Round length"
              options={[
                { value: 60, label: '1:00', hint: 'quick' },
                { value: 90, label: '1:30' },
                { value: 120, label: '2:00' },
                { value: 180, label: '3:00' },
                { value: 300, label: '5:00', hint: 'long' },
              ]}
              value={segDur}
              onChange={setSegDur}
            />
            <Switch label="Public room" description="Listed in the lobby browser" checked={isPublic} onCheckedChange={setIsPublic} />
            <Switch label="Sound effects" checked={sound} onCheckedChange={setSound} disabled={false} />
          </Demo>
          <Demo label="Badges · kbd">
            <div className="flex flex-wrap gap-2">
              <Badge>Neutral</Badge>
              <Badge tone="outline">Outline</Badge>
              <Badge tone="brass">Host</Badge>
              <Badge tone="success">Ready</Badge>
              <Badge tone="danger">Offline</Badge>
              <Badge tone="warning">Waiting</Badge>
              <Badge tone="info">Info</Badge>
              <Badge tone="brass" size="md">
                New best!
              </Badge>
            </div>
            <p className="text-sm text-fg-muted">
              Type letters, <Kbd>Enter</Kbd> to submit, <Kbd>Esc</Kbd> to clear, <Kbd>Space</Kbd> to shuffle.
            </p>
          </Demo>
          <Card>
            <CardHeader>
              <CardTitle>Card · panel</CardTitle>
              <CardDescription>Felt panel with a hairline and soft shadow.</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-sm">Content goes here.</p>
            </CardContent>
            <CardFooter>
              <Button variant="primary" onClick={() => setModal('center')}>
                Open modal
              </Button>
              <Button variant="secondary" onClick={() => setModal('sheet')}>
                Open sheet
              </Button>
            </CardFooter>
          </Card>
          <Card variant="rail" padding="lg" className="grid gap-3">
            <CardTitle as="h3">Card · rail</CardTitle>
            <p className="text-sm text-fg-muted">Felt framed by a wooden rail, for hero blocks.</p>
            <RoomCode code="K7QMX" size="lg" />
          </Card>
        </div>
        <Modal
          open={modal !== null}
          onOpenChange={(open) => !open && setModal(null)}
          variant={modal ?? 'center'}
          title="STONE"
          description="noun · 1 definition"
          footer={
            <Button variant="primary" onClick={() => setModal(null)}>
              Done
            </Button>
          }
        >
          <p>A hard, solid, non-metallic mineral matter of which rock is made.</p>
        </Modal>
      </Section>

      {/* ------------------------------------------------------------------------------------------ */}
      <Section id="tiles" title="Tiles" description="CSS-only sizing: one row while every cell can be ≥44px, otherwise two balanced rows.">
        <div className="grid gap-4">
          <Demo label="TileWord sizes">
            <TileWord word="anagrams" size="lg" animate />
            <TileWord word="anagrams" size="md" />
            <TileWord word="anagrams" size="sm" />
          </Demo>
          <Demo label="PointsTable (landing / rules)" className="max-w-md">
            <PointsTable
              rows={[3, 4, 5, 6, 7, 8, 9, 10].map((length) => ({ length, points: scoreWord(length) }))}
            />
          </Demo>
          <div className="grid gap-4 md:grid-cols-2">
            {[5, 6, 8, 9, 10].map((len) => (
              <Demo key={len} label={`Rack · ${len} letters (2 used)`}>
                <Rack tiles={rackFrom(SCRAMBLES[len])} usedIds={new Set([1, 3])} onSelect={() => {}} />
              </Demo>
            ))}
            <Demo label="Rack · narrow container (300px), 10 letters → 2 rows">
              <div style={{ width: 300 }}>
                <Rack tiles={rackFrom(SCRAMBLES[10])} usedIds={new Set()} onSelect={() => {}} />
              </div>
            </Demo>
            <Demo label="Rack · disabled">
              <Rack tiles={rackFrom(SCRAMBLES[7])} usedIds={new Set([2])} onSelect={() => {}} disabled />
            </Demo>
            <Demo label="Rack · loading placeholder">
              <Rack tiles={[]} usedIds={new Set()} onSelect={() => {}} placeholderCount={7} />
            </Demo>
          </div>
        </div>
      </Section>

      {/* ------------------------------------------------------------------------------------------ */}
      <Section id="board-parts" title="Entry, rack, controls" description="Interactive: tap tiles, tap slots, fire outcomes (with the entry cleared → ghost, or kept → flash).">
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <Demo label="Interactive (7 letters)" className="max-w-xl">
            <FeedbackBanner feedback={feedback} />
            <EntrySlots length={7} letters={picked.map((id) => rack7[id].letter)} onSlotSelect={removeAt} feedback={feedback} />
            <Rack tiles={rack7} usedIds={new Set(picked)} onSelect={toggle} />
            <GameControls
              canSubmit={picked.length >= 3}
              canClear={picked.length > 0}
              onSubmit={() => fire('valid')}
              onShuffle={() => {}}
              onClear={() => setPicked([])}
            />
            <div className="flex flex-wrap gap-2">
              {KINDS.map((k) => (
                <Button key={k} size="sm" variant="ghost" onClick={() => fire(k)}>
                  {k}
                </Button>
              ))}
              <Button size="sm" variant="ghost" onClick={() => fire('not-a-word', true)}>
                not-a-word (kept)
              </Button>
            </div>
          </Demo>
          <div className="grid content-start gap-4">
            <Demo label="Entry · empty (next slot marked)">
              <EntrySlots length={6} letters={[]} onSlotSelect={() => {}} feedback={null} />
            </Demo>
            <Demo label="Entry · full, 9 letters (wraps)">
              <EntrySlots length={9} letters={Array.from('education')} onSlotSelect={() => {}} feedback={null} />
            </Demo>
            <Demo label="Controls · cannot submit / disabled">
              <GameControls canSubmit={false} canClear={false} onSubmit={() => {}} onShuffle={() => {}} onClear={() => {}} />
              <GameControls canSubmit canClear disabled onSubmit={() => {}} onShuffle={() => {}} onClear={() => {}} />
            </Demo>
          </div>
        </div>
      </Section>

      {/* ------------------------------------------------------------------------------------------ */}
      <Section id="status" title="Status" description="RoundTimer (self-ticking, ≤1 commit/s), ScoreBadge, WordProgress, FoundWords.">
        <div className="grid gap-4 md:grid-cols-2">
          <Demo label="Timer · running (2:00 round)">
            <RoundTimer endsAt={t0 + 95_000} durationMs={120_000} />
          </Demo>
          <Demo label="Timer · urgent (last 10 s)">
            <RoundTimer endsAt={t0 + 9_500} durationMs={60_000} />
          </Demo>
          <Demo label="Timer · paused">
            <RoundTimer endsAt={t0 + 47_000} durationMs={90_000} paused />
          </Demo>
          <Demo label="Timer · done">
            <RoundTimer endsAt={t0 - 1} durationMs={60_000} />
          </Demo>
          <Demo label="Timer · not started (endsAt null)">
            <RoundTimer endsAt={null} durationMs={90_000} />
          </Demo>
          <Demo label="Progress · loading skeleton (totals null)">
            <WordProgress found={[]} totals={null} placeholderLengths={[3, 4, 5, 6, 7]} />
          </Demo>
          <Demo label="Score (click to add points)">
            <div className="flex items-end justify-between gap-4">
              <Button size="sm" onClick={() => setScore((s) => s + 1200)}>
                +1,200
              </Button>
              <Button size="sm" onClick={() => setScore((s) => s + 300)}>
                +300
              </Button>
              <ScoreBadge score={score} />
            </div>
          </Demo>
          <Demo label="Status row (as in BoardLayout)">
            <div className="flex items-end gap-4">
              <div className="min-w-0 flex-1">
                <RoundTimer endsAt={t0 + 63_000} durationMs={120_000} />
              </div>
              <ScoreBadge score={score} />
            </div>
          </Demo>
          <Demo label="Progress · 6 letters">
            <WordProgress found={found(['dare', 'gear', 'range', 'garden', 'end'], 6)} totals={TOTALS_6} />
          </Demo>
          <Demo label="Progress · 10 letters, 817 answers">
            <WordProgress
              found={found(Array.from({ length: 143 }, (_, i) => 'w'.repeat(3 + (i % 6)) + i))}
              totals={TOTALS_10}
            />
          </Demo>
          <Demo label="Found words · empty">
            <FoundWords words={[]} />
          </Demo>
          <Demo label="Found words · with pangram, selectable">
            <div className="h-40">
              <FoundWords words={FOUND_7} onWordSelect={() => {}} />
            </div>
          </Demo>
        </div>
      </Section>

      {/* ------------------------------------------------------------------------------------------ */}
      <Section id="feedback" title="Feedback" description="One pill per outcome kind (fades after ~2.5 s; the row keeps its height).">
        <div className="grid gap-3 sm:grid-cols-2">
          {KINDS.map((k, i) => (
            <Demo key={k} label={k}>
              <FeedbackBanner feedback={{ ...SAMPLE[k], nonce: 100 + i }} live="off" className="[&>span]:![animation:none]" />
            </Demo>
          ))}
        </div>
      </Section>

      {/* ------------------------------------------------------------------------------------------ */}
      <Section id="players" title="Players & countdown">
        <div className="grid gap-4 lg:grid-cols-2">
          <Demo label="Lobby (host view: kick buttons, open seats, spectator)">
            <PlayerList
              players={PLAYERS.filter((p) => p.id !== kicked)}
              meId="p-ada"
              phase="lobby"
              maxPlayers={6}
              onKick={setKicked}
            />
          </Demo>
          <Demo label="Results / in round (ranked)">
            <PlayerList players={PLAYERS} meId="p-me" phase="results" />
          </Demo>
          <Demo label="In-round strip">
            <PlayerList players={PLAYERS} meId="p-me" phase="playing" variant="strip" />
          </Demo>
          <Demo label="Countdown">
            <div className="relative grid min-h-[22rem] place-items-center rounded-lg bg-felt-800/60">
              <Countdown key={countdownAt} startsAt={countdownAt} />
            </div>
            <Button size="sm" onClick={() => setCountdownAt(Date.now() + 3_000)}>
              Restart countdown
            </Button>
          </Demo>
        </div>
      </Section>

      {/* ------------------------------------------------------------------------------------------ */}
      <Section id="results" title="Results">
        <div className="grid gap-4 lg:grid-cols-2">
          <Card padding="lg">
            <ResultsHeader title="Time's up!" score={18_400} maxScore={61_300} found={13} total={87} isNewBest />
          </Card>
          <Card padding="lg">
            <ResultsHeader score={6_200} maxScore={61_300} found={7} total={87} personalBest={18_400} />
          </Card>
          <Card padding="lg">
            <WordGroups groups={ANSWERS_7} onWordSelect={() => {}} />
          </Card>
          <Card padding="lg">
            <Ranking
              meId="p-me"
              rows={[...PLAYERS]
                .filter((p) => !p.spectating)
                .sort((a, b) => b.score - a.score)
                .map((p) => ({ playerId: p.id, name: p.name, score: p.score, words: p.wordCount ? ['stone', 'notes', 'tears'].slice(0, p.wordCount) : [] }))}
            />
          </Card>
        </div>
      </Section>

      {/* ------------------------------------------------------------------------------------------ */}
      <Section id="board" title="Board (embedded at phone size)" description="The full BoardLayout at 390×844 and 844×390.">
        <div className="flex max-w-full gap-6 overflow-x-auto pb-2" tabIndex={0} role="region" aria-label="Board previews">
          <iframe title="Board, phone portrait" src="/dev/gallery/board?len=7&embed=1" width={390} height={844} className="shrink-0 rounded-xl border-0 shadow-overlay" />
          <iframe title="Board, phone landscape" src="/dev/gallery/board?len=8&embed=1" width={844} height={390} className="shrink-0 rounded-xl border-0 shadow-overlay" />
        </div>
      </Section>
    </div>
  )
}
