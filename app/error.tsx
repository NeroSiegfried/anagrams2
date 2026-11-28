'use client'

import Link from 'next/link'
import { useEffect, useRef } from 'react'
import { Button } from '@/components/ui/button'

/** Route-level error boundary: keeps the root layout, offers a retry without a full reload. */
export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset(): void }) {
  const headingRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    console.error(error)
    headingRef.current?.focus()
  }, [error])

  return (
    <main id="main" className="mx-auto flex w-full max-w-md flex-col items-center gap-4 px-4 py-16 text-center">
      <h1 ref={headingRef} tabIndex={-1} className="outline-none">
        Something went wrong
      </h1>
      <p>Sorry, this screen hit an unexpected error. Your other games are unaffected.</p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button variant="primary" onClick={reset}>
          Try again
        </Button>
        <Button asChild variant="secondary">
          <Link href="/">Home</Link>
        </Button>
      </div>
    </main>
  )
}
