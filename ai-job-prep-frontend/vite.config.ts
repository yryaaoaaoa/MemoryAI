import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import path from 'path'

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:8080',
        changeOrigin: true,
        configure: (proxy) => {
          proxy.on('proxyReq', (proxyReq) => {
            proxyReq.setHeader('Connection', 'keep-alive')
          })
          proxy.on('proxyRes', (proxyRes, req) => {
            if (req.url?.includes('/api/agent/chat/stream')) {
              proxyRes.headers['Cache-Control'] = 'no-cache'
              proxyRes.headers['X-Accel-Buffering'] = 'no'
            }
          })
        },
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 500,
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (/\/node_modules\/(?:element-plus|@element-plus\/icons-vue)\//.test(id)) return 'element-plus'
          if (/\/node_modules\/(?:vue|@vue\/[^/]+|vue-router|pinia)\//.test(id)) return 'vendor'
          if (/\/node_modules\/katex\//.test(id)) return 'katex'
          if (/\/node_modules\/(?:marked|highlight\.js|dompurify)\//.test(id)) return 'markdown'
        },
      },
    },
  },
})
