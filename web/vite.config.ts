import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Local dev without SWA CLI: proxy API to the Functions host. Prefer `swa start` for auth emulation.
  server: { proxy: { '/api': 'http://localhost:7071' } },
  test: { environment: 'node' },
});
