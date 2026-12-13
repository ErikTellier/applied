// The pages a test made, emptied before they are deleted. Deleting a page over HTTP keeps its
// bricks (the page list's undo gives them back), and a brick in no page's region is counted with
// the first page's: board.spec.ts, on the same worker, would then see more than its squares.

import { INSIDE_PAD, INSIDE_SIDE, insideOrigin } from '@applied/contracts/brick';
import { E2E } from '../servers.js';
import { query } from './board-view.js';

/**
 * emptyRegions
 *
 * Args:    regions: pages' regions (never 0, the board itself)
 * Returns: once every brick in them is deleted, in one change of the board
 * Purpose: a spec's reset leaves the board as the next spec on its worker expects it
 */
export async function emptyRegions(regions: readonly number[]): Promise<void> {
  const ids: number[] = [];

  for (const region of regions.filter((one) => one !== 0)) {
    const origin = insideOrigin(region);
    const minX = origin.x - INSIDE_PAD;
    const minY = origin.y - INSIDE_PAD;
    const rows = await query<{ id: number }>(
      'SELECT id FROM brick WHERE x >= ?1 AND x < ?2 AND y >= ?3 AND y < ?4',
      [minX, minX + INSIDE_SIDE, minY, minY + INSIDE_SIDE],
    );
    ids.push(...rows.map((row) => row.id));
  }

  if (ids.length === 0) {
    return;
  }

  const board = (await (await fetch(`${E2E.apiUrl}/v1/board`)).json()) as { version: number };
  await fetch(`${E2E.apiUrl}/v1/board/${String(board.version)}/changes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ changes: ids.map((id) => ({ op: 'delete', id })) }),
  });
}
