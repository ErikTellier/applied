// The card a page dragged from the lists would make on the board, drawn under the pointer: apart from the
// page (board-page.tsx), whose first script does without it until something is dragged.
import type { ReactElement } from 'react';
import type { PageKind } from '../api/notebook.js';
import { PageIcon } from '../ui/page-icon.js';
import { CARD_SIZE } from './board-engine.js';
import { PAGE_TYPES, tileColours } from './card-tile.js';

// A page's card as it would land, in pixels of the board's area: its box, the zoom it is drawn
// at, and the page it shows (none for a drag that names no page: a box alone)
export interface CardDrop {
  left: number;
  top: number;
  width: number;
  height: number;
  scale: number;
  name: string | undefined;
  kind: PageKind;
  fill: number;
}

// A colour of the palette, 0xRRGGBB, as CSS
const css = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;

// The tile a page dropped on the board will make, drawn as the board draws a card (card-tile.ts),
// at the board's zoom
export function CardDropTile({ drop }: { drop: CardDrop }): ReactElement {
  const colours = tileColours(drop.fill);

  return (
    <div aria-hidden="true" className="card-drop" style={{ left: drop.left, top: drop.top }}>
      <div
        className="card-drop-tile"
        style={{
          width: CARD_SIZE.width,
          height: CARD_SIZE.height,
          transform: `scale(${String(drop.scale)})`,
          background: css(colours.fill),
          borderColor: css(colours.border),
        }}
      >
        <span className="card-drop-name">{drop.name ?? 'Drop: a card of the page here'}</span>
        <span className="card-drop-type" style={{ color: css(colours.word) }}>
          <span style={{ color: css(colours.icon) }}>
            <PageIcon size={18} kind={drop.kind} />
          </span>
          {PAGE_TYPES[drop.kind].word}
        </span>
      </div>
    </div>
  );
}
