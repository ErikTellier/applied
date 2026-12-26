// The icons' paths where nothing draws (no canvas in a test has Path2D). One for every file that paints a database page:
// table-paint.ts makes each icon's path once and keeps it, so a file finds those another one made.

/** A Path2D that only remembers the path it was made of. */
export class IconPath {
  constructor(readonly path: string) {}
}
