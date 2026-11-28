// `node --import ./scripts/lib/register-ts.mjs some-script.mjs` — lets scripts import lib/**/*.ts (see ts-resolve-hooks.mjs).
import { register } from 'node:module'

register('./ts-resolve-hooks.mjs', import.meta.url)
