/**
 * Solo boot prefetch: start the first puzzle request before React hydrates.
 *
 * /play is a static page. The first puzzle used to be requested only after hydration (≈0.9 s into a cold load on
 * a mid-range phone). The page now renders a tiny inline script (`soloBootScript()`) that resolves the first
 * round's length/seed exactly like `resolveSoloInit` (URL ?length/seed/daily → saved prefs → defaults), starts
 * `fetch('/api/puzzle?…')` as soon as the stylesheets are in, and leaves `{ length, seed, daily, promise }` on
 * `window`. `useSoloGame` claims that promise when the parameters match and falls back to its own fetch otherwise.
 *
 * Server-safe module (no 'use client'): the /play page imports the script string, and the constants are shared
 * with preferences.ts so the two resolvers can't drift (a unit test runs both on the same inputs).
 */
import { RACK_LENGTHS, type SoloPuzzle } from '../types'

/** localStorage key of the remembered preferences (see preferences.ts). */
export const PREFS_KEY = 'anagrams:prefs:v2'
export const DEFAULT_SOLO_LENGTH = 6
export const DEFAULT_SOLO_DURATION_SEC = 90

/** Same rule as isValidSeed in lib/game/core/puzzle.ts. */
const SEED_PATTERN = '^[A-Za-z0-9_-]{1,64}$'

export const SOLO_BOOT_GLOBAL = '__anagramsSoloBoot'

export interface SoloBoot {
  length: number
  /** The seed requested (null for the daily puzzle, whose seed the server picks). */
  seed: string | null
  daily: boolean
  promise: Promise<SoloPuzzle>
  /** Set once the response has arrived, so hydration can start the round synchronously. */
  puzzle?: SoloPuzzle
}

declare global {
  interface Window {
    __anagramsSoloBoot?: SoloBoot
  }
}

/**
 * The inline script. Plain ES2017, no dependencies, every step guarded: if anything fails (no fetch, blocked
 * storage, odd URL) it leaves nothing behind and the hook fetches as before. Seeds are 8 base36 characters from
 * crypto.getRandomValues with rejection sampling, like randomSeed() in lib/game/core/rng.ts.
 */
export function soloBootScript(): string {
  return `(function(){try{
var R=${JSON.stringify(RACK_LENGTHS)},L=${DEFAULT_SOLO_LENGTH},q=new URLSearchParams(location.search),n;
try{var p=JSON.parse(localStorage.getItem(${JSON.stringify(PREFS_KEY)})||"null");if(p&&typeof p==="object"){var v=p.length;if(typeof v==="number"||typeof v==="string"){n=Number(v);if(R.indexOf(n)>=0)L=n}}}catch(e){}
var ql=q.get("length");if(ql!==null){n=Number(ql);if(R.indexOf(n)>=0)L=n}
var d=q.get("daily")==="1",s=q.get("seed");if(!s||!new RegExp(${JSON.stringify(SEED_PATTERN)}).test(s))s=null;
var u="/api/puzzle?length="+L;
if(d){s=null;u+="&daily=1"}else{if(!s){var A="0123456789abcdefghijklmnopqrstuvwxyz",b=new Uint8Array(16);s="";while(s.length<8){crypto.getRandomValues(b);for(var i=0;i<16&&s.length<8;i++)if(b[i]<252)s+=A[b[i]%36]}}u+="&seed="+s}
var B={length:L,seed:s,daily:d};
B.promise=fetch(u,{credentials:"same-origin",priority:"high"}).then(function(r){if(!r.ok)throw new Error("HTTP "+r.status);return r.json()}).then(function(j){B.puzzle=j;return j});
B.promise.catch(function(){});
window.${SOLO_BOOT_GLOBAL}=B
}catch(e){}})()`
}

let claimed: SoloBoot | null | undefined

/**
 * The boot request, if it matches what the hook is about to load: same length, same daily flag, and the same seed
 * when the URL named one (otherwise any random seed will do; the daily puzzle ignores seeds, like `load` does). Reading it removes it from `window`; the same promise
 * is handed out again until `releaseSoloBoot()`, so StrictMode's double mount doesn't trigger a second request.
 */
export function claimSoloBoot(params: { length: number; seed?: string; daily?: boolean }): SoloBoot | null {
  if (claimed === undefined) {
    claimed = null
    if (typeof window !== 'undefined') {
      claimed = window[SOLO_BOOT_GLOBAL] ?? null
      try {
        delete window[SOLO_BOOT_GLOBAL]
      } catch {
        window[SOLO_BOOT_GLOBAL] = undefined
      }
    }
  }
  const boot = claimed
  if (!boot) return null
  const matches =
    boot.length === params.length &&
    boot.daily === !!params.daily &&
    (!!params.daily || params.seed === undefined || boot.seed === params.seed)
  return matches ? boot : null
}

/** Forget the boot request (after the first round has started, or failed). */
export function releaseSoloBoot(): void {
  claimed = null
}
