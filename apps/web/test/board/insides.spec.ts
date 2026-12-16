// The portals' geometry (docs/specs/portals.md): a portal's inside is a far region of the same
// plane; these tests hold the table of portals, where a thumbnail lies in its box, the camera on
// each side of the swap into a portal and out of it, the view kept in its level, and where a
// brick may lie in a level.
import { INSIDE_PAD, INSIDE_SIDE, insideOrigin, MAX_USUAL_SIDE } from '@applied/contracts/brick';
import { BOARD_EXTENT } from '@applied/contracts/change';
import type { PortalPlace } from '../../src/api/client.js';
import { boardToScreen } from '../../src/board/camera.js';
import {
  closeView,
  contentsOf,
  ENTER_FILL,
  extentAt,
  fillOf,
  fitBox,
  fitInside,
  InsideTable,
  keepInLevel,
  LEAVE_FILL,
  levelRect,
  openView,
  pathTo,
  portalUnder,
  spaceOf,
  thumbRect,
  THUMB_MARGIN,
  zoomCrossing,
  type InsideFrame,
} from '../../src/board/insides.js';

const VIEWPORT = { width: 1000, height: 800 };

// A portal on the board, at (0, 0), 400 × 300, its contents 2000 × 1000 in its region
const outerOrigin = insideOrigin(1);
const OUTER: PortalPlace = {
  inside: 1,
  frame: 10,
  x: 0,
  y: 0,
  width: 400,
  height: 300,
  title: 'Outer',
  fill: 2,
  parent: 0,
  count: 12,
  bounds: {
    minX: outerOrigin.x,
    minY: outerOrigin.y,
    maxX: outerOrigin.x + 2000,
    maxY: outerOrigin.y + 1000,
  },
  thumb: { rev: 3, width: 384, height: 192 },
};

// A portal in portal 1, its inside 2 empty
const INNER: PortalPlace = {
  inside: 2,
  frame: 11,
  x: outerOrigin.x + 100,
  y: outerOrigin.y + 100,
  width: 200,
  height: 100,
  title: 'Inner',
  fill: 0,
  parent: 1,
  count: 0,
  bounds: null,
  thumb: null,
};

const table = (frames: InsideFrame[] = []): InsideTable => {
  const made = new InsideTable();
  made.rebuild([OUTER, INNER], frames);
  return made;
};

describe('InsideTable', () => {
  it('knows each portal by its inside and under the level holding it', () => {
    const portals = table();
    expect(portals.size).toBe(2);
    expect(portals.get(1)?.title).toBe('Outer');
    expect(portals.within(0).map((entry) => entry.id)).toEqual([1]);
    expect(portals.within(1).map((entry) => entry.id)).toEqual([2]);
    expect(portals.get(1)?.thumb?.rev).toBe(3);
    expect(portals.get(2)?.bounds).toBeUndefined();
  });

  it('takes the box and title of a frame the page holds, and adds a portal made since', () => {
    const portals = table([
      { key: '#10', inside: 1, x: 50, y: 60, width: 400, height: 300, title: 'Renamed', fill: 2 },
      { key: 'n1', inside: 7, x: 900, y: 0, width: 100, height: 100, title: 'New', fill: 0 },
    ]);
    expect(portals.get(1)).toMatchObject({ key: '#10', x: 50, y: 60, title: 'Renamed', count: 12 });
    expect(portals.get(7)).toMatchObject({ key: 'n1', parent: 0, count: 0, thumb: undefined });
    expect(portals.within(0).map((entry) => entry.id)).toEqual([1, 7]);
  });

  it('gives the path of a level from the outermost', () => {
    const portals = table();
    expect(pathTo(2, portals).map((entry) => entry.id)).toEqual([1, 2]);
    expect(pathTo(0, portals)).toEqual([]);
  });
});

