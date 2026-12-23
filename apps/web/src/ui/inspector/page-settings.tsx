// The page's settings in its panel (docs/specs/page-settings.md; the canvas's "Page"): its
// Background, its Grid and the snap to it, its Colours, its Text styles, then what agents may do,
// a press opening the Agents panel. Each change is given whole for its setting and is one step of
// the history. page.tsx draws them between the page's facts and its frames.
import { useRef, useState, type ReactElement, type ReactNode } from 'react';
import { BOARD_BACKGROUND } from '@applied/contracts/chunk';
import {
  FONT_FAMILIES,
  FONT_WEIGHTS,
  fontFamily,
  fontOf,
  fontWeight,
  hexOf,
  MAX_LINE_HEIGHT,
  MAX_TEXT_UNITS,
  MIN_LINE_HEIGHT,
  MIN_TEXT_PX,
  heldTextUnits,
} from '@applied/contracts/brick';
import type { AgentMode } from '../../api/agents.js';
import {
  MAX_PAGE_COLOURS,
  MAX_PAGE_STYLES,
  MAX_SETTING_NAME,
  type PageColour,
  type PageSettings,
  type PageTextStyle,
} from '../../api/notebook.js';
import {
  GRID_DOTS,
  GRID_LINES,
  GRID_NONE,
  GRID_STEP,
  MAX_GRID_STEP,
  MIN_GRID_STEP,
} from '../../board/page-look.js';
import { ColourPicker, cssOf } from '../colour-picker.js';
import { useSimplified } from '../shell/mode.js';
import {
  IconButton,
  IconChoices,
  ICONS,
  MenuField,
  MinusIcon,
  NumberField,
  PlusIcon,
  Popover,
  Row,
  Section,
  Spacer,
  Switch,
  type IconChoice,
} from './controls.js';
import { styleFace, styleNote, WEIGHT_NAMES } from './text-styles.js';

/** The grid steps offered behind the size's chevron. */
const STEPS = [4, 8, 10, 16, 20, 24, 32, 64];

/** What a colour and a text style added start as. */
const NEW_COLOUR = 0x2563ebff;
const NEW_STYLE = { font: 0, size: 16, lineHeight: 0 };

// The line height a style without one reads: a text's own by default, 20/14 of its size
const DEFAULT_PERCENT = 143;

const MODES: Readonly<Record<AgentMode, string>> = {
  off: 'Off',
  read: 'Read only',
  write: 'Read and write',
};

// The grids' icons, 16 px, the panel's strokes
const GridIcon = ({ children }: { children: ReactElement }): ReactElement => (
  <svg
    aria-hidden="true"
    width="16"
    height="16"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.4"
    strokeLinecap="round"
  >
    {children}
  </svg>
);

const GRIDS: readonly IconChoice<number>[] = [
  {
    label: 'No grid',
    value: GRID_NONE,
    icon: (
      <GridIcon>
        <path d="M3 3h10v10H3z" strokeLinejoin="round" />
      </GridIcon>
    ),
  },
  {
    label: 'Dots',
    value: GRID_DOTS,
    icon: (
      <GridIcon>
        <path d="M4 4h.01M8 4h.01M12 4h.01M4 8h.01M8 8h.01M12 8h.01M4 12h.01M8 12h.01M12 12h.01" />
      </GridIcon>
    ),
  },
  {
    label: 'Lines',
    value: GRID_LINES,
    icon: (
      <GridIcon>
        <path d="M5.5 3v10M10.5 3v10M3 5.5h10M3 10.5h10" />
      </GridIcon>
    ),
  },
];

/**
 * PageSettingsSections
 *
 * Args:
 *   - settings: the page's, each given
 *   - set:      called with the settings changed, each whole
 *   - agents:   what agents may do in the notebook, undefined while it is not known
 *   - onAgents: opens the Agents panel
 *   - light:    whether the page is always light, as a database's (docs/specs/database-diagram.md, DB6)
 *   - colours:  the Colours section the board gives (colours-section.tsx), in place of the page's
 *               list alone (a panel drawn without a board)
 *
 * Returns: the sections Background (and Light or Dark), Grid, Colours, Text styles and Agents;
 *          in Simplified, the first two and the board's Colours section (its swatches alone)
 */
