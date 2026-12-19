import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const portalRoot = fileURLToPath(new URL('.', import.meta.url));
const repositoryRoot = fileURLToPath(new URL('..', import.meta.url));

export default defineConfig({
  root: portalRoot,
  envDir: repositoryRoot,
  server: {
    host: '0.0.0.0',
    allowedHosts: true,
    fs: { allow: [repositoryRoot] }
  },
  preview: {
    host: '0.0.0.0',
    allowedHosts: true
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false
  }
});
