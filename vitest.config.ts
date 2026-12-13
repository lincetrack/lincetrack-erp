import { defineConfig } from 'vitest/config'
import path from 'path'

// Testes só do núcleo puro (utils e módulo fiscal). Sem DOM.
export default defineConfig({
  resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
})