describe('thumbRect', () => {
  it('fits the contents in the box, their ratio kept, centred within the margin', () => {
    const portal = table().get(1);

    if (!portal) {
      throw new Error('no portal');
    }

    const rect = thumbRect(portal, contentsOf(portal));
    const margin = 300 * THUMB_MARGIN;
    expect(rect.minX).toBeCloseTo(margin);
    expect(rect.maxX).toBeCloseTo(400 - margin);
    // 2:1 contents in a 400 − 2m wide room: as high as half that, centred
    const height = (400 - 2 * margin) / 2;
    expect(rect.maxY - rect.minY).toBeCloseTo(height);
    expect((rect.minY + rect.maxY) / 2).toBeCloseTo(150);
  });

  it('shows an empty portal as a rectangle of its box at its region origin', () => {
    const portal = table().get(2);

    if (!portal) {
      throw new Error('no portal');
    }

    const origin = insideOrigin(2);
    expect(contentsOf(portal)).toEqual({
      minX: origin.x,
      minY: origin.y,
      maxX: origin.x + 200,
      maxY: origin.y + 100,
    });
  });
});

describe('the swap', () => {
  it('lays the contents exactly where the thumbnail was, both ways', () => {
    const portal = table().get(1);

    if (!portal) {
      throw new Error('no portal');
    }

    const outside = { centerX: 180, centerY: 140, scale: 2.5 };
    const inside = openView(outside, portal);
    const contents = contentsOf(portal);
    const thumb = thumbRect(portal, contents);
    const corner = boardToScreen(outside, VIEWPORT, { x: thumb.minX, y: thumb.minY });
    const same = boardToScreen(inside, VIEWPORT, { x: contents.minX, y: contents.minY });
    expect(same.x).toBeCloseTo(corner.x);
    expect(same.y).toBeCloseTo(corner.y);
    expect(spaceOf(inside)).toBe(1);

    const back = closeView(inside, portal);
    expect(back.centerX).toBeCloseTo(outside.centerX);
    expect(back.centerY).toBeCloseTo(outside.centerY);
    expect(back.scale).toBeCloseTo(outside.scale);
  });

  it('ends a flight in with the thumbnail filling the screen as the contents fit inside', () => {
    const portal = table().get(1);

    if (!portal) {
      throw new Error('no portal');
    }

    const swapped = openView(fitBox(portal, VIEWPORT), portal);
    const fitted = fitInside(portal, VIEWPORT, 0);
    expect(swapped.centerX).toBeCloseTo(fitted.centerX);
    expect(swapped.scale).toBeCloseTo(fitted.scale);
    // 2000 × 1000 in 1000 × 800: the width leads
    expect(fitted.scale).toBeCloseTo(0.5);
  });
});

describe('keepInLevel', () => {
  it('keeps the view in its inside, and on the board', () => {
    const rect = levelRect(1);
    expect(rect.minX).toBe(outerOrigin.x - INSIDE_PAD);
    const far = keepInLevel({ centerX: 0, centerY: 0, scale: 1 }, 1);
    expect(far.centerX).toBe(rect.minX);
    expect(far.centerY).toBe(rect.minY);
    const out = keepInLevel({ centerX: outerOrigin.x, centerY: outerOrigin.y, scale: 1 }, 0);
    expect(spaceOf(out)).toBe(0);
    const still = { centerX: 10, centerY: 20, scale: 1 };
    expect(keepInLevel(still, 0)).toBe(still);
  });
});

describe('extentAt', () => {
  it('keeps a brick on the board, or in the region of its inside', () => {
    expect(extentAt(0, 0)).toEqual({
      minX: -BOARD_EXTENT,
      minY: -BOARD_EXTENT,
      maxX: BOARD_EXTENT - MAX_USUAL_SIDE,
      maxY: BOARD_EXTENT - MAX_USUAL_SIDE,
    });
    const origin = insideOrigin(3);
    const extent = extentAt(origin.x, origin.y);
    expect(extent.minX).toBe(origin.x - INSIDE_PAD);
    expect(extent.maxX).toBe(origin.x - INSIDE_PAD + INSIDE_SIDE - MAX_USUAL_SIDE);
  });
});

