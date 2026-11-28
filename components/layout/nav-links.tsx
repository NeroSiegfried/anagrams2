'use client'

import * as React from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import styles from './app-shell.module.css'

export interface NavItem {
  href: string
  label: string
  /** Optional data-testid for the link. */
  testId?: string
}

function matches(pathname: string, href: string) {
  if (href === '/') return pathname === '/'
  return pathname === href || pathname.startsWith(`${href}/`)
}

/**
 * Primary navigation; the longest matching href gets aria-current="page" (so /play/multiplayer/K7QMX marks
 * "Multiplayer", not "Solo" at /play). Tiny client island.
 */
export function NavLinks({ items }: { items: readonly NavItem[] }) {
  const pathname = usePathname() ?? '/'
  let current: string | null = null
  for (const item of items) {
    if (matches(pathname, item.href) && (current === null || item.href.length > current.length)) current = item.href
  }
  return (
    <ul className={styles.navList}>
      {items.map((item) => (
        <li key={item.href}>
          <Link
            href={item.href}
            className={styles.navLink}
            aria-current={item.href === current ? 'page' : undefined}
            data-testid={item.testId}
          >
            {item.label}
          </Link>
        </li>
      ))}
    </ul>
  )
}
