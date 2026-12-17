import { resolve } from 'path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@core': resolve(__dirname, 'src/core-domain'),
      '@shared': resolve(__dirname, 'src/shared'),
      '@bridge': resolve(__dirname, 'src/game-bridge'),
      '@strategy': resolve(__dirname, 'src/strategy-engine'),
      '@overlay-runtime': resolve(__dirname, 'src/overlay-runtime'),
      '@overlays': resolve(__dirname, 'src/overlays'),
      '@analytics': resolve(__dirname, 'src/match-analytics'),
      '@renderer': resolve(__dirname, 'src/renderer'),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
