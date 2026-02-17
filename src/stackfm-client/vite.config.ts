import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const backendUrl = process.env.STACKFM_BACKEND_URL ?? 'http://localhost:5000';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: backendUrl,
        changeOrigin: true
      }
    }
  }
});
