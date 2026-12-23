// The Session window's build (docs/specs/session-recorder.md): session.html and its own scripts, written beside
// the board's in dist/. A build apart rather than a second page of the same one, which would share React in a third
// file: the board's first script is then to the byte what it is without this window.
import { fileURLToPath } from 'node:url';
import { defineConfig, mergeConfig } from 'vite';
import board from './vite.config.js';

export default defineConfig((env) => {
  return mergeConfig(board(env), {
    // The board's build copied them already
    publicDir: false,
    build: {
      emptyOutDir: false,
      rolldownOptions: {
        input: fileURLToPath(new URL('./session.html', import.meta.url)),
      },
    },
  });
});