export function PageSettingsSections({
  settings,
  set,
  agents,
  onAgents,
  light = false,
  colours,
}: {
  settings: PageSettings;
  set: (settings: Partial<PageSettings>) => void;
  agents?: AgentMode | undefined;
  onAgents: () => void;
  light?: boolean;
  colours?: ReactNode;
}): ReactElement {
  const simplified = useSimplified();

  return (
    <>
      <Section title="Background">
        <BackgroundRow settings={settings} set={set} />
        {!light && (
          <Switch
            label="Dark"
            value={settings.dark}
            tip="Colour variables take their dark values on this page"
            set={(dark) => {
              set({ dark });
            }}
          />
        )}
      </Section>
      <Section title="Grid">
        <Row>
          <IconChoices
            label="Grid"
            value={settings.grid}
            choices={GRIDS}
            choose={(grid) => {
              set({ grid });
            }}
          />
          <span className="insp-fixed insp-fixed-small">
            <NumberField
              label="Grid size"
              lead={<StepIcon />}
              value={settings.gridStep === 0 ? GRID_STEP : settings.gridStep}
              min={MIN_GRID_STEP}
              max={MAX_GRID_STEP}
              presets={STEPS.map((value) => ({ label: String(value), value }))}
              set={(gridStep) => {
                set({ gridStep });
              }}
            />
          </span>
        </Row>
        <Switch
          label="Snap to the grid"
          value={settings.snap}
          tip="Moves, resizes and drawing land on the grid (Alt frees one)"
          set={(snap) => {
            set({ snap });
          }}
        />
      </Section>
      {(!simplified || settings.mm !== 1) && (
        <Section title="Scale">
          <Row>
            <NumberField
              label="Board units in 1 mm"
              lead="1 mm"
              wide
              value={settings.mm}
              min={0.01}
              max={1000}
              step={0.01}
              presets={[1, 2, 5, 10].map((value) => ({ label: String(value), value }))}
              set={(mm) => {
                set({ mm });
              }}
            />
          </Row>
        </Section>
      )}
      {colours}
      {!simplified && (
        <>
          {colours === undefined && <Colours settings={settings} set={set} />}
          <TextStyles settings={settings} set={set} />
          <Section title="Agents">
            <div className="insp-row insp-switch-row">
              <span>Through MCP</span>
              <span className="insp-grow" />
              <button
                type="button"
                data-agents-opener=""
                className="insp-field insp-button-field insp-agents"
                title="What agents may do in this notebook"
                onClick={onAgents}
              >
                {agents === undefined ? 'Agents…' : MODES[agents]}
              </button>
            </div>
          </Section>
        </>
      )}
    </>
  );
}

// The grid's step: an arrow between two lines
const StepIcon = (): ReactElement => (
  <GridIcon>
    <path d="M3 4v8M13 4v8M5.5 8h5" />
  </GridIcon>
);

interface PartProps {
  settings: PageSettings;
  set: (settings: Partial<PageSettings>) => void;
}

