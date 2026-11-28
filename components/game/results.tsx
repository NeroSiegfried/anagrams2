import * as React from 'react'
import clsx from 'clsx'
import { ChevronDown, Trophy } from 'lucide-react'
import { PlayerChip } from './player-chip'
import styles from './results.module.css'

const fmt = (n: number) => n.toLocaleString('en-US')

/* ---------------------------------------------------------------------------------------------------- */

export interface ResultsHeaderProps {
  score: number
  maxScore: number
  found: number
  total: number
  personalBest?: number
  isNewBest?: boolean
  /** Visual heading (rendered as <h2>); the page's <h1> stays with the screen. */
  title?: React.ReactNode
  /** Copy overrides. */
  labels?: Partial<{ of: string; words: string; best: string; newBest: string; score: string }>
  className?: string
}

/** End-of-round headline: big score, share of the maximum, words found, personal best. Server-safe. */
export function ResultsHeader({
  score,
  maxScore,
  found,
  total,
  personalBest,
  isNewBest,
  title,
  labels,
  className,
}: ResultsHeaderProps) {
  const l = { of: 'of {max} possible', words: 'Words', best: 'Personal best', newBest: 'New best!', score: 'Score', ...labels }
  const pct = maxScore > 0 ? Math.min(100, (score / maxScore) * 100) : 0
  return (
    <div className={clsx(styles.header, className)}>
      {title ? <h2 className={styles.title}>{title}</h2> : null}
      <div className={styles.scoreBlock}>
        <span className="eyebrow">{l.score}</span>
        <span className={styles.score}>{fmt(score)}</span>
        <span className={styles.of}>{l.of.replace('{max}', fmt(maxScore))}</span>
        <span className={styles.bar} aria-hidden="true">
          <span className={styles.barFill} style={{ inlineSize: `${pct}%` }} />
        </span>
      </div>
      <dl className={styles.stats}>
        <div className={styles.stat}>
          <dt className="eyebrow">{l.words}</dt>
          <dd>
            <strong>{fmt(found)}</strong>
            <span className={styles.statOf}> / {fmt(total)}</span>
          </dd>
        </div>
        {personalBest !== undefined || isNewBest ? (
          <div className={styles.stat} data-new-best={isNewBest ? 'true' : undefined}>
            <dt className="eyebrow">{l.best}</dt>
            <dd>
              {isNewBest ? (
                <span className={styles.newBest}>
                  <Trophy aria-hidden="true" />
                  {l.newBest}
                </span>
              ) : (
                <strong>{fmt(personalBest ?? 0)}</strong>
              )}
            </dd>
          </div>
        ) : null}
      </dl>
    </div>
  )
}

/* ---------------------------------------------------------------------------------------------------- */

export interface WordGroupWord {
  word: string
  points: number
  found: boolean
  pangram?: boolean
}

export interface WordGroupsProps {
  /** One group per word length (any order; shown longest first). */
  groups: ReadonlyArray<{ length: number; words: readonly WordGroupWord[] }>
  /** When set, every word is a <button> (e.g. open its definition). */
  onWordSelect?: (word: string) => void
  /** Group heading; "{n}" is replaced with the length. */
  groupLabel?: string
  /** Legend copy. */
  legend?: Partial<{ found: string; missed: string }>
  className?: string
}

/** All answers by length: found words as wooden chips, missed ones as outlined chips, pangrams in brass. */
export function WordGroups({ groups, onWordSelect, groupLabel = '{n} letters', legend, className }: WordGroupsProps) {
  const l = { found: 'Found', missed: 'Missed', ...legend }
  const sorted = [...groups].sort((a, b) => b.length - a.length)
  return (
    <div className={clsx(styles.groups, className)}>
      <p className={styles.legend}>
        <span className={styles.legendItem}>
          <span className={styles.swatch} data-found="true" aria-hidden="true" />
          {l.found}
        </span>
        <span className={styles.legendItem}>
          <span className={styles.swatch} aria-hidden="true" />
          {l.missed}
        </span>
      </p>
      {sorted.map((group) => {
        const got = group.words.filter((w) => w.found).length
        return (
          <section key={group.length} className={styles.group}>
            <h3 className={styles.groupTitle}>
              <span>{groupLabel.replace('{n}', String(group.length))}</span>
              <span className={styles.groupCount}>
                {got} / {group.words.length}
              </span>
            </h3>
            <ul className={styles.words}>
              {group.words.map((w) => {
                const content = (
                  <>
                    <span className="sr-only">{w.found ? `${l.found}: ` : `${l.missed}: `}</span>
                    {w.word}
                  </>
                )
                return (
                  <li key={w.word}>
                    {onWordSelect ? (
                      <button
                        type="button"
                        className={styles.word}
                        data-found={w.found ? 'true' : 'false'}
                        data-pangram={w.pangram ? 'true' : undefined}
                        onClick={() => onWordSelect(w.word)}
                      >
                        {content}
                      </button>
                    ) : (
                      <span
                        className={styles.word}
                        data-found={w.found ? 'true' : 'false'}
                        data-pangram={w.pangram ? 'true' : undefined}
                      >
                        {content}
                      </span>
                    )}
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
    </div>
  )
}

/* ---------------------------------------------------------------------------------------------------- */

export interface RankingRow {
  playerId: string
  name: string
  score: number
  words: readonly string[]
}

export interface RankingProps {
  /** Sorted by score, best first. */
  rows: readonly RankingRow[]
  meId: string
  labels?: Partial<{ you: string; words: string; word: string }>
  className?: string
}

/** Multiplayer standings with medals for the top three; each player's words fold out (native <details>). */
export function Ranking({ rows, meId, labels, className }: RankingProps) {
  const l = { you: 'You', words: '{n} words', word: '1 word', ...labels }
  return (
    <ol className={clsx(styles.ranking, className)}>
      {rows.map((row, index) => {
        const place = index > 0 && rows[index - 1].score === row.score ? undefined : index + 1
        const me = row.playerId === meId
        const count = row.words.length === 1 ? l.word : l.words.replace('{n}', String(row.words.length))
        return (
          <li key={row.playerId} className={styles.rankRow} data-place={index + 1} data-me={me ? 'true' : undefined}>
            <div className={styles.rankMain}>
              <span className={styles.place} data-place={index + 1} data-medal={index < 3 ? 'true' : undefined}>
                {place ?? index + 1}
              </span>
              <PlayerChip id={row.playerId} name={row.name} />
              <span className={styles.rankName}>
                {row.name}
                {me ? <span className={styles.you}>{l.you}</span> : null}
              </span>
              <span className={styles.rankScore}>{fmt(row.score)}</span>
            </div>
            {row.words.length > 0 ? (
              <details className={styles.details}>
                <summary className={styles.summary}>
                  {count}
                  <ChevronDown aria-hidden="true" className={styles.chevron} />
                </summary>
                <p className={styles.rankWords}>{row.words.join(' · ')}</p>
              </details>
            ) : (
              <p className={styles.noWords}>{count}</p>
            )}
          </li>
        )
      })}
    </ol>
  )
}
