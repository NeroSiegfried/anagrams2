import * as React from 'react'
import clsx from 'clsx'
import styles from './points-table.module.css'

export interface PointsTableRow {
  length: number
  points: number
  /** "7+" style open-ended row: draws a trailing "+" after the tiles and uses `{n}+` in the default label. */
  orMore?: boolean
  /** Overrides the row label text. */
  label?: string
}

export interface PointsTableProps {
  /** One row per word length, e.g. [{ length: 3, points: 100 }, ...] (build it from scoreWord). */
  rows: ReadonlyArray<PointsTableRow>
  /** Column headings (visually hidden; the table keeps real header cells). "{n}" is replaced in `letters`. */
  labels?: Partial<{ length: string; points: string; letters: string }>
  /** Note under the table, e.g. "+400 for every extra letter". */
  footnote?: React.ReactNode
  className?: string
}

const fmt = (n: number) => n.toLocaleString('en-US')

/** Scoring table with a strip of mini wooden tiles per word length. A real <table>; server-safe. */
export function PointsTable({ rows, labels, footnote, className }: PointsTableProps) {
  const l = { length: 'Word length', points: 'Points', letters: '{n} letters', ...labels }
  return (
    <table className={clsx(styles.table, className)}>
      <thead className="sr-only">
        <tr>
          <th scope="col">{l.length}</th>
          <th scope="col">{l.points}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.length} className={styles.row}>
            <th scope="row" className={styles.lengthCell}>
              <span className={styles.lengthInner}>
                <span className={styles.tiles} aria-hidden="true">
                  {Array.from({ length: row.length }, (_, i) => (
                    <span key={i} className={styles.tile} />
                  ))}
                  {row.orMore ? <span className={styles.more}>+</span> : null}
                </span>
                <span className={styles.lengthLabel}>
                  {row.label ?? l.letters.replace('{n}', row.orMore ? `${row.length}+` : String(row.length))}
                </span>
              </span>
            </th>
            <td className={styles.points}>{fmt(row.points)}</td>
          </tr>
        ))}
      </tbody>
      {footnote ? (
        <tfoot>
          <tr>
            <td colSpan={2} className={styles.footnote}>
              {footnote}
            </td>
          </tr>
        </tfoot>
      ) : null}
    </table>
  )
}
