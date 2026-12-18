/** @type {import('tailwindcss').Config} */
// Design system: cores semânticas ligadas a variáveis CSS (src/style.css),
// o que permite tema claro/escuro sem duplicar classes nos componentes.
const token = (name) => `rgb(var(--color-${name}) / <alpha-value>)`;

export default {
  content: ['./index.html', './src/**/*.{vue,js}'],
  theme: {
    extend: {
      colors: {
        app: token('app'),
        surface: {
          DEFAULT: token('surface'),
          2: token('surface-2'),
          3: token('surface-3')
        },
        ink: {
          DEFAULT: token('ink'),
          2: token('ink-2')
        },
        muted: token('muted'),
        faint: token('faint'),
        line: {
          DEFAULT: token('line'),
          strong: token('line-strong')
        },
        primary: {
          DEFAULT: token('primary'),
          hover: token('primary-hover'),
          ink: token('primary-ink'),
          soft: token('primary-soft'),
          line: token('primary-line'),
          bright: token('primary-bright')
        },
        positive: {
          DEFAULT: token('positive'),
          strong: token('positive-strong'),
          soft: token('positive-soft'),
          line: token('positive-line')
        },
        negative: {
          DEFAULT: token('negative'),
          solid: token('negative-solid'),
          soft: token('negative-soft'),
          line: token('negative-line')
        },
        warning: {
          DEFAULT: token('warning'),
          ink: token('warning-ink'),
          solid: token('warning-solid'),
          'solid-ink': token('warning-solid-ink'),
          soft: token('warning-soft'),
          line: token('warning-line')
        },
        info: {
          DEFAULT: token('info'),
          ink: token('info-ink'),
          'solid-ink': token('info-solid-ink'),
          soft: token('info-soft'),
          line: token('info-line')
        },
        accent: {
          DEFAULT: token('accent'),
          hover: token('accent-hover'),
          ink: token('accent-ink'),
          soft: token('accent-soft'),
          line: token('accent-line')
        },
        inkbtn: {
          DEFAULT: token('inkbtn'),
          hover: token('inkbtn-hover'),
          ink: token('inkbtn-ink')
        },
        sidebar: {
          DEFAULT: token('sidebar'),
          hover: token('sidebar-hover'),
          ink: token('sidebar-ink'),
          muted: token('sidebar-muted'),
          line: token('sidebar-line')
        },
        overlay: token('overlay'),
        focus: token('focus')
      },
      fontFamily: {
        // System stack: sem fontes externas (app local-only/privacidade).
        sans: [
          '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'Roboto',
          '"Helvetica Neue"', 'Arial', '"Noto Sans"', 'sans-serif'
        ]
      },
      fontSize: {
        // Escala legível: nada abaixo de 13px na UI.
        xs: ['0.8125rem', { lineHeight: '1.125rem' }],
        sm: ['0.875rem', { lineHeight: '1.25rem' }],
        base: ['1rem', { lineHeight: '1.5rem' }],
        lg: ['1.125rem', { lineHeight: '1.75rem' }],
        xl: ['1.25rem', { lineHeight: '1.75rem' }],
        '2xl': ['1.5rem', { lineHeight: '2rem', letterSpacing: '-0.01em' }],
        '3xl': ['1.875rem', { lineHeight: '2.25rem', letterSpacing: '-0.02em' }]
      },
      borderRadius: {
        lg: '0.625rem',
        xl: '0.875rem',
        '2xl': '1rem'
      },
      boxShadow: {
        sm: '0 1px 2px rgb(15 23 42 / 0.05)',
        DEFAULT: '0 1px 3px rgb(15 23 42 / 0.08), 0 1px 2px rgb(15 23 42 / 0.04)',
        md: '0 4px 12px rgb(15 23 42 / 0.08)',
        lg: '0 12px 32px rgb(15 23 42 / 0.12)',
        xl: '0 24px 48px rgb(15 23 42 / 0.16)'
      }
    }
  },
  plugins: []
};
