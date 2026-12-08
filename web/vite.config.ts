import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  // Relative asset URLs, so the built console runs from any path a local server puts it under.
  base: './',
  // The bundle carries React and other packages' code; their licenses require their notices with it.
  build: { license: { fileName: 'THIRD-PARTY-LICENSES.md' } },
  plugins: [react()],
})
