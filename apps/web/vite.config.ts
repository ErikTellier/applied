// Vite for the front: React, the @/ alias of src/, the environment of the root .env (its VITE_*
// variables exposed to the front), and in development the API behind the same origin (every
// path under /v1 is proxied to it).
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defaultClientConditions, defineConfig, loadEnv, type Plugin } from 'vite';

// The root of the repository, where .env lives
const ROOT = fileURLToPath(new URL('../..', import.meta.url));

// The commit built, which a session's recording names (src/session/recorder.ts); '' without git
function commit(): string {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

// The Session window's page at its address, in development, as the server gives it once built
// (docs/specs/session-recorder.md; vite.session.config.ts builds it)
const sessionPage = (): Plugin => ({
  name: 'applied-session-page',
  configureServer(server) {
    server.middlewares.use((request, _response, next) => {
      request.url = request.url?.replace(/^\/session(?=\?|$)/u, '/session.html');
      next();
    });
  },
});

export default defineConfig(({ mode }) => {
  // Every variable, not only VITE_*: the ports are read here, never sent to the front
  const env = loadEnv(mode, ROOT, '');
  const webPort = Number(env['WEB_PORT'] ?? 4311);
  const api = `http://localhost:${env['API_PORT'] ?? '4310'}`;

  return {
    envDir: ROOT,
    plugins: [react(), sessionPage()],
    define: { __COMMIT__: JSON.stringify(commit()) },
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
      // @applied/contracts read from its sources: no build of it first, a change seen at once
      conditions: ['@applied/source', ...defaultClientConditions],
    },
    server: {
      port: webPort,
      strictPort: true,
      proxy: { '/v1': { target: api, changeOrigin: true } },
    },
    preview: { port: webPort, strictPort: true },
  };
});
