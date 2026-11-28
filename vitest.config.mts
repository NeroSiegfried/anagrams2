import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./', import.meta.url)) },
  },
  test: {
    // Unit tests live next to the code: lib/game/core, lib/game/client, lib/server, app/api.
    include: ['lib/**/*.test.ts', 'lib/**/*.test.tsx', 'app/**/*.test.ts', 'components/**/*.test.tsx', 'scripts/**/*.test.mjs'],
    exclude: ['**/node_modules/**', 'bench/**', '.next*/**'],
    environment: 'node',
    // Cheap password hashing in tests (production default is 12).
    env: { BCRYPT_COST: '4', LOG_LEVEL: 'warn' },
    // Room-service tests use fake timers; keep the default isolation so globalThis singletons don't leak between files.
    restoreMocks: true,
  },
})
