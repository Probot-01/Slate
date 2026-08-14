import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@slate/shared': path.resolve(__dirname, '../../packages/shared/src')
    }
  },
  server: {
    proxy: {
      // Forward any /request* call to the Fastify backend on :3000
      '/request': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      }
    }
  }
})
