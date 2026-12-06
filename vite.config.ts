import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [tailwindcss()],
  build: { target: 'safari16.4', cssTarget: 'safari16.4' },
})
