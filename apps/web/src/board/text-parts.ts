// What a press does on the parts of a text that are not only read (docs/specs/one-simple-app.md, items 23 to 25), its
// text not being written: a checkbox is ticked, or no more, in one step of the history; a link to a page, an object or
// a value goes there; a web address opens in the browser with Ctrl. The board's own controls hear the same press, so
// that it still chooses the object; only a double click is kept from them, two quick ticks being no wish to write.
// A part is found from the text laid out as it is drawn, kept for the text pointed at alone: nothing runs at a frame,
// and a move of the pointer looks at a text only when it has such parts.
import { SHAPE_CARD, SHAPE_FRAME, textSizeCode } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { RUN_MARK, splitRuns, type TextRun, webAddress } from '@applied/contracts/rich-text';
import { parseStyle } from '@applied/contracts/style-more';
import { type LinkedKind, type LinkPlace, readTarget } from '../api/links.js';
import { type Point, screenToBoard, type View, type Viewport } from './camera.js';
import { brickAt, type HitSource } from './hit-test.js';
import { tickedLine } from './rich-edits.js';
import { unturned } from './rotation.js';
import { DRAG_THRESHOLD_PX } from './selection.js';
import {
  blockHeightOf,
  CHECK_SIDE,
  layoutText,
  type Measure,
  rowStart,
  textSizeOf,
  type TextLayout,
} from './text-layout.js';

/** A part of a text one may press: which of its checkboxes, from 0, or one of its links. */
export type TextPart = { check: number } | { link: TextRun };

// Under this height of its letters on the screen, in pixels, a text's parts are too small to be aimed at
const LEAST_PX = 6;

/**
 * partAt
 *
 * Args:    text: a rich text; layout: it laid out; at: a point, from the centre of its box
 * Returns: the checkbox or the link there, undefined for none
 */
export function partAt(text: string, layout: TextLayout, at: Point): TextPart | undefined {
  const top = layout.offsetY - blockHeightOf(layout) / 2;
  let checks = -1;
  let links = -1;

  for (const row of layout.rows ?? []) {
    const within = at.y >= top + row.top && at.y < top + row.top + row.height;
    const x = at.x - rowStart(row, 0, layout);

    if (row.check !== undefined) {
      checks += 1;

      // The room before its words, a little wider than the square
      if (within && x >= -0.2 * row.fontSize && x < (CHECK_SIDE + 0.3) * row.fontSize) {
        return { check: checks };
      }
    }

    for (const part of row.parts ?? []) {
      if (part.link) {
        links += 1;

        if (within && x >= row.indent + part.x && x < row.indent + part.x + part.width) {
          const runs = splitRuns(text).filter((one) => typeof one !== 'string' && one.link);
          const link = runs[links];
          return typeof link === 'object' ? { link } : undefined;
        }
      }
    }
  }

  return undefined;
}

/**
 * TextPartsHost
 *
 * Usage:  what the presses need of the board: its canvas and view, the bricks to hit, whether a press chooses, the
 * object under the pointer, an object's fields and whether it is locked, the font's widths, a text written in one step,
 * the way to where a link leads, a word said.
 */
export interface TextPartsHost {
  canvas: HTMLCanvasElement;
  view: () => View;
  viewport: () => Viewport;
  hitSource: HitSource;
  chooses: () => boolean;
  hovered: () => string | undefined;
  fieldsOf: (key: string) => BrickFields | undefined;
  isLocked: (key: string) => boolean;
  measure: () => Measure | undefined;
  write: (key: string, text: string) => void;
  go: (target: LinkPlace) => void;
  notice: (text: string) => void;
}

/**
 * TextParts
 *
 * Usage:  `new TextParts(host)`; listen() once the board's controls do; cursor() as the pointer moves; destroy() when the board goes.
 */
export class TextParts {
  private pressed: { x: number; y: number; id: number } | undefined;
  // The pointer's last place, for the cursor
  private over: Point | undefined;
  private laid: { of: string; layout: TextLayout } | undefined;

  constructor(private readonly host: TextPartsHost) {}

  /** The canvas listened to. */
  listen(): void {
    const { canvas } = this.host;
    canvas.addEventListener('pointerdown', this.onDown, { capture: true });
    canvas.addEventListener('pointermove', this.onMove, { capture: true });
    canvas.addEventListener('pointerup', this.onUp);
    canvas.addEventListener('dblclick', this.onDoubleClick, { capture: true });
  }

