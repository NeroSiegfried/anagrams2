/**
 * Test adapter: exposes an in-process PGlite (real Postgres compiled to WASM) through the subset of Neon's
 * `NeonQueryFunction` API the server uses — lazy tagged-template queries, `sql.query(text, params)` and
 * `sql.transaction([...])` executed inside ONE real transaction. Lets the DB code run against actual SQL in vitest
 * without a server.
 */
import type { PGlite, Transaction } from '@electric-sql/pglite'
import type { Sql } from '../db'

interface LazyQuery extends PromiseLike<unknown[]> {
  readonly text: string
  readonly params: unknown[]
  catch<T>(onRejected: (reason: unknown) => T | PromiseLike<T>): Promise<unknown[] | T>
  finally(onFinally: () => void): Promise<unknown[]>
}

type LooseSql = ((strings: TemplateStringsArray, ...values: unknown[]) => LazyQuery) & {
  query: (text: string, params?: unknown[]) => LazyQuery
  transaction: (queries: LazyQuery[] | ((s: LooseSql) => LazyQuery[])) => Promise<unknown[][]>
}

export function createPgliteSql(db: PGlite): Sql {
  const run = async (runner: PGlite | Transaction, text: string, params: unknown[]) =>
    (await runner.query(text, params)).rows

  const lazy = (text: string, params: unknown[]): LazyQuery => {
    let promise: Promise<unknown[]> | null = null
    const exec = () => (promise ??= run(db, text, params))
    return {
      text,
      params,
      then: (onFulfilled, onRejected) => exec().then(onFulfilled, onRejected),
      catch: (onRejected) => exec().catch(onRejected),
      finally: (onFinally) => exec().finally(onFinally),
    }
  }

  const sql = ((strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0]
    values.forEach((_, i) => {
      text += `$${i + 1}${strings[i + 1]}`
    })
    return lazy(text, values)
  }) as LooseSql

  sql.query = (text, params = []) => lazy(text, params)
  sql.transaction = async (queries) => {
    const list = typeof queries === 'function' ? queries(sql) : queries
    return db.transaction(async (tx) => {
      const out: unknown[][] = []
      for (const q of list) out.push(await run(tx, q.text, q.params))
      return out
    })
  }
  return sql as unknown as Sql
}
