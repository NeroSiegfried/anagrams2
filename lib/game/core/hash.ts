/**
 * Answer hashing for multiplayer rounds (AD-8): clients get `fnv1a32Hex(salt + word)` for every answer so they can
 * judge instantly without the plaintext list. Not a security boundary — the server still judges every word.
 */

/** 32-bit FNV-1a over UTF-16 code units (identical to the byte-wise hash for ASCII input). */
export function fnv1a32(input: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** FNV-1a as 8 lowercase hex characters. */
export function fnv1a32Hex(input: string): string {
  return fnv1a32(input).toString(16).padStart(8, '0')
}

/** Hash of one answer for a round with the given salt. */
export function answerHash(salt: string, word: string): string {
  return fnv1a32Hex(salt + word)
}
