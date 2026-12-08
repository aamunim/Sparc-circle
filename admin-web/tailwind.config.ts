import type { Config } from 'tailwindcss';

const token = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

const config: Config = {
  darkMode: 'class',
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', '"Noto Sans Bengali"', 'system-ui', '-apple-system', 'sans-serif'],
        bengali: ['"Noto Sans Bengali"', 'Inter', 'system-ui', 'sans-serif'],
        reader: ['"Noto Serif Bengali"', '"Noto Sans Bengali"', 'Georgia', 'serif'],
      },
      colors: {
        // v5.0 semantic tokens (light/dark aware — see globals.css)
        paper: token('paper'),
        surface: token('surface'),
        'surface-2': token('surface-2'),
        ink: token('ink'),
        muted: token('muted'),
        line: token('line'),
        brand: {
          DEFAULT: token('brand'),
          strong: token('brand-strong'),
          soft: token('brand-soft'),
          on: token('on-brand'),
        },
        gold: {
          DEFAULT: token('gold'),
          soft: token('gold-soft'),
        },
        danger: token('danger'),
        // legacy palette (kept for older screens)
        sparc: {
          emerald: '#047857',
          emeraldLight: '#ECFDF5',
          indigo: '#3730A3',
          indigoLight: '#EEF2FF',
          slateInk: '#0F172A',
          paper: '#F8FAFC',
        },
      },
      borderRadius: {
        card: '20px',
      },
      boxShadow: {
        card: '0 1px 2px rgba(15,23,42,0.04), 0 2px 8px rgba(15,23,42,0.04)',
      },
    },
  },
  plugins: [],
};

export default config;
