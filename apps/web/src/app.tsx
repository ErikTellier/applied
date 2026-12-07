// The app: the board's page, its stats overlay shown with `?stats` in the address.
import type { ReactElement } from 'react';
import { BoardPage } from './board/board-page.js';

export function App(): ReactElement {
  return <BoardPage showStats={new URLSearchParams(window.location.search).has('stats')} />;
}
