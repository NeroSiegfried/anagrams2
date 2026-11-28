import { permanentRedirect } from 'next/navigation'

/** v1 lobby links (/play/multiplayer/:id/lobby): the room page now covers lobby, round and results. */
export default function LobbyRedirect({ params }: { params: { code: string } }): never {
  permanentRedirect(`/play/multiplayer/${encodeURIComponent(params.code.toUpperCase())}`)
}
