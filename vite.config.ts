import { defineConfig } from 'vite'
import { viteStaticCopy } from 'vite-plugin-static-copy'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [tailwindcss(), viteStaticCopy({
    targets: ['cmaps', 'standard_fonts'].map(name => ({
      src: 'node_modules/pdfjs-dist/' + name + '/*',
      dest: 'pdf-assets/' + name,
      rename: { stripBase: true },
    })),
  })],
  build: { target: 'safari16.4', cssTarget: 'safari16.4' },
})
