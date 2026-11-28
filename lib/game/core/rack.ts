/**
 * Rack arithmetic: letters are treated as a multiset (a rack with two "t"s can spell "letter" only once per "t").
 * Pure, no I/O — shared by client and server.
 */

/** Count each letter. Accepts a word ("letter") or a rack (["l","e","t","t","e","r"]). */
export function letterCounts(letters: string | readonly string[]): Record<string, number> {
  const counts: Record<string, number> = Object.create(null)
  for (const ch of letters) counts[ch] = (counts[ch] ?? 0) + 1
  return counts
}

/** True when `word` can be built from the rack, using each rack tile at most once (multiset containment). */
export function canSpell(word: string, rack: readonly string[]): boolean {
  if (word.length === 0 || word.length > rack.length) return false
  const counts = letterCounts(rack)
  for (const ch of word) {
    const n = counts[ch]
    if (!n) return false
    counts[ch] = n - 1
  }
  return true
}
