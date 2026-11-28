/**
 * Points per word length — the single source of truth for client and server.
 * Values are unchanged from v1's client table (v1 also had a second, conflicting `length * 10` table in
 * app/api/games/[id]/submit-word; that one is gone).
 */
export function scoreWord(length: number): number {
  if (length < 3) return 0
  if (length === 3) return 100
  if (length === 4) return 300
  if (length === 5) return 1200
  if (length === 6) return 2000
  return 2000 + 400 * (length - 6)
}

export function scoreWords(words: Iterable<string>): number {
  let total = 0
  for (const w of words) total += scoreWord(w.length)
  return total
}
