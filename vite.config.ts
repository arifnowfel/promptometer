import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  build: { chunkSizeWarningLimit: 1500 },
  test: { include: ['core/**/*.test.ts', 'server/**/*.test.ts', 'src/**/*.test.{ts,tsx}'] },
})
