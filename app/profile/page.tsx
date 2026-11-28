import { permanentRedirect } from 'next/navigation'

/** v1 profile page (it showed hard-coded mock history). Name and the optional account now live in Settings. */
export default function ProfileRedirect(): never {
  permanentRedirect('/settings')
}
