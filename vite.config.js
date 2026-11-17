import { resolve } from 'path';
import { defineConfig } from 'vite';

export default defineConfig({
  root: '.',
  publicDir: 'public',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        editor: resolve(__dirname, 'src/editor/index.html'),
        player: resolve(__dirname, 'src/player/index.html'),
        tracker: resolve(__dirname, 'src/tracker/index.html')
      }
    }
  },
  server: {
    port: 3000,
    open: '/src/editor/index.html'
  }
});
