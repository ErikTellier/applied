// A page of bricks by key for the layouts' and the frames' unit tests: who is in which frame is read
// from the bricks' own `parent` (docs/specs/layouts-without-limits.md, step 2), which `inFrames`
// gives a page described by its boxes alone, as the gestures that drew it would have.
import { SHAPE_FRAME } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import type { ContainerWorld } from '../../src/board/containers.js';
import type { LayoutWorld } from '../../src/board/layouts.js';
import type { Rect } from '../../src/board/rect.js';

const holds = (frame: BrickFields, b: BrickFields): boolean =>
  b.x >= frame.x &&
  b.y >= frame.y &&
  b.x + b.width <= frame.x + frame.width &&
  b.y + b.height <= frame.y + frame.height;

// Each brick with no parent put in the smallest frame holding it
export function inFrames(bricks: Record<string, BrickFields>): Record<string, BrickFields> {
  const area = (b: BrickFields): number => b.width * b.height;

  return Object.fromEntries(
    Object.entries(bricks).map(([key, b]) => {
      const frame = Object.entries(bricks)
        .filter(([other, f]) => other !== key && f.shape === SHAPE_FRAME && holds(f, b))
        .filter(([, f]) => b.shape !== SHAPE_FRAME || area(f) > area(b))
        .sort((a, c) => area(a[1]) - area(c[1]))[0];
      const parent = frame?.[0].startsWith('#') ? Number(frame[0].slice(1)) : frame?.[0];
      return [key, b.parent !== undefined || parent === undefined ? b : { ...b, parent }];
    }),
  );
}

// The page as the layouts and the containers read it
export function pageWorld(bricks: Record<string, BrickFields>): LayoutWorld & ContainerWorld {
  const keyOf = (parent: BrickFields['parent']): string | undefined =>
    parent === undefined || parent === null
      ? undefined
      : typeof parent === 'number'
        ? `#${String(parent)}`
        : parent;
  const meeting = (rect: Rect): { key: string }[] =>
    Object.entries(bricks)
      .filter(
        ([, b]) =>
          b.x <= rect.maxX &&
          b.x + b.width >= rect.minX &&
          b.y <= rect.maxY &&
          b.y + b.height >= rect.minY,
      )
      .map(([key]) => ({ key }));

  return {
    fieldsOf: (key) => bricks[key],
    childrenOf: (frame) =>
      Object.keys(bricks).filter((key) => keyOf(bricks[key]?.parent) === frame),
    frameKeyOf: keyOf,
    nameOf: (frame) => (frame.startsWith('#') ? Number(frame.slice(1)) : frame),
    meeting,
    framesMeeting: (rect) => meeting(rect).filter(({ key }) => bricks[key]?.shape === SHAPE_FRAME),
    top: () => Math.max(...Object.values(bricks).map((b) => b.order)),
    anyLayoutFrame: () => Object.values(bricks).some((b) => (b.layout ?? 0) !== 0),
  };
}
