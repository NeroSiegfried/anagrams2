/**
 * Seeded randomness. Same seed ⇒ same sequence on every machine and runtime (pure 32-bit integer math).
 */

/** String → 32-bit unsigned seed (FNV-1a over UTF-16 code units, then the murmur3 finaliser for avalanche). */
export function seedFrom(seed: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  h ^= h >>> 16
  return h >>> 0
}

/** Mulberry32 PRNG: returns a function producing floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Fisher–Yates shuffle. Returns a new array; the input is not modified. */
export function shuffle<T>(items: readonly T[], rand: () => number): T[] {
  const out = items.slice()
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    const tmp = out[i]
    out[i] = out[j]
    out[j] = tmp
  }
  return out
}

const SEED_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz'
const SEED_LENGTH = 8

/** 8 random base36 characters from the platform CSPRNG (Web Crypto: browsers and Node ≥ 19). */
export function randomSeed(): string {
  let out = ''
  const bytes = new Uint8Array(16)
  while (out.length < SEED_LENGTH) {
    globalThis.crypto.getRandomValues(bytes)
    for (let i = 0; i < bytes.length && out.length < SEED_LENGTH; i++) {
      // Rejection sampling: 252 = 36 * 7, so values below it map uniformly onto the alphabet.
      if (bytes[i] < 252) out += SEED_ALPHABET[bytes[i] % 36]
    }
  }
  return out
}
