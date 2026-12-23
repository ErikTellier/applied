// Mounts the Session window in #root (session.html, at /session): a front of its own, that holds nothing of the board.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// Inter, the interface's font: regular, medium, semibold
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import './window.css';
import { SessionWindow } from './app.js';

const root = document.getElementById('root');

if (!root) {
  throw new Error('#root is missing from session.html');
}

createRoot(root).render(
  <StrictMode>
    <SessionWindow />
  </StrictMode>,
);
