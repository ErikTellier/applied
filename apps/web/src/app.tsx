// The app: the board's page, its stats overlay shown with `?stats` in the address; with
// `?version=<id>`, a version of the project, read only, under the bar that says so
// (docs/specs/variables-and-prefabs.md, step 6).
import { lazy, Suspense, type ComponentProps, type ReactElement } from 'react';
import { viewedVersion } from './api/versions.js';
import { BoardPage } from './board/board-page.js';

// Seen only where a version is: left out of the first script
const VersionBar = lazy(() =>
  import('./ui/shell/versions.js').then((module) => ({ default: module.VersionBar })),
);

// Stats: the stats overlay, with `?stats` alone (main.tsx)
export function App({ Stats }: Pick<ComponentProps<typeof BoardPage>, 'Stats'>): ReactElement {
  const version = viewedVersion();

  return (
    <>
      <BoardPage Stats={Stats} />
      {version !== undefined && (
        <Suspense fallback={null}>
          <VersionBar id={version} />
        </Suspense>
      )}
    </>
  );
}
