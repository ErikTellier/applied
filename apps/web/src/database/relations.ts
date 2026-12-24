// A relation as the arrow it is drawn by (docs/specs/database-diagram.md): an elbow in grey, a mark at
// each end for one or many, dashed when it is to come, dotted when nothing guarantees it, each end in the middle of its column's row. The
// server makes the same for the agents (relation_fields, crates/applied-server/src/agents/database.rs).
import {
  ARROW_TEXT_SIZE,
  ARROW_THIN,
  HEAD_MANY,
  HEAD_ONE,
  LABEL_MIDDLE,
  ROUTE_ELBOW,
  type ArrowEnd,
} from '@applied/contracts/arrow';
import { writeDefinition, type EndCount, type RelationDef } from '@applied/contracts/database';
import type { RelationEnd } from '@applied/contracts/database-layout';
import type { PageArrow } from '../board/arrows.js';

// Its line's grey, among the bricks' colours
const COLOR = 1;

const headOf = (count: EndCount): number => (count === 'many' ? HEAD_MANY : HEAD_ONE);

/** What a relation says of its arrow, whatever its place: its marks, its dashes and its definition. */
export function relationLook(
  def: RelationDef,
): Pick<PageArrow, 'startHead' | 'endHead' | 'dashed' | 'dotted'> & { definition: string } {
  return {
    startHead: headOf(def.fromEnd),
    endHead: headOf(def.toEnd),
    // A dotted line is a dashed one with dots (docs/specs/figma-like-pocs.md)
    dashed: def.state === 'planned' || def.unenforced,
    dotted: def.unenforced,
    definition: writeDefinition(def),
  };
}

/** An end of a relation as its arrow holds it: on its table, on a side, in the middle of a row. */
export const endOn = (table: string, end: RelationEnd): ArrowEnd<string | null> => ({
  brick: table,
  side: end.side,
  at: end.at,
  x: end.x,
  y: end.y,
});

/**
 * relationArrow
 *
 * Args:    def: a relation; start, end: its ends (endOn)
 * Returns: the arrow that draws it, as it is made
 */
export function relationArrow(
  def: RelationDef,
  start: ArrowEnd<string | null>,
  end: ArrowEnd<string | null>,
): PageArrow {
  return {
    ...relationLook(def),
    start,
    end,
    width: ARROW_THIN,
    route: ROUTE_ELBOW,
    bends: [],
    text: '',
    textSize: ARROW_TEXT_SIZE,
    labelAt: LABEL_MIDDLE,
    color: COLOR,
    groups: [],
    locked: false,
  };
}
