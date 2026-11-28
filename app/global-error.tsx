'use client'

/** Last-resort boundary (the root layout itself failed): plain markup, no app components. */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset(): void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: 'system-ui, sans-serif', background: '#0d4f2c', color: '#fef3c7' }}>
        <main style={{ maxWidth: 28 * 16, margin: '4rem auto', padding: '0 1rem', textAlign: 'center' }}>
          <h1>Something went wrong</h1>
          <p>Anagrams couldn&apos;t load. Try again in a moment.</p>
          <button type="button" onClick={reset} style={{ minHeight: 44, padding: '0 1.25rem', fontSize: '1rem' }}>
            Try again
          </button>
        </main>
      </body>
    </html>
  )
}
