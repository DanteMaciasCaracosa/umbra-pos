import type { Config } from 'tailwindcss'

export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        'umbra-black': '#000000',
        'umbra-ink': '#111111',
        'umbra-paper': '#F4F5F2',
        'umbra-steel': '#D7DBD7',
        'umbra-graphite': '#526067',
        'umbra-wine': '#8F2635',
        'umbra-bottle': '#31574B',
        'umbra-gray': {
          '50': '#f9f9f9',
          '100': '#f3f3f3',
          '200': '#e8e8e8',
          '300': '#d8d8d8',
          '400': '#a8a8a8',
          '500': '#787878',
          '600': '#545454',
          '700': '#303030',
          '800': '#1a1a1a',
          '900': '#0f0f0f',
        }
      },
      fontFamily: {
        sans: ['Plus Jakarta Sans', 'Poppins', 'Inter', 'system-ui', '-apple-system', 'sans-serif'],
        display: ['inherit'],
      },
      borderRadius: {
        'lg': '12px',
        'xl': '16px',
        '2xl': '20px',
      }
    },
  },
  plugins: [],
} satisfies Config
