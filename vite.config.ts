import { execFileSync } from 'node:child_process';
import { defineConfig, type Plugin } from 'vite';

const git = (...a: string[]) => {
  try {
    return execFileSync('git', a, { encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
};
const build = process.env.BUILD_ID || git('rev-parse', '--short', 'HEAD') || 'local';
/** The page asks for this file now and then, to notice that a newer version is online. */
const version: Plugin = {
  name: 'version',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build }) });
  },
};
// Relative paths, so the build works on GitHub Pages and from any folder on a server.
export default defineConfig({
  base: './',
  define: { __BUILD__: JSON.stringify(build) },
  plugins: [version],
  worker: { format: 'es' },
  build: {
    target: 'es2023',
    rolldownOptions: { input: ['index.html', 'preview.html', 'job.html'] },
    chunkSizeWarningLimit: 2000,
  },
  test: { environment: 'jsdom', include: ['tests/*.test.ts'] },
} as never);
