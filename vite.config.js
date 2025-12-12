import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  publicDir: 'public',
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    // 确保 data 目录被复制
    rollupOptions: {
      output: {
        manualChunks: undefined
      }
    }
  }
})