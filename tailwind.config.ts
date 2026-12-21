import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        marinho: { DEFAULT: '#20364B', 600: '#334E68', 50: '#E8EDF2' },
        verde: { DEFAULT: '#16A34A', 50: '#E8F6EE' },
        fundo: '#F1F5F9',
      },
      fontFamily: { sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'] },
    },
  },
  plugins: [],
} satisfies Config;
