// Mounts the app in #root.
import { StrictMode, type ComponentProps } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app.js';
// Inter, the bricks' font and the interface's, Latin characters: regular, medium, semibold
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
// The rich texts' faces (docs/specs/rich-text.md): Inter bold and italic, and JetBrains Mono
import '@fontsource/inter/latin-400-italic.css';
import '@fontsource/inter/latin-700.css';
import '@fontsource/inter/latin-700-italic.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import '@fontsource/jetbrains-mono/latin-400-italic.css';
import '@fontsource/jetbrains-mono/latin-700.css';
import '@fontsource/jetbrains-mono/latin-700-italic.css';
// The texts' other families and weights (docs/specs/typography.md): Source Serif 4, JetBrains Mono's
// 500 and 600, and Caveat, which has no italic; each font's licence, the OFL, is in
// public/licenses/, so it goes with the built front
import '@fontsource/jetbrains-mono/latin-500.css';
import '@fontsource/jetbrains-mono/latin-600.css';
import '@fontsource/source-serif-4/latin-400.css';
import '@fontsource/source-serif-4/latin-400-italic.css';
import '@fontsource/source-serif-4/latin-500.css';
import '@fontsource/source-serif-4/latin-600.css';
import '@fontsource/source-serif-4/latin-700.css';
import '@fontsource/source-serif-4/latin-700-italic.css';
import '@fontsource/caveat/latin-400.css';
import '@fontsource/caveat/latin-700.css';
import './styles.css';
import { readVersionOnly } from './api/versions.js';

// A version's page reads the version, read only (docs/specs/variables-and-prefabs.md, step 6)
readVersionOnly();

const root = document.getElementById('root');

if (!root) {
  throw new Error('#root is missing from index.html');
}

const app = createRoot(root);
const show = (Stats?: ComponentProps<typeof App>['Stats']): void => {
  app.render(
    <StrictMode>
      <App Stats={Stats} />
    </StrictMode>,
  );
};

// The stats overlay, with `?stats` alone: out of the first script, and there before the board is, as the tests and the
// bench reach the engine through it. Not awaited at the top level, which would cut the first script in pieces
const asked = new URLSearchParams(window.location.search);
const stats = asked.has('stats') && import('./board/stats-overlay.js');
// The session recorded from its opening, with `?record` alone (docs/specs/session-recorder.md): listening before
// the board is asked for; the board opens all the same when it cannot start
const recording =
  asked.has('record') &&
  import('./session/recorder.js').then((module) => module.startRecording()).catch(() => undefined);

if (stats || recording) {
  void Promise.all([stats, recording]).then(([overlay]) => {
    show(overlay ? overlay.StatsOverlay : undefined);
  });
} else {
  show();
}
