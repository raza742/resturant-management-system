import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const appHost = process.env.APP_HOST || '0.0.0.0';

export default defineConfig({
  plugins: [react()],
  server: {
    host: appHost,
    port: 3000,
    strictPort: true,
    allowedHosts: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3001',
        xfwd: true,
      },
    },
  },
});
