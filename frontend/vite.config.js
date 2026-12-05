import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// /api and /storage (stored models) go to the FastAPI backend; /models (built-in library) is served by Vite
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': 'http://localhost:8000',
      '/storage': 'http://localhost:8000',
    },
  },
})
