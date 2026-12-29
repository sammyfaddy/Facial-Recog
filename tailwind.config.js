/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        slate: {
          900: '#0f172a',
          950: '#020617',
          800: '#1e293b',
          700: '#334155',
          600: '#475569',
          500: '#64748b',
          400: '#94a3b8',
        },
        emerald: {
          500: '#10b981',
          600: '#059669',
          900: '#064e3b',
        },
        red: {
          500: '#ef4444',
          600: '#dc2626',
          900: '#450a0a',
        },
        blue: {
          500: '#3b82f6',
          400: '#60a5fa',
        },
      },
      borderRadius: {
        '3xl': '1rem',
        'full': '9999px',
      },
    },
  },
  plugins: [],
}
