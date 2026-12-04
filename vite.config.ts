import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

// Stamp the build date here so `npx vite build` (the documented deploy
// command) sets it too — only `npm run build` exported VITE_BUILD_DATE before,
// so a deployed status bar kept showing the last `npm run build` date.
const now = new Date()
const BUILD_DATE = [
  now.getFullYear(),
  String(now.getMonth() + 1).padStart(2, '0'),
  String(now.getDate()).padStart(2, '0'),
].join('')

export default defineConfig({
  base: './',
  plugins: [react()],
  define: {
    'import.meta.env.VITE_BUILD_DATE': JSON.stringify(BUILD_DATE),
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 3000,
    proxy: {
      // App default rpcPath is '../rpc', which resolves to '/rpc' in dev;
      // Transmission actually serves RPC at /transmission/rpc.
      '/rpc': {
        target: 'http://localhost:9091',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/rpc/, '/transmission/rpc'),
      },
    },
  },
  build: {
    outDir: 'dist',
    rollupOptions: {
      output: {
        manualChunks: {
          antd: ['antd', '@ant-design/icons'],
          'react-vendor': ['react', 'react-dom', 'react-router-dom'],
          query: ['@tanstack/react-query'],
        },
      },
    },
  },
})
