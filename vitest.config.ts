import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { resolve } from 'path'

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    coverage: { reporter: ['text'] },
    // Tests always run against the testnet defaults, whatever .env says.
    env: {
      VITE_ARC_NETWORK: 'testnet',
      VITE_ARCPILOT_CONTRACT: '',
      VITE_TREASURY_ADAPTER: '',
    },
  },
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
    },
  },
})
