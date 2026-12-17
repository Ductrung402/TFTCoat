import { resolve } from 'path';
import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const sharedAliases = {
  '@core': resolve(__dirname, 'src/core-domain'),
  '@shared': resolve(__dirname, 'src/shared'),
  '@bridge': resolve(__dirname, 'src/game-bridge'),
  '@strategy': resolve(__dirname, 'src/strategy-engine'),
  '@overlay-runtime': resolve(__dirname, 'src/overlay-runtime'),
  '@overlays': resolve(__dirname, 'src/overlays'),
  '@analytics': resolve(__dirname, 'src/match-analytics'),
  '@renderer': resolve(__dirname, 'src/renderer'),
};

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin({ exclude: ['zod'] })],
    resolve: { alias: sharedAliases },
    build: {
      rollupOptions: {
        external: ['electron', 'ws'],
        input: {
          index: resolve(__dirname, 'src/main/index.ts'),
        },
      },
    },
  },
  preload: {
    plugins: [externalizeDepsPlugin({ exclude: ['zod'] })],
    resolve: { alias: sharedAliases },
    build: {
      rollupOptions: {
        external: ['electron'],
        input: {
          index: resolve(__dirname, 'src/preload/index.ts'),
        },
      },
    },
  },
  renderer: {
    root: resolve(__dirname, 'src'),
    resolve: { alias: sharedAliases },
    plugins: [react(), tailwindcss()],
    build: {
      rollupOptions: {
        input: {
          main: resolve(__dirname, 'src/renderer/index.html'),
          overlays: resolve(__dirname, 'src/overlays/index.html'),
        },
      },
    },
  },
});
