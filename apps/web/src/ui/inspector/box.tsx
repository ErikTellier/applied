// A box's panel (docs/specs/inspector-figma.md, item 3; the canvas's "Box"): its Shape (a picker
// showing the shape's icon and name, the fifteen shapes in its menu), its Layout with a
// rectangle's corners, slant and points, its Fill, Stroke and Text, then Arrange.
import type { ReactElement } from 'react';
import { SHAPE_FORMS } from '../../board/inspector-edits.js';
import {
  FormArrowIcon,
  FormCalloutIcon,
  FormCloudIcon,
  FormCrossIcon,
  FormCylinderIcon,
  FormDiamondIcon,
  FormDocumentIcon,
  FormDotIcon,
  FormEllipseIcon,
  FormInputIcon,
  FormPreparationIcon,
  FormRectangleIcon,
  FormStarIcon,
  FormTerminalIcon,
  FormTriangleIcon,
} from '../icons.js';
import { useSimplified } from '../shell/mode.js';
import { MenuField, Section } from './controls.js';
import {
  CornerChoices,
  FillSection,
  LayoutSection,
  EffectsSection,
  StrokeSection,
  TextSection,
  type PanelProps,
} from './sections.js';

/** The shapes' icons, in SHAPE_FORMS' order. */
export const FORM_ICONS = [
  FormRectangleIcon,
  FormEllipseIcon,
  FormDiamondIcon,
  FormTerminalIcon,
  FormInputIcon,
  FormPreparationIcon,
  FormDotIcon,
  FormTriangleIcon,
  FormStarIcon,
  FormCrossIcon,
  FormArrowIcon,
  FormCalloutIcon,
  FormDocumentIcon,
  FormCylinderIcon,
  FormCloudIcon,
];

/**
 * ShapeSection
 *
 * Args:    state, edit: the panel's
 * Returns: the Shape picker: the shape's icon and name, the fifteen shapes in its menu ("Custom"
 *          for an outline of its own, "Mixed" for bricks that differ); in Simplified, a rectangle's
 *          corners under it, the Layout section being Advanced's
 */
export function ShapeSection({ state, edit }: Omit<PanelProps, 'actions'>): ReactElement {
  const form = state.form;
  const simplified = useSimplified();
  const name =
    form === 'mixed' ? 'Mixed' : form < 0 ? 'Custom' : (SHAPE_FORMS[form]?.name ?? 'Custom');
  const Drawn = typeof form === 'number' && form >= 0 ? FORM_ICONS[form] : undefined;

  return (
    <Section title="Shape">
      <MenuField
        label="Shape"
        value={name}
        face={
          <>
            {Drawn && (
              <span className="insp-lead" aria-hidden="true">
                <Drawn />
              </span>
            )}
            <span>{name}</span>
          </>
        }
        entries={SHAPE_FORMS.map((shape, index) => {
          const Icon = FORM_ICONS[index] ?? FormRectangleIcon;

          return {
            label: shape.name,
            icon: <Icon />,
            chosen: form === index,
            choose: () => {
              edit('form', index);
            },
          };
        })}
      />
      {simplified && <CornerChoices state={state} edit={edit} />}
    </Section>
  );
}

/**
 * BoxPanel
 *
 * Args:    see PanelProps
 * Returns: a box's sections in the canvas's order
 */
export function BoxPanel({ state, edit, actions }: PanelProps): ReactElement {
  return (
    <>
      <ShapeSection state={state} edit={edit} />
      <LayoutSection state={state} edit={edit} corners />
      <FillSection state={state} edit={edit} onPicture={actions.onPictureFill} />
      <StrokeSection state={state} edit={edit} />
      <EffectsSection state={state} actions={actions} />
      <TextSection state={state} edit={edit} onStyle={actions.onStyle} />
    </>
  );
}
