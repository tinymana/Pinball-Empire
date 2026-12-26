import { defineConfig } from 'vite';

// The build goes to docs/ so GitHub Pages can serve it straight from the main branch.
export default defineConfig({
  base: './',
  build: {
    outDir: 'docs',
    emptyOutDir: true,
    target: 'es2022',
    chunkSizeWarningLimit: 900,
    rollupOptions: { input: { index: 'index.html', play: 'play.html' } },
  },
});
