/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './index.html',
    './src/**/*.{js,ts,jsx,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        navy: '#0F1A33',
        blue: '#2563EB',
        'blue-tint-light': '#EFF6FF',
        'blue-tint-mid': '#DBEAFE',
        surface: {
          base: '#FFFFFF',
          muted: '#F8FAFC',
          soft: '#F1F5F9',
        },
        text: {
          primary: '#0F1A33',
          secondary: '#475569',
          muted: '#94A3B8',
          inverse: '#FFFFFF',
        },
        border: {
          light: '#E2E8F0',
          medium: '#CBD5E1',
        },
      },
    },
  },
  plugins: [],
}
