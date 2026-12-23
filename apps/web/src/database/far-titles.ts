// The names of the groups seen from very far (docs/specs/database-diagram.md, step DB6): the board leaves out
// a text of its smallest size under a quarter of its true scale, and there the group's name is what one looks
// for. Drawn here at a steady size over its frame, cut at its width as the board cuts a title, down to where a
// frame is a few pixels wide. All of them are written once on one picture, sent again only when a name, a
// colour or the screen's density changes: a zoom moves them and shows more or less of each, and sends nothing.
import { FRAME_TITLE_GAP } from '@applied/contracts/brick';
import { textWidth } from '@applied/contracts/database-layout';
import { CanvasSource, Container, Rectangle, Sprite, Texture } from 'pixi.js';
import { boardPaints, TEXT_ROW } from '../board/palette-glsl.js';
import { readable, TITLE_MIN_PX } from '../board/text-layout.js';
import type { DatabaseModel, GroupBlock } from './model.js';

// The least width a frame has on the screen for its name to be worth reading, in CSS pixels
const LEAST_WIDTH = 34;
// The picture's width, a name's line in it and where its letters stand on that line, in CSS pixels
const WIDE = 512;
const LINE = 16;
const BASE = 12;

interface Shown {
  sprite: Sprite;
  // The name's own width, and the room it is cut to
  width: number;
  room: number;
}

/** Usage: `layer` over the blocks'; draw() at each frame, destroy() at the end. */
export class FarTitles {
  readonly layer = new Container();
  private readonly shown = new Map<string, Shown>();
  private source: CanvasSource | undefined;
  // What the picture was written from
  private groups: DatabaseModel['groups'] | undefined;
  private written = '';

  /**
   * draw
   *
   * Args:    model: the page's; origin: the layer's corner on the board; scale: the view's; ratio: the
   *          device's pixels a CSS pixel; hidden: whether something is being dragged
   */
  draw(
    { groups }: DatabaseModel,
    origin: { x: number; y: number },
    scale: number,
    ratio: number,
    hidden: boolean,
  ): void {
    this.layer.visible = !hidden && groups.size > 0 && !readable(0, scale);

    if (!this.layer.visible) {
      return;
    }

    if (groups !== this.groups || this.source?.resolution !== ratio) {
      this.groups = groups;
      this.write(groups, ratio);
    }

    for (const [key, one] of this.shown) {
      const group = groups.get(key);
      const room = group ? Math.floor(group.width * scale) : 0;
      one.sprite.visible = room >= LEAST_WIDTH;

      if (!group || !one.sprite.visible) {
        continue;
      }

      if (one.room !== room) {
        one.room = room;
        const { texture } = one.sprite;
        const width = Math.min(one.width, room);

        if (texture.frame.width !== width) {
          texture.frame.width = width;
          texture.update();
        }
      }

      one.sprite.scale.set(1 / scale);
      // Its letters stand as far over the frame as the board's own title's, whose gap shrinks with the view
      one.sprite.position.set(
        group.x - origin.x,
        group.y - origin.y - FRAME_TITLE_GAP - BASE / scale,
      );
    }
  }

  destroy(): void {
    this.clear();
    this.layer.destroy({ children: true });
  }

  private clear(): void {
    for (const { sprite } of this.shown.values()) {
      sprite.destroy({ texture: true });
    }

    this.shown.clear();
    this.source?.destroy();
    this.source = undefined;
  }

  // The names side by side on a picture, a line under the other, when one of them is not as it was
  private write(groups: DatabaseModel['groups'], ratio: number): void {
    const ink = (group: GroupBlock): string => boardPaints.css(TEXT_ROW, group.color);
    const written = `${String(ratio)} ${JSON.stringify(
      [...groups].map(([key, group]) => [key, group.name, ink(group)]),
    )}`;

    if (written === this.written && this.source) {
      return;
    }

    this.written = written;
    this.clear();
    let [x, y] = [0, 0];
    const places = [...groups].map(([key, group]) => {
      const width = Math.min(WIDE, Math.ceil(textWidth(group.name, TITLE_MIN_PX, false)) + 2);

      if (x + width > WIDE) {
        [x, y] = [0, y + LINE];
      }

      const place = { key, group, x, y, width };
      x += width + 2;
      return place;
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(WIDE * ratio);
    canvas.height = Math.ceil((y + LINE) * ratio);
    const brush = canvas.getContext('2d');

    if (!brush) {
      return;
    }

    brush.scale(ratio, ratio);
    brush.font = `500 ${String(TITLE_MIN_PX)}px Inter`;
    const source = new CanvasSource({ resource: canvas, resolution: ratio });
    this.source = source;

    for (const { key, group, x: left, y: top, width } of places) {
      brush.fillStyle = ink(group);
      brush.fillText(group.name, left, top + BASE, width);
      const texture = new Texture({ source, frame: new Rectangle(left, top, width, LINE) });
      const sprite = new Sprite({ texture, roundPixels: true });
      this.shown.set(key, { sprite, width, room: -1 });
      this.layer.addChild(sprite);
    }
  }
}