// The background: a swatch opening the page's colours and the picker, its hex; − gives the board's
// own back
function BackgroundRow({ settings, set }: PartProps): ReactElement {
  const [button, setButton] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const own = settings.background !== 0;
  const rgba = own ? settings.background : ((BOARD_BACKGROUND << 8) | 0xff) >>> 0;
  const hex = hexOf(rgba).slice(1);

  return (
    <div className="insp-row">
      <div className="insp-field insp-colour">
        <button
          ref={setButton}
          type="button"
          className="insp-swatch"
          aria-label={`Background: ${hex}, choose a colour`}
          aria-haspopup="true"
          aria-expanded={open}
          title="Background: choose a colour"
          style={{ background: cssOf(rgba) }}
          onClick={() => {
            setOpen(!open);
          }}
        />
        <span className="insp-hex" aria-hidden="true">
          {hex}
        </span>
        <span className="insp-grow" />
        {!own && <span className="insp-muted">Default</span>}
      </div>
      {own ? (
        <IconButton
          label="Default background"
          icon={<MinusIcon />}
          press={() => {
            set({ background: 0 });
          }}
        />
      ) : (
        <Spacer />
      )}
      {open && (
        <Popover
          anchor={button}
          label="Background colours"
          onClose={() => {
            setOpen(false);
          }}
        >
          {settings.colours.length > 0 && (
            <div role="group" aria-label="The page’s colours" className="insp-swatches">
              {settings.colours.map((colour, index) => (
                <button
                  key={index}
                  type="button"
                  aria-label={`Background ${colour.name}`}
                  aria-pressed={(colour.rgba | 0xff) >>> 0 === rgba}
                  title={`${colour.name} · ${hexOf(colour.rgba).slice(1)}`}
                  style={{ background: cssOf((colour.rgba | 0xff) >>> 0) }}
                  onClick={() => {
                    set({ background: (colour.rgba | 0xff) >>> 0 });
                  }}
                />
              ))}
            </div>
          )}
          <ColourPicker
            name="Background"
            start={rgba}
            opaque
            onApply={(background) => {
              set({ background });
            }}
          />
        </Popover>
      )}
    </div>
  );
}

// A list with one entry replaced, moved or left out
const replaced = <T,>(list: readonly T[], at: number, entry: T): T[] =>
  list.map((held, index) => (index === at ? entry : held));
const without = <T,>(list: readonly T[], at: number): T[] =>
  list.filter((_, index) => index !== at);
const swapped = <T,>(list: readonly T[], a: number, b: number): T[] =>
  list.map((held, index) =>
    index === a ? (list[b] ?? held) : index === b ? (list[a] ?? held) : held,
  );

// "Colour 3": a name no entry has yet
const freeName = (word: string, taken: readonly { name: string }[]): string => {
  let at = taken.length + 1;

  while (taken.some((entry) => entry.name === `${word} ${String(at)}`)) {
    at += 1;
  }

  return `${word} ${String(at)}`;
};

// The entry open in its popover: its place and what the popover opens from
interface Opened {
  at: number;
  anchor: HTMLElement | null;
}

// The page's colours: a swatch each, opening its name, its colour, its place and its removal
function Colours({ settings, set }: PartProps): ReactElement {
  const [opened, setOpened] = useState<Opened | undefined>(undefined);
  const add = useRef<HTMLSpanElement>(null);
  const { colours } = settings;
  const chosen = opened && colours[opened.at];
  const write = (next: PageColour[]): void => {
    set({ colours: next });
  };

  return (
    <Section
      title="Colours"
      actions={
        <span ref={add}>
          <IconButton
            label="Add a colour"
            icon={<PlusIcon />}
            disabled={
              colours.length >= MAX_PAGE_COLOURS
                ? `A page holds ${String(MAX_PAGE_COLOURS)} colours at most`
                : undefined
            }
            press={() => {
              write([...colours, { name: freeName('Colour', colours), rgba: NEW_COLOUR }]);
              setOpened({ at: colours.length, anchor: add.current });
            }}
          />
        </span>
      }
    >
      {colours.length > 0 && (
        <div role="group" aria-label="Page colours" className="insp-swatches">
          {colours.map((colour, index) => (
            <button
              key={index}
              type="button"
              aria-label={`${colour.name}, ${hexOf(colour.rgba).slice(1)}`}
              aria-haspopup="true"
              aria-expanded={opened?.at === index}
              title={`${colour.name} · ${hexOf(colour.rgba).slice(1)}`}
              style={{ background: cssOf(colour.rgba) }}
              onClick={(event) => {
                setOpened(
                  opened?.at === index ? undefined : { at: index, anchor: event.currentTarget },
                );
              }}
            />
          ))}
        </div>
      )}
      <p className="shell-insp-muted">
        Shown first in every colour picker of the page; an agent can set them.
      </p>
      {opened && chosen && (
        <Popover
          key={opened.at}
          anchor={opened.anchor}
          label={`Page colour ${chosen.name}`}
          onClose={() => {
            setOpened(undefined);
          }}
        >
          <EntryHead
            name={chosen.name}
            label="Colour name"
            at={opened.at}
            count={colours.length}
            rename={(name) => {
              write(replaced(colours, opened.at, { ...chosen, name }));
            }}
            move={(to) => {
              write(swapped(colours, opened.at, to));
              setOpened({ ...opened, at: to });
            }}
            remove={() => {
              write(without(colours, opened.at));
              setOpened(undefined);
            }}
          />
          <ColourPicker
            name={chosen.name}
            start={chosen.rgba}
            onApply={(rgba) => {
              if (rgba !== chosen.rgba) {
                write(replaced(colours, opened.at, { ...chosen, rgba }));
              }
            }}
          />
        </Popover>
      )}
    </Section>
  );
}

