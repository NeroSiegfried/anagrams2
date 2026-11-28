import { permanentRedirect } from 'next/navigation'

/**
 * v1 "all possible words" page. v2 shows every missed word (with definitions) on the results screen itself, so old
 * links go to a fresh round.
 */
export default function WordsRedirect(): never {
  permanentRedirect('/play')
}
