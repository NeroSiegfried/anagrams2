import type { Config } from 'tailwindcss'

/** rgb(var(--token) / <alpha-value>) so opacity modifiers (bg-felt-900/60) work with the CSS-variable tokens. */
const token = (name: string) => `rgb(var(--${name}) / <alpha-value>)`
const scale = (name: string, steps: number[]) =>
  Object.fromEntries(steps.map((step) => [step, token(`${name}-${step}`)])) as Record<number, string>

/**
 * Tailwind theme mapped onto the design tokens in app/globals.css (AD-11). One theme (the felt table): no dark mode.
 * The default palette is still available during the v1 → v2 migration; new code should only use the token colours.
 */
const config = {
  // Route handlers (app/api) never contain class names; excluding them also keeps the scanner away from files
  // other workstreams add/remove there.
  content: ['./app/**/*.{ts,tsx,mdx}', '!./app/api/**', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        felt: scale('felt', [300, 400, 500, 600, 700, 800, 900, 950]),
        cream: scale('cream', [50, 100, 200, 300, 400]),
        wood: scale('wood', [50, 100, 200, 300, 400, 500, 600, 700, 800]),
        ink: scale('ink', [500, 700, 900]),
        brass: scale('brass', [200, 300, 400, 500, 600, 700]),
        success: { DEFAULT: token('success'), surface: token('success-surface'), ink: token('success-ink') },
        danger: {
          DEFAULT: token('danger'),
          strong: token('danger-strong'),
          surface: token('danger-surface'),
          ink: token('danger-ink'),
        },
        warning: { DEFAULT: token('warning'), surface: token('warning-surface'), ink: token('warning-ink') },
        info: { surface: token('info-surface'), ink: token('info-ink') },
        bonus: { DEFAULT: token('bonus'), surface: token('bonus-surface'), ink: token('bonus-ink') },
        focus: token('focus'),
        // Semantic aliases: surfaces, foreground, hairlines.
        surface: {
          page: token('surface-page'),
          panel: token('surface-panel'),
          raised: token('surface-raised'),
          sunken: token('surface-sunken'),
        },
        fg: {
          DEFAULT: token('fg'),
          strong: token('fg-strong'),
          muted: token('fg-muted'),
          subtle: token('fg-subtle'),
          accent: token('fg-accent'),
        },
        line: token('line'),
      },
      fontFamily: {
        sans: ['var(--font-ui)'],
        display: ['var(--font-serif)'],
      },
      fontSize: {
        '2xs': ['var(--text-2xs)', { lineHeight: '1rem' }],
        'display-sm': ['var(--text-2xl)', { lineHeight: 'var(--leading-snug)' }],
        'display-md': ['var(--text-3xl)', { lineHeight: 'var(--leading-tight)' }],
        'display-lg': ['var(--text-4xl)', { lineHeight: 'var(--leading-tight)' }],
        'display-xl': ['var(--text-5xl)', { lineHeight: '1.02' }],
      },
      letterSpacing: {
        caps: 'var(--tracking-caps)',
      },
      spacing: {
        gutter: 'var(--gutter)',
        touch: 'var(--touch)',
        header: 'var(--header-h)',
      },
      maxWidth: {
        content: 'var(--content-max)',
      },
      borderRadius: {
        xs: 'var(--radius-xs)',
        sm: 'var(--radius-sm)',
        md: 'var(--radius-md)',
        lg: 'var(--radius-lg)',
        xl: 'var(--radius-xl)',
        pill: 'var(--radius-pill)',
      },
      boxShadow: {
        wood: 'var(--shadow-wood)',
        'wood-pressed': 'var(--shadow-wood-pressed)',
        brass: 'var(--shadow-brass)',
        'felt-raised': 'var(--shadow-felt-raised)',
        'felt-inset': 'var(--shadow-felt-inset)',
        panel: 'var(--shadow-panel)',
        overlay: 'var(--shadow-overlay)',
      },
      backgroundImage: {
        'wood-face': 'var(--wood-face)',
        'brass-face': 'var(--brass-face)',
      },
      transitionDuration: {
        instant: 'var(--dur-instant)',
        fast: 'var(--dur-fast)',
        base: 'var(--dur-base)',
        slow: 'var(--dur-slow)',
      },
      transitionTimingFunction: {
        out: 'var(--ease-out)',
        'in-out': 'var(--ease-in-out)',
        spring: 'var(--ease-spring)',
      },
      zIndex: {
        header: 'var(--z-header)',
        overlay: 'var(--z-overlay)',
        dialog: 'var(--z-dialog)',
      },
      keyframes: {
        // Entrance helpers for page composition. Movement scales with --motion (0 under reduced motion).
        'rise-in': {
          from: { opacity: '0', transform: 'translateY(calc(12px * var(--motion)))' },
          to: { opacity: '1', transform: 'none' },
        },
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
      },
      animation: {
        'rise-in': 'rise-in var(--dur-slow) var(--ease-out) both',
        'fade-in': 'fade-in var(--dur-base) var(--ease-out) both',
      },
    },
  },
  plugins: [],
} satisfies Config

export default config