// The page's text styles: a row each, its name in its face and its values, opening them
function TextStyles({ settings, set }: PartProps): ReactElement {
  const [opened, setOpened] = useState<Opened | undefined>(undefined);
  const add = useRef<HTMLSpanElement>(null);
  const { textStyles } = settings;
  const chosen = opened && textStyles[opened.at];
  const write = (next: PageTextStyle[]): void => {
    set({ textStyles: next });
  };

  return (
    <Section
      title="Text styles"
      actions={
        <span ref={add}>
          <IconButton
            label="Add a text style"
            icon={<PlusIcon />}
            disabled={
              textStyles.length >= MAX_PAGE_STYLES
                ? `A page holds ${String(MAX_PAGE_STYLES)} text styles at most`
                : undefined
            }
            press={() => {
              write([...textStyles, { name: freeName('Style', textStyles), ...NEW_STYLE }]);
              setOpened({ at: textStyles.length, anchor: add.current });
            }}
          />
        </span>
      }
    >
      {textStyles.length > 0 ? (
        <ul className="insp-styles" aria-label="Page text styles">
          {textStyles.map((style, index) => (
            <li key={index}>
              <button
                type="button"
                aria-label={`${style.name}, ${styleNote(style)}`}
                aria-haspopup="true"
                aria-expanded={opened?.at === index}
                onClick={(event) => {
                  setOpened(
                    opened?.at === index ? undefined : { at: index, anchor: event.currentTarget },
                  );
                }}
              >
                <span className="insp-style-name" style={styleFace(style)}>
                  {style.name}
                </span>
                <span className="insp-style-note">{styleNote(style)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="shell-insp-muted">
          Shown in place of Body, H3, H2 and H1 in a text’s style menu.
        </p>
      )}
      {opened && chosen && (
        <Popover
          key={opened.at}
          anchor={opened.anchor}
          label={`Text style ${chosen.name}`}
          onClose={() => {
            setOpened(undefined);
          }}
        >
          <EntryHead
            name={chosen.name}
            label="Style name"
            at={opened.at}
            count={textStyles.length}
            rename={(name) => {
              write(replaced(textStyles, opened.at, { ...chosen, name }));
            }}
            move={(to) => {
              write(swapped(textStyles, opened.at, to));
              setOpened({ ...opened, at: to });
            }}
            remove={() => {
              write(without(textStyles, opened.at));
              setOpened(undefined);
            }}
          />
          <StyleFields
            style={chosen}
            set={(style) => {
              write(replaced(textStyles, opened.at, style));
            }}
          />
        </Popover>
      )}
    </Section>
  );
}

// A text style's four values
function StyleFields({
  style,
  set,
}: {
  style: PageTextStyle;
  set: (style: PageTextStyle) => void;
}): ReactElement {
  const family = fontFamily(style.font);
  const weight = fontWeight(style.font);

  return (
    <>
      <Row>
        <MenuField
          label="Family"
          value={FONT_FAMILIES[family] ?? ''}
          face={<span>{FONT_FAMILIES[family]}</span>}
          entries={FONT_FAMILIES.map((name, index) => ({
            label: name,
            chosen: index === family,
            choose: () => {
              set({ ...style, font: fontOf(index, weight) });
            },
          }))}
        />
        <MenuField
          label="Weight"
          value={WEIGHT_NAMES[weight] ?? ''}
          face={<span>{WEIGHT_NAMES[weight]}</span>}
          entries={WEIGHT_NAMES.map((name, index) => ({
            label: name,
            chosen: index === weight,
            note: String(FONT_WEIGHTS[index]),
            choose: () => {
              set({ ...style, font: fontOf(family, index) });
            },
          }))}
        />
      </Row>
      <Row>
        <NumberField
          label="Style size"
          lead={<ICONS.textSize />}
          value={style.size}
          min={MIN_TEXT_PX}
          max={MAX_TEXT_UNITS}
          set={(size) => {
            // As a text takes it: past 128, a multiple of 4
            set({ ...style, size: heldTextUnits(size) });
          }}
        />
        <NumberField
          label="Style line height"
          lead="↕"
          unit=" %"
          value={style.lineHeight === 0 ? DEFAULT_PERCENT : style.lineHeight}
          min={MIN_LINE_HEIGHT}
          max={MAX_LINE_HEIGHT}
          presets={[
            { label: 'Default', value: DEFAULT_PERCENT },
            { label: '100', value: 100 },
            { label: '120', value: 120 },
            { label: '150', value: 150 },
          ]}
          set={(percent) => {
            set({ ...style, lineHeight: percent === DEFAULT_PERCENT ? 0 : percent });
          }}
        />
      </Row>
    </>
  );
}

// An entry's name, typed, its moves before and after, and its removal
function EntryHead({
  name,
  label,
  at,
  count,
  rename,
  move,
  remove,
}: {
  name: string;
  label: string;
  at: number;
  count: number;
  rename: (name: string) => void;
  move: (to: number) => void;
  remove: () => void;
}): ReactElement {
  const [typed, setTyped] = useState<string | undefined>(undefined);
  const escaped = useRef(false);
  const apply = (): void => {
    const trimmed = (typed ?? '').trim();
    setTyped(undefined);

    if (trimmed !== '' && trimmed !== name) {
      rename(trimmed);
    }
  };

  return (
    <div className="insp-row insp-entry-head">
      <span className="insp-field">
        <input
          type="text"
          aria-label={label}
          maxLength={MAX_SETTING_NAME}
          spellCheck={false}
          value={typed ?? name}
          onFocus={(event) => {
            event.currentTarget.select();
          }}
          onChange={(event) => {
            setTyped(event.target.value);
          }}
          onKeyDown={(event) => {
            event.stopPropagation();

            if (event.key === 'Enter' && typed !== undefined) {
              apply();
            } else if (event.key === 'Escape') {
              escaped.current = true;
              setTyped(undefined);
            }
          }}
          onBlur={() => {
            if (escaped.current) {
              escaped.current = false;
            } else if (typed !== undefined) {
              apply();
            }
          }}
        />
      </span>
      <IconButton
        label="Move earlier"
        icon={<ArrowIcon d="m9.5 4-4 4 4 4" />}
        disabled={at === 0 ? 'It is the first' : undefined}
        press={() => {
          move(at - 1);
        }}
      />
      <IconButton
        label="Move later"
        icon={<ArrowIcon d="m6.5 4 4 4-4 4" />}
        disabled={at === count - 1 ? 'It is the last' : undefined}
        press={() => {
          move(at + 1);
        }}
      />
      <IconButton label="Remove" icon={<MinusIcon />} press={remove} />
    </div>
  );
}

const ArrowIcon = ({ d }: { d: string }): ReactElement => (
  <GridIcon>
    <path d={d} strokeLinejoin="round" />
  </GridIcon>
);
