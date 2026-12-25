// The Text section (docs/specs/typography.md, rich-text.md): a style, a family, a weight, a size, a
// line height, the lines' styles, the alignment and the colour; Simplified keeps the style, the size,
// the alignment and the colour.
import type { ReactElement } from 'react';
import {
  FONT_FAMILIES,
  FONT_WEIGHTS,
  fontOf,
  fontWeight,
  MAX_LINE_HEIGHT,
  MAX_TEXT_UNITS,
  MIN_LINE_HEIGHT,
  MIN_TEXT_PX,
  TEXT_SIZES,
} from '@applied/contracts/brick';
import { TextStyleMenu } from './text-styles.js';
import type { InspectorProperty } from '../../board/inspector-edits.js';
import type { InspectorState } from '../../board/inspector-state.js';
import type { LineStyle } from '../../board/rich-edits.js';
import { drawnFace, faceFamily } from '../../board/text-faces.js';
import { BoldIcon, ItalicIcon, StrikeIcon, UnderlineIcon } from '../action-icons.js';
import {
  ColourRow,
  type ColourProps,
  IconChoices,
  ICONS,
  MenuField,
  NumberField,
  Row,
  Section,
  type IconChoice,
} from './controls.js';
import { useSimplified } from '../shell/mode.js';
import { Swatches } from './swatches.js';
import { TextLooks } from './text-looks.js';
import { type Edit, type InspectorActions, TEXT_COLORS, BODY_SIZES, ALIGNS } from './shared.js';
import { eachOf, useEditEach } from './restyle.js';

/** The text styles of the Text section's menu: the body, then the headings' sizes. */
const TEXT_STYLES = [
  { label: 'Body', code: 1 },
  { label: 'H3', code: 4 },
  { label: 'H2', code: 5 },
  { label: 'H1', code: 6 },
  { label: 'Display', code: 7 },
] as const;

// The weights' names, in FONT_WEIGHTS' order (docs/specs/typography.md)
const WEIGHT_NAMES = ['Regular', 'Medium', 'Semibold', 'Bold'];

// Today's line height, 20/14, as a whole percent: what Auto steps from
const AUTO_LINE_HEIGHT = 143;

// The line heights behind the field's chevron, in percent of the size; 0 is Auto
const LINE_HEIGHTS = [
  { label: 'Auto', value: 0, note: String(AUTO_LINE_HEIGHT) },
  { label: '100', value: 100 },
  { label: '120', value: 120 },
  { label: '150', value: 150 },
  { label: '200', value: 200 },
];

const LINE_STYLES: readonly (IconChoice<InspectorProperty> & { style: LineStyle })[] = [
  { label: 'Bold', style: 'bold', value: 'lineBold', icon: <BoldIcon />, keys: 'Ctrl+B' },
  { label: 'Italic', style: 'italic', value: 'lineItalic', icon: <ItalicIcon />, keys: 'Ctrl+I' },
  {
    label: 'Underline',
    style: 'underline',
    value: 'lineUnderline',
    icon: <UnderlineIcon />,
    keys: 'Ctrl+U',
  },
  {
    label: 'Strike through',
    style: 'strike',
    value: 'lineStrike',
    icon: <StrikeIcon />,
    keys: 'Ctrl+Shift+X',
  },
  { label: 'Mono', style: 'mono', value: 'lineMono', icon: <ICONS.mono />, keys: 'Ctrl+E' },
  {
    label: 'Bullets',
    style: 'bullet',
    value: 'lineBullet',
    icon: <ICONS.bullets />,
    keys: 'Ctrl+Shift+8',
  },
  {
    label: 'Checkboxes',
    style: 'check',
    value: 'lineCheck',
    icon: <ICONS.checks />,
    keys: 'Ctrl+Shift+9',
  },
  {
    label: 'Numbers',
    style: 'number',
    value: 'lineNumber',
    icon: <ICONS.numbers />,
    keys: 'Ctrl+Shift+7',
  },
];

// Simplified's: the underline and the strike are Advanced's (docs/specs/inspector-looks.md)
const SIMPLE_LINES = LINE_STYLES.filter(({ style }) => style !== 'underline' && style !== 'strike');

// A text's family, each name written in it, and its weight, those its family has alone
// (docs/specs/typography.md)
function FontRow({ state, edit }: { state: InspectorState; edit: Edit }): ReactElement {
  const { fontFamily: family, fontWeight: weight } = state;
  const name = family === 'mixed' ? 'Mixed' : (FONT_FAMILIES[family] ?? 'Mixed');
  const shown = family === 'mixed' ? 0 : family;
  // The weight that draws it: Caveat's 500 is its 400 (text-faces.ts)
  const drawn = weight === 'mixed' ? undefined : fontWeight(drawnFace(fontOf(shown, weight)));
  const weightName = drawn === undefined ? 'Mixed' : (WEIGHT_NAMES[drawn] ?? 'Mixed');

  return (
    <Row>
      <MenuField
        label="Font"
        value={name}
        face={
          <span style={family === 'mixed' ? undefined : { fontFamily: faceFamily(family) }}>
            {name}
          </span>
        }
        entries={FONT_FAMILIES.map((label, index) => ({
          label,
          name: `Font ${label}`,
          chosen: family === index,
          style: { fontFamily: faceFamily(index) },
          choose: () => {
            if (family !== index) {
              edit('fontFamily', index);
            }
          },
        }))}
      />
      <span className="insp-fixed">
        <MenuField
          label="Weight"
          value={weightName}
          face={<span>{weightName}</span>}
          entries={WEIGHT_NAMES.map((label, index) => ({ label, index }))
            .filter(({ index }) => fontWeight(drawnFace(fontOf(shown, index))) === index)
            .map(({ label, index }) => ({
              label,
              name: `Weight ${label}`,
              chosen: drawn === index,
              note: String(FONT_WEIGHTS[index]),
              style: { fontFamily: faceFamily(shown), fontWeight: FONT_WEIGHTS[index] },
              choose: () => {
                if (drawn !== index) {
                  edit('fontWeight', index);
                }
              },
            }))}
        />
      </span>
    </Row>
  );
}

