import * as React from 'react'
import Link from 'next/link'
import clsx from 'clsx'
import { NavLinks, type NavItem } from './nav-links'
import styles from './app-shell.module.css'

export type { NavItem }

export interface AppShellProps {
  children: React.ReactNode
  /** Primary links (e.g. Solo, Multiplayer). The current one is marked automatically. */
  nav?: readonly NavItem[]
  /** Right-hand slot: sound toggle, guest name, ... */
  actions?: React.ReactNode
  /**
   * default = full header (56px).
   * game = compact 48px header for in-round screens: brand mark only on phones, nav hidden below 960px,
   * so the board gets the space. Pair with <BoardLayout/>, which fills the rest of the viewport.
   */
  variant?: 'default' | 'game'
  /** Brand link label (default "Anagrams"). */
  brand?: string
  /** Skip link label (default "Skip to content"). */
  skipLabel?: string
  /** Accessible name of the nav landmark (default "Main"). */
  navLabel?: string
  className?: string
}

/**
 * Page chrome: skip link → sticky <header> (brand, nav, actions) → <main id="main">. The page supplies the <h1>.
 * Server Component; only the nav links are a client island (aria-current).
 */
export function AppShell({
  children,
  nav,
  actions,
  variant = 'default',
  brand = 'Anagrams',
  skipLabel = 'Skip to content',
  navLabel = 'Main',
  className,
}: AppShellProps) {
  return (
    <div className={clsx(styles.shell, className)} data-variant={variant} data-has-nav={nav && nav.length > 0 ? 'true' : undefined}>
      <a className={styles.skip} href="#main">
        {skipLabel}
      </a>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <Link href="/" className={styles.brand} aria-label={`${brand}, home`}>
            <span className={styles.brandTile} aria-hidden="true">
              A
            </span>
            <span className={styles.brandName}>{brand}</span>
          </Link>
          {nav && nav.length > 0 ? (
            <nav className={styles.nav} aria-label={navLabel}>
              <NavLinks items={nav} />
            </nav>
          ) : null}
          {actions ? <div className={styles.actions}>{actions}</div> : null}
        </div>
      </header>
      <main id="main" className={styles.main} tabIndex={-1}>
        {children}
      </main>
    </div>
  )
}
