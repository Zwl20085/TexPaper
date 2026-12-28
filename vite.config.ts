import { defineConfig } from 'vite';
// Relative paths, so the build works on GitHub Pages and from any folder on a server.
export default defineConfig({ base: './', build: { target: 'es2023', chunkSizeWarningLimit: 2000 }, test: { environment: 'jsdom', include: ['tests/*.test.ts'] } } as never);