/**
 * TextSection
 *
 * Args:    state, edit: the panel's; onStyle: its looks', past the columns; title: a frame's (its
 *          font, its size and colour alone)
 * Returns: the style menu (Body and the headings) and the size, the family and the weight
 *          (docs/specs/typography.md), the alignment and the lines' styles, then the line height and
 *          the text's colour, then what a look says of a text (TextLooks). In Simplified, the style, the size, the alignment, the lines' styles and
 *          the colour, and nothing for a frame's title
 */
export function TextSection({
  state,
  edit,
  onStyle,
  title = false,
}: {
  state: InspectorState;
  edit: Edit;
  onStyle?: InspectorActions['onStyle'];
  title?: boolean;
}): ReactElement | null {
  const simplified = useSimplified();
  const editEach = useEditEach();
  const code = state.textSize;
  const style =
    code === 'mixed'
      ? undefined
      : (TEXT_STYLES.find((entry) => entry.code === code && code >= BODY_SIZES.length) ??
        TEXT_STYLES[0]);
  const paint: ColourProps = {
    label: 'Text colour',
    field: 'color',
    kind: 'text',
    value: state.textColor,
    entries: TEXT_COLORS,
    palette: 'Colours',
    prefix: 'Colour',
    set: (value) => {
      edit('textColor', value);
    },
  };
  const colour = <ColourRow {...paint} />;
  const size = (
    <span className="insp-fixed insp-fixed-small">
      <NumberField
        label={title ? 'Title size' : 'Text size'}
        lead={<ICONS.textSize />}
        link="textSize"
        value={state.textPx}
        min={MIN_TEXT_PX}
        max={MAX_TEXT_UNITS}
        presets={BODY_SIZES.map((label, index) => ({ label, value: TEXT_SIZES[index] ?? 0 }))}
        set={(px) => {
          edit('textPx', px);
        }}
        each={eachOf(editEach, 'textPx')}
      />
    </span>
  );

  if (title && simplified) {
    return null;
  }

  if (title) {
    return (
      <Section title="Title">
        <FontRow state={state} edit={edit} />
        <div className="insp-row insp-row-colour">
          {size}
          {colour}
        </div>
      </Section>
    );
  }

  return (
    <Section title="Text">
      <Row>
        <TextStyleMenu state={state}>
          <MenuField
            label="Text style"
            value={style?.label ?? 'Mixed'}
            face={<span>{style?.label ?? 'Mixed'}</span>}
            entries={TEXT_STYLES.map((entry) => ({
              label: entry.label,
              name: entry.label === 'Body' ? 'Body' : `Heading ${entry.label}`,
              chosen: style === entry,
              note: String(TEXT_SIZES[entry.code]),
              choose: () => {
                if (style !== entry) {
                  edit('textSize', entry.code);
                }
              },
            }))}
          />
        </TextStyleMenu>
        {size}
      </Row>
      {!simplified && <FontRow state={state} edit={edit} />}
      <Row>
        <span className={simplified && !state.lineStyles ? 'insp-whole' : 'insp-fixed'}>
          <IconChoices
            label="Text alignment"
            value={state.align}
            choices={ALIGNS}
            choose={(align) => {
              edit('align', align);
            }}
          />
        </span>
        {state.lineStyles && (
          <IconChoices
            label="Lines"
            value={undefined}
            choices={simplified ? SIMPLE_LINES : LINE_STYLES}
            pressed={(choice) =>
              state.lineStyles?.[(choice as (typeof LINE_STYLES)[number]).style] ?? false
            }
            keepFocus
            choose={(property) => {
              edit(property, true);
            }}
          />
        )}
      </Row>
      {simplified ? (
        <Swatches {...paint} />
      ) : (
        <div className="insp-row insp-row-colour">
          <span className="insp-fixed insp-fixed-small">
            <NumberField
              label="Line height"
              lead={<ICONS.lineHeight />}
              value={state.lineHeight}
              unit=" %"
              min={MIN_LINE_HEIGHT}
              max={MAX_LINE_HEIGHT}
              auto={{ label: 'Auto', from: AUTO_LINE_HEIGHT }}
              presets={LINE_HEIGHTS}
              set={(height) => {
                edit('lineHeight', height);
              }}
              each={eachOf(editEach, 'lineHeight')}
            />
          </span>
          {colour}
        </div>
      )}
      {!simplified && state.lettering && onStyle && (
        <TextLooks lettering={state.lettering} onStyle={onStyle} />
      )}
    </Section>
  );
}
