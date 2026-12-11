import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const appHost = process.env.APP_HOST || '127.0.0.1';
const extraAllowedHosts = (process.env.__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS ?? '')
  .split(',')
  .map((host) => host.trim())
  .filter(Boolean);

export default defineConfig({
  plugins: [react()],
  server: {
    host: appHost,
    port: 3000,
    strictPort: true,
    allowedHosts: ['localhost', '127.0.0.1', ...extraAllowedHosts],
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3001',
      },
    },
  },
});
