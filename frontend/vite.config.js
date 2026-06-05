import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Build directly into Flask's static/dist/. The Flask shell template loads
// /static/dist/index-<hash>.js and reads the asset list from manifest.json.
export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    outDir: '../static/dist',
    emptyOutDir: true,
    manifest: true,
    rollupOptions: {
      input: 'src/main.jsx',
    },
  },
})
