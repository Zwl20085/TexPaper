import { execFileSync } from 'node:child_process';
import { builtinModules } from 'node:module';
import { defineConfig, type Plugin } from 'vite';

const git = () => {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
};
// Pictures are converted by the page of the app (src/agent/host.ts), so that code stays out.
const noPictures: Plugin = {
  name: 'no-pictures',
  enforce: 'pre',
  resolveId: (id) => (/(^|\/)pictures$/.test(id) ? '\0pictures' : null),
  load: (id) => (id === '\0pictures' ? 'export const convertPicture = () => { throw new Error("not here"); };' : null),
};
// The command for terminals and AI agents: one file for Node, which the installed app runs too.
export default defineConfig({
  plugins: [noPictures],
  define: { __BUILD__: JSON.stringify(process.env.BUILD_ID || git() || 'local') },
  publicDir: false,
  ssr: { noExternal: true, external: builtinModules },
  build: {
    ssr: 'src/agent/cli.ts',
    target: 'node22',
    outDir: 'dist-cli',
    emptyOutDir: true,
    rollupOptions: { output: { entryFileNames: 'texpaper.mjs', chunkFileNames: '[name]-[hash].mjs' } },
  },
} as never);
