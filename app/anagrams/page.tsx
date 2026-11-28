import { permanentRedirect } from 'next/navigation'

/** v1 route (it passed a `mode` prop GameBoard never accepted). Solo now lives at /play. */
export default function AnagramsRedirect(): never {
  permanentRedirect('/play')
}
