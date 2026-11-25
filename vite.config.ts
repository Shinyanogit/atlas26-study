import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Two builds of the same application, as on the study server: the Study at the site root, and the model viewer under
// /viewer/. The viewer build does not carry the Study content a second time.
const viewer = process.env.ATLAS26_BUILD === 'viewer'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  ...(viewer ? { base: '/viewer/', publicDir: false as const, build: { outDir: 'dist/viewer', emptyOutDir: true } } : {}),
})
