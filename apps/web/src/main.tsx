// Mounts the app in #root.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app.js';
// Inter, the bricks' font, Latin characters
import '@fontsource/inter/latin-400.css';
import './styles.css';

const root = document.getElementById('root');

if (!root) {
  throw new Error('#root is missing from index.html');
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
