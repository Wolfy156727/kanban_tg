/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        'background': 'var(--background)',
        'panel': 'var(--panel)',
        'primary-brand': 'var(--primary)',
        'text-brand': 'var(--text)',
        'muted-brand': 'var(--muted)',
        
        // Telegram Fallbacks (Integrated with CSS Variables)
        'tg-bg': 'var(--tg-theme-bg-color, var(--background))',
        'tg-text': 'var(--tg-theme-text-color, var(--text))',
        'tg-hint': 'var(--tg-theme-hint-color, var(--muted))',
        'tg-link': 'var(--tg-theme-link-color, var(--primary))',
        'tg-button': 'var(--tg-theme-button-color, var(--primary))',
        'tg-button-text': 'var(--tg-theme-button-text-color, #ffffff)',
        'tg-secondary-bg': 'var(--tg-theme-secondary-bg-color, var(--background))',
      },
      fontFamily: {
        'sans': ['Inter', 'sans-serif'],
        'inter': ['Inter', 'sans-serif'],
      },
      fontSize: {
        'h1': ['48px', { lineHeight: '1.1', letterSpacing: '-0.02em', fontWeight: '500' }],
        'h2': ['32px', { lineHeight: '1.2', letterSpacing: '-0.02em', fontWeight: '500' }],
        'body-admin': ['17px', { lineHeight: '1.6', fontWeight: '400' }],
        'body-public': ['16px', { lineHeight: '1.6', fontWeight: '400' }],
        'label-brand': ['10px', { lineHeight: '1', letterSpacing: '0.2em', fontWeight: '500' }],
      },
      borderRadius: {
        'btn': '12px',
        'card': '32px',
        'layout': '40px',
      },
      boxShadow: {
        'brand-sm': '0 2px 4px rgba(0,0,0,0.05)',
        'brand-xl': '0 20px 40px rgba(0,0,0,0.1)',
      }
    },
  },
  plugins: [],
}
