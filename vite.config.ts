import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { nodePolyfills } from 'vite-plugin-node-polyfills'
import path from 'path'

export default defineConfig({
  plugins: [
    react(),
    nodePolyfills(),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    allowedHosts: true,
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      // Forward all /api/* requests to the Express server
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
      // Same-origin RPC relay (mirrors the rewrites in vercel.json) so a
      // browser blocker that filters third-party RPC domains cannot break reads.
      '/rpc/testnet': {
        target: 'https://rpc.testnet.arc.io',
        changeOrigin: true,
        rewrite: () => '/',
      },
      '/rpc/mainnet': {
        target: 'https://rpc.mainnet.arc.io',
        changeOrigin: true,
        rewrite: () => '/',
      },
    },
  },
})
