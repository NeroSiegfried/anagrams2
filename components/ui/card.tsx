import * as React from 'react'
import clsx from 'clsx'
import styles from './card.module.css'

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  /** panel = felt panel (default), rail = felt framed by a wooden rail (hero / table), plain = no chrome. */
  variant?: 'panel' | 'rail' | 'plain'
  /** Inner padding preset. */
  padding?: 'none' | 'sm' | 'md' | 'lg'
}

/** Felt card. Server-safe. Sub-parts keep the familiar names (CardHeader, CardTitle, ...). */
export const Card = React.forwardRef<HTMLDivElement, CardProps>(function Card(
  { variant = 'panel', padding = 'none', className, ...rest },
  ref,
) {
  return <div ref={ref} className={clsx(styles.card, className)} data-variant={variant} data-padding={padding} {...rest} />
})

export const CardHeader = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(function CardHeader(
  { className, ...rest },
  ref,
) {
  return <div ref={ref} className={clsx(styles.header, className)} {...rest} />
})

export interface CardTitleProps extends React.HTMLAttributes<HTMLHeadingElement> {
  /** Heading level (default h2). */
  as?: 'h1' | 'h2' | 'h3' | 'h4' | 'div'
}

export const CardTitle = React.forwardRef<HTMLHeadingElement, CardTitleProps>(function CardTitle(
  { as: Tag = 'h2', className, ...rest },
  ref,
) {
  return <Tag ref={ref} className={clsx(styles.title, className)} {...rest} />
})

export const CardDescription = React.forwardRef<HTMLParagraphElement, React.HTMLAttributes<HTMLParagraphElement>>(
  function CardDescription({ className, ...rest }, ref) {
    return <p ref={ref} className={clsx(styles.description, className)} {...rest} />
  },
)

export const CardContent = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(function CardContent(
  { className, ...rest },
  ref,
) {
  return <div ref={ref} className={clsx(styles.content, className)} {...rest} />
})

export const CardFooter = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(function CardFooter(
  { className, ...rest },
  ref,
) {
  return <div ref={ref} className={clsx(styles.footer, className)} {...rest} />
})
