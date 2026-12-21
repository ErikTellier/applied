// The sections several panels share, a file each (docs/specs/inspector-figma.md, Key functionality 2
// and 3). Each panel (box.tsx, note.tsx…) lists its own in its order.
export {
  type InspectorActions,
  type Edit,
  type PanelProps,
  colourOf,
  BODY_SIZES,
  nearestIndex,
} from './shared.js';
export { CornerChoices, LayoutSection } from './layout-section.js';
export { FillSection } from './fill-section.js';
export { EffectsSection } from './effects-section.js';
export { StrokeSection } from './border-section.js';
export { TextSection } from './text-section.js';
export { AlignSection, ORDER_ENTRIES, ArrangeSection, LockedSection } from './arrange-section.js';
