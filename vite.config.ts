import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' permite desplegar en GitHub Pages o en cualquier subruta sin cambios.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { sourcemap: true },
});
