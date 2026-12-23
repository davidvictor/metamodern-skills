import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'

// The picks server serves the build at /picks/_app/. For development, start a project's server and
// point PICKS_SERVER at it: PICKS_SERVER=http://localhost:5600 npm run dev
export default defineConfig({
  base: '/picks/_app/',
  plugins: [react()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  build: { outDir: '../page', emptyOutDir: true },
  server: {
    fs: { allow: ['../..'] },
    proxy: { '^/picks/(?!_app)': { target: process.env.PICKS_SERVER ?? 'http://localhost:5600', changeOrigin: true } },
  },
})
