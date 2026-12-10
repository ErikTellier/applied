// Rotation's geometry (docs/specs/rotation.md), apart from PixiJS so it is unit tested without a
// GPU. A brick keeps its place and size unturned, and is turned about its centre by its angle, in
// turns from 0 to 1, clockwise on the screen (the board's y points down). This file says where a
// turned brick lies (its turned box, its corners), brings a board point into a brick's own frame
// for the hit test, gives the angle the rotation handle's drag sets (Shift: steps of 15°), turns
// several objects about the selection's centre, and resizes a turned brick along its own sides.
import type { Point } from './camera.js';
import type { Rect } from './rect.js';

/** A whole turn, in radians. */
const TURN = 2 * Math.PI;

/** The step of an angle with Shift held: 15°, a 24th of a turn. */
export const ANGLE_SNAP = 1 / 24;

/**
 * Box
 *
 * Usage:  a brick's place and size, unturned, and its angle in turns.
 */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
}

/**
 * normalAngle
 *
 * Args:    turns: an angle, any number of turns
 * Returns: the same angle from 0 inclusive to 1 exclusive, rounded to the 65 536th of a turn a
 * brick keeps (so an angle that comes back to its start is 0 exactly)
 */
export function normalAngle(turns: number): number {
  const steps = Math.round(turns * 65_536) % 65_536;

  return (steps < 0 ? steps + 65_536 : steps) / 65_536;
}

/**
 * turnPoint
 *
 * Args:    x, y: a point; cx, cy: the centre turned about; angle: in turns
 * Returns: the point turned about the centre by the angle, clockwise on the screen
 */
export function turnPoint(x: number, y: number, cx: number, cy: number, angle: number): Point {
  if (angle === 0) {
    return { x, y };
  }

  const cos = Math.cos(angle * TURN);
  const sin = Math.sin(angle * TURN);
  const dx = x - cx;
  const dy = y - cy;

  return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
}

/**
 * unturned
 *
 * Args:    x, y: a board point; box: a brick
 * Returns: the point in the brick's own frame: turned back about its centre, so the tests on its
 * unturned box (holds, frameHolds, strokeDistance) apply as they are; the point itself for a brick
 * not turned
 */
export function unturned(x: number, y: number, box: Box): Point {
  return box.angle === 0
    ? { x, y }
    : turnPoint(x, y, box.x + box.width / 2, box.y + box.height / 2, -box.angle);
}

/**
 * corners
 *
 * Args:    box: a brick
 * Returns: its four corners on the board, turned: top-left, top-right, bottom-right, bottom-left
 * of the brick unturned
 */
export function corners(box: Box): [Point, Point, Point, Point] {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const at = (x: number, y: number): Point => turnPoint(x, y, cx, cy, box.angle);

  return [
    at(box.x, box.y),
    at(box.x + box.width, box.y),
    at(box.x + box.width, box.y + box.height),
    at(box.x, box.y + box.height),
  ];
}

/**
 * turnedBox
 *
 * Args:    box: a brick
 * Returns: the rectangle square to the board that holds it turned; its own box when it is not
 * turned
 */
export function turnedBox(box: Box): Rect {
  if (box.angle === 0) {
    return { minX: box.x, minY: box.y, maxX: box.x + box.width, maxY: box.y + box.height };
  }

  const cos = Math.abs(Math.cos(box.angle * TURN));
  const sin = Math.abs(Math.sin(box.angle * TURN));
  const halfWidth = (box.width * cos + box.height * sin) / 2;
  const halfHeight = (box.width * sin + box.height * cos) / 2;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;

  return {
    minX: cx - halfWidth,
    minY: cy - halfHeight,
    maxX: cx + halfWidth,
    maxY: cy + halfHeight,
  };
}

/**
 * handleAngle
 *
 * Args:    centre: what turns about; pointer: the board point the handle is dragged to; snap:
 *          whether Shift is held
 * Returns: the angle that puts the handle, above the top middle of the object unturned, under
 * the pointer: 0 straight above the centre, a quarter to its right; in steps of ANGLE_SNAP with
 * Shift
 */
export function handleAngle(centre: Point, pointer: Point, snap: boolean): number {
  const angle = Math.atan2(pointer.x - centre.x, centre.y - pointer.y) / TURN;

  return normalAngle(snap ? Math.round(angle / ANGLE_SNAP) * ANGLE_SNAP : angle);
}

/**
 * turnedAbout
 *
 * Args:    box: an object's place, size and angle; centre: the point it turns about (the
 *          selection's centre); turn: by how much, in turns
 * Returns: its new place and angle: its centre turned about the centre given, its angle turned by
 * as much; its size kept
 */
export function turnedAbout(box: Box, centre: Point, turn: number): Box {
  const moved = turnPoint(box.x + box.width / 2, box.y + box.height / 2, centre.x, centre.y, turn);

  return {
    x: moved.x - box.width / 2,
    y: moved.y - box.height / 2,
    width: box.width,
    height: box.height,
    angle: normalAngle(box.angle + turn),
  };
}

/**
 * resizedTurned
 *
 * Args:    box: a turned brick before the drag; local: its new place and size in its own frame
 *          (the frame of `box` unturned, as an unturned resize gives them, the side or corner
 *          held where it was)
 * Returns: its place on the board: the box of that size whose centre, turned about the old
 * centre, lies where the local one does, so what was held stays under it on the screen; its angle
 * kept
 */
export function resizedTurned(
  box: Box,
  local: { x: number; y: number; width: number; height: number },
): Box {
  const centre = turnPoint(
    local.x + local.width / 2,
    local.y + local.height / 2,
    box.x + box.width / 2,
    box.y + box.height / 2,
    box.angle,
  );

  return {
    x: centre.x - local.width / 2,
    y: centre.y - local.height / 2,
    width: local.width,
    height: local.height,
    angle: box.angle,
  };
}
