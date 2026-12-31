import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development the API runs on the Analytics app. Override with EXPLORER_API.
const api = process.env.EXPLORER_API ?? 'http://127.0.0.1:15004';

export default defineConfig({
  plugins: [react()],
  // The production build is served by Mockaco.Analytics at /explorer/.
  base: '/explorer/',
  build: {
    outDir: '../Mockaco.Analytics/wwwroot/explorer',
    emptyOutDir: true,
    chunkSizeWarningLimit: 900,
    license: { fileName: 'licenses.txt' },
  },
  server: { port: 5173, proxy: { '/api': api } },
});
