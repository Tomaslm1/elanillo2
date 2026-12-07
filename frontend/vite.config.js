import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// En desarrollo, /api se redirige al backend (puerto 3001). Así frontend y
// backend comparten origen y las cookies HttpOnly de sesión funcionan sin CORS.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: process.env.VITE_API_TARGET || 'http://localhost:3001', changeOrigin: false },
    },
  },
});