describe('the zoom crossing (docs/specs/portal-zoom.md)', () => {
  const CENTRE = { x: VIEWPORT.width / 2, y: VIEWPORT.height / 2 };
  // The view centred on the outer portal, its thumbnail (352 wide: its contents are twice as
  // wide as tall) filling `share` of the screen's width
  const THUMB_WIDTH = 352;
  const onOuter = (share: number) => ({
    centerX: 200,
    centerY: 150,
    scale: (share * VIEWPORT.width) / THUMB_WIDTH,
  });

  it('measures a rectangle by the larger of its shares of the screen', () => {
    expect(
      fillOf(
        { minX: 0, minY: 0, maxX: 500, maxY: 100 },
        { centerX: 0, centerY: 0, scale: 1 },
        VIEWPORT,
      ),
    ).toBe(0.5);
    expect(
      fillOf(
        { minX: 0, minY: 0, maxX: 100, maxY: 400 },
        { centerX: 0, centerY: 0, scale: 2 },
        VIEWPORT,
      ),
    ).toBe(1);
  });

  it('finds the portal under a screen point, none beside it', () => {
    const portals = table();

    expect(portalUnder(portals, 0, onOuter(0.5), VIEWPORT, CENTRE)?.id).toBe(1);
    expect(portalUnder(portals, 0, onOuter(0.5), VIEWPORT, { x: 0, y: 0 })).toBeUndefined();
    expect(portalUnder(portals, 1, onOuter(0.5), VIEWPORT, CENTRE)).toBeUndefined();
  });

  it('enters a portal whose thumbnail is zoomed in on to ENTER_FILL of the screen, not below', () => {
    const portals = table();

    expect(zoomCrossing(portals, 0, onOuter(ENTER_FILL), VIEWPORT, CENTRE, 1.1, false)).toEqual({
      kind: 'enter',
      entry: portals.get(1),
    });
    expect(
      zoomCrossing(portals, 0, onOuter(ENTER_FILL - 0.01), VIEWPORT, CENTRE, 1.1, false),
    ).toBeUndefined();
    // The largest zoom reached over a portal enters it whatever its size
    expect(zoomCrossing(portals, 0, onOuter(0.1), VIEWPORT, CENTRE, 1.1, true)?.kind).toBe('enter');
    // A zoom out never enters
    expect(zoomCrossing(portals, 0, onOuter(0.9), VIEWPORT, CENTRE, 0.9, false)).toBeUndefined();
  });

  it('leaves an inside zoomed out under 40 %, and only by a zoom out', () => {
    const portals = table();
    const outer = portals.get(1);
    if (!outer) {
      throw new Error('no outer portal');
    }
    const contents = contentsOf(outer);
    const width = contents.maxX - contents.minX;
    const at = (share: number) => ({
      centerX: (contents.minX + contents.maxX) / 2,
      centerY: (contents.minY + contents.maxY) / 2,
      scale: (share * VIEWPORT.width) / width,
    });

    expect(zoomCrossing(portals, 1, at(LEAVE_FILL - 0.01), VIEWPORT, CENTRE, 0.9, false)).toEqual({
      kind: 'leave',
      entry: portals.get(1),
    });
    expect(
      zoomCrossing(portals, 1, at(LEAVE_FILL + 0.01), VIEWPORT, CENTRE, 0.9, false),
    ).toBeUndefined();
    expect(zoomCrossing(portals, 1, at(0.6), VIEWPORT, CENTRE, 0.9, true)?.kind).toBe('leave');
    expect(zoomCrossing(portals, 1, at(0.1), VIEWPORT, CENTRE, 1.1, false)).toBeUndefined();
    expect(zoomCrossing(portals, 0, at(0.1), VIEWPORT, CENTRE, 0.9, true)).toBeUndefined();
  });

  it('leaves the contents larger than LEAVE_FILL right after entering: no crossing back', () => {
    const portals = table();
    const entry = portals.get(1);
    if (!entry) {
      throw new Error('no outer portal');
    }
    const inside = openView(onOuter(ENTER_FILL), entry);

    expect(fillOf(contentsOf(entry), inside, VIEWPORT)).toBeGreaterThan(LEAVE_FILL);
  });
});
