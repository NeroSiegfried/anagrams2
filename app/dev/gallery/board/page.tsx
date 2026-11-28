import type * as React from 'react'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Volume2 } from 'lucide-react'
import { AppShell } from '@/components/layout'
import { Button } from '@/components/ui/button'
import { BoardDemo } from './board-demo'

export const metadata: Metadata = {
  title: 'Board demo',
  robots: { index: false, follow: false },
}

type Search = Record<string, string | string[] | undefined>
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)

/**
 * Dev-only full-viewport board for visual QA:
 * /dev/gallery/board?len=5..10&mode=solo|multi&overlay=countdown|paused&urgent=1&typed=3&found=8
 */
export default function BoardDemoPage({ searchParams }: { searchParams: Search }) {
  if (process.env.NODE_ENV === 'production') notFound()
  const len = Math.min(10, Math.max(5, Number(one(searchParams.len)) || 7))
  const mode = one(searchParams.mode) === 'multi' ? 'multi' : 'solo'
  const overlayParam = one(searchParams.overlay)
  const overlay = overlayParam === 'countdown' || overlayParam === 'paused' ? overlayParam : 'none'
  const demo = (
    <BoardDemo
      key={`${len}-${mode}-${overlay}`}
      len={len}
      mode={mode}
      overlay={overlay}
      urgent={one(searchParams.urgent) === '1'}
      typed={Number(one(searchParams.typed)) || 0}
      prefound={Number(one(searchParams.found)) || 0}
    />
  )
  // embed=1: no page chrome (used by the gallery's iframes).
  if (one(searchParams.embed) === '1') {
    return <div style={{ '--header-h-game': '0px' } as React.CSSProperties}>{demo}</div>
  }
  return (
    <AppShell
      variant="game"
      nav={[
        { href: '/play', label: 'Solo' },
        { href: '/play/multiplayer', label: 'Multiplayer' },
      ]}
      actions={
        <Button variant="ghost" size="icon-sm" aria-label="Sound on">
          <Volume2 aria-hidden="true" />
        </Button>
      }
    >
      <h1 className="sr-only">Board demo, {len} letters</h1>
      {demo}
    </AppShell>
  )
}