  /** The canvas listened to no more. */
  destroy(): void {
    const { canvas } = this.host;
    canvas.removeEventListener('pointerdown', this.onDown, { capture: true });
    canvas.removeEventListener('pointermove', this.onMove, { capture: true });
    canvas.removeEventListener('pointerup', this.onUp);
    canvas.removeEventListener('dblclick', this.onDoubleClick, { capture: true });
  }

  /**
   * cursor
   *
   * Returns: the hand when the pointer is on a part to press, undefined elsewhere
   */
  cursor(): string | undefined {
    const key = this.host.hovered();
    return key !== undefined && this.over && this.host.chooses() && this.partOf(key, this.over)
      ? 'pointer'
      : undefined;
  }

  // The part of an object's text at a point of the canvas
  private partOf(key: string, point: Point): TextPart | undefined {
    const { host } = this;
    const fields = host.fieldsOf(key);
    const measure = host.measure();

    if (
      !fields?.rich ||
      !measure ||
      fields.shape === SHAPE_FRAME ||
      fields.shape === SHAPE_CARD ||
      !(fields.text.includes(RUN_MARK) || fields.text.includes('- ['))
    ) {
      return undefined;
    }

    const view = host.view();
    const size = textSizeCode(fields.textSize, fields.textPx);

    if (textSizeOf(size) * view.scale < LEAST_PX) {
      return undefined;
    }

    const { text, width, height, shape, align, look = 0, font = 0, lineHeight = 0 } = fields;
    const { styleMore = '' } = fields;
    const of = [size, width, height, shape, align, look, font, lineHeight, styleMore, text].join(
      ' ',
    );

    if (this.laid?.of !== of) {
      const style = parseStyle(styleMore);
      this.laid = {
        of,
        layout: layoutText(
          text,
          size,
          width,
          height,
          measure,
          shape,
          align,
          true,
          look,
          font,
          lineHeight,
          style,
        ),
      };
    }

    const on = screenToBoard(view, host.viewport(), point);
    const at = unturned(on.x, on.y, fields);
    return partAt(text, this.laid.layout, {
      x: at.x - fields.x - fields.width / 2,
      y: at.y - fields.y - fields.height / 2,
    });
  }

  // The object seen on top at a point, and the part of its text there
  private found(point: Point): { key: string; part: TextPart } | undefined {
    if (!this.host.chooses()) {
      return undefined;
    }

    const on = screenToBoard(this.host.view(), this.host.viewport(), point);
    const key = brickAt(this.host.hitSource, on.x, on.y)?.key;
    const part = key === undefined ? undefined : this.partOf(key, point);
    return key !== undefined && part ? { key, part } : undefined;
  }

  private readonly onDown = (event: PointerEvent): void => {
    this.pressed =
      event.button === 0 && !event.shiftKey && !event.altKey
        ? { x: event.offsetX, y: event.offsetY, id: event.pointerId }
        : undefined;
  };

  private readonly onMove = (event: PointerEvent): void => {
    this.over = { x: event.offsetX, y: event.offsetY };
  };

  // After the board's own release, so that the object is chosen first
  private readonly onUp = (event: PointerEvent): void => {
    const from = this.pressed;
    this.pressed = undefined;

    if (
      from?.id !== event.pointerId ||
      Math.hypot(event.offsetX - from.x, event.offsetY - from.y) > DRAG_THRESHOLD_PX
    ) {
      return;
    }

    const found = this.found(from);

    if (found) {
      this.act(found.key, found.part, event.ctrlKey || event.metaKey);
    }
  };

  private readonly onDoubleClick = (event: MouseEvent): void => {
    if (this.found({ x: event.offsetX, y: event.offsetY })) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  };

  private act(key: string, part: TextPart, ctrl: boolean): void {
    const { host } = this;

    if ('check' in part) {
      const fields = host.fieldsOf(key);

      if (fields && !host.isLocked(key)) {
        host.write(key, tickedLine(fields.text, part.check));
      }

      return;
    }

    const { id, link } = part.link;

    if (link?.kind === 'web') {
      const url = webAddress(link.url ?? '');

      if (ctrl && url !== undefined) {
        window.open(url, '_blank', 'noopener,noreferrer');
      }

      return;
    }

    if (link && !ctrl) {
      void this.follow(link.kind, id);
    }
  }

  private async follow(kind: LinkedKind, id: number): Promise<void> {
    const target = await readTarget(kind, id).catch(() => undefined);

    if (!target) {
      this.host.notice('What this leads to was deleted.');
    } else if (target.page === undefined) {
      this.host.notice('This value is on no page.');
    } else {
      this.host.go({ ...target, page: target.page });
    }
  }
}
