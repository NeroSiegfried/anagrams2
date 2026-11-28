/** Friendly guest names ("Clever Fox") and display-name validation. */
import { randomInt } from 'node:crypto'

const ADJECTIVES = [
  'Agile', 'Bold', 'Brave', 'Bright', 'Calm', 'Clever', 'Cosmic', 'Crafty', 'Daring', 'Dapper', 'Eager', 'Fancy',
  'Fearless', 'Gentle', 'Glad', 'Golden', 'Grand', 'Happy', 'Jolly', 'Keen', 'Kind', 'Lively', 'Lucky', 'Merry',
  'Mighty', 'Nimble', 'Noble', 'Plucky', 'Polite', 'Proud', 'Quick', 'Quiet', 'Rapid', 'Sharp', 'Shiny', 'Silly',
  'Sly', 'Smart', 'Snappy', 'Speedy', 'Spry', 'Steady', 'Sunny', 'Swift', 'Witty', 'Zany', 'Zesty', 'Wise',
]
const ANIMALS = [
  'Badger', 'Bear', 'Beaver', 'Bison', 'Cat', 'Cheetah', 'Crane', 'Crow', 'Deer', 'Dolphin', 'Eagle', 'Falcon',
  'Ferret', 'Finch', 'Fox', 'Gecko', 'Hare', 'Hawk', 'Heron', 'Ibis', 'Jaguar', 'Koala', 'Lemur', 'Lion', 'Llama',
  'Lynx', 'Marten', 'Moose', 'Newt', 'Otter', 'Owl', 'Panda', 'Parrot', 'Penguin', 'Puffin', 'Rabbit', 'Raven',
  'Robin', 'Seal', 'Sparrow', 'Squid', 'Stoat', 'Swan', 'Tiger', 'Toucan', 'Turtle', 'Walrus', 'Wolf', 'Wombat', 'Yak',
]

export function randomGuestName(): string {
  return `${ADJECTIVES[randomInt(ADJECTIVES.length)]} ${ANIMALS[randomInt(ANIMALS.length)]}`
}

export const NAME_MAX_LENGTH = 20

/**
 * Normalise a display name: strip control/format characters, collapse whitespace, trim.
 * Returns null unless the result is 1–20 characters.
 */
export function normalizeDisplayName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const cleaned = raw
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
  const length = [...cleaned].length
  if (length < 1 || length > NAME_MAX_LENGTH) return null
  return cleaned
}
