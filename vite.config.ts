import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    // Rapier's compat build embeds its WASM (about 3.5 MB of base64) in the main chunk.
    chunkSizeWarningLimit: 5400,
  },
});
