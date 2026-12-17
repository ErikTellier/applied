// The app: the board's page, its stats overlay shown with `?stats` in the address; with
// `?version=<id>`, a version of the project, read only, under the bar that says so
// (docs/specs/variables-and-prefabs.md, step 6).
import type { ReactElement } from 'react';
import { viewedVersion } from './api/versions.js';
import { BoardPage } from './board/board-page.js';
import { VersionBar } from './ui/shell/versions.js';

export function App(): ReactElement {
  const version = viewedVersion();

  return (
    <>
      <BoardPage showStats={new URLSearchParams(window.location.search).has('stats')} />
      {version !== undefined && <VersionBar id={version} />}
    </>
  );
}
