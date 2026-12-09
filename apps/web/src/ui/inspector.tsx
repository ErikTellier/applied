// The inspector (docs/specs/inspector.md, Key functionality 1 to 8): the design's card at the
// window's top right, while bricks are selected. Its head names them; its sections set their
// fill, border and text size, a value pressed only when every brick has it; its actions duplicate
// and delete them. The controls the bricks cannot store yet are shown disabled. Each group of
// buttons is one Tab stop, the arrows moving within it (a roving tab index); Escape gives the
// keyboard back to the board.
import { useState, type KeyboardEvent, type ReactElement, type ReactNode } from 'react';
import { ARROW_THICK, ARROW_THIN } from '@applied/contracts/arrow';
import { BORDER_NONE, BORDER_THICK, BORDER_THIN } from '@applied/contracts/brick';
import type { InspectorProperty } from '../board/inspector-edits.js';
import type {
  ArrowInspectorState,
  Common,
  InspectorState,
  ShownInspector,
} from '../board/inspector-state.js';
import { DeleteIcon, DuplicateIcon, MoreIcon, OrderIcon } from './icons.js';
import { SOON } from './tool-bar.js';

/** The fills, in BRICK_FILLS' order: their names, colours and borders (the design's). */
export const FILLS = [
  { name: 'blanc', color: '#FFFFFF', border: '#D5D9DF' },
  { name: 'gris', color: '#ECEEF1', border: '#CDD1D7' },
  { name: 'bleu', color: '#DCE8FF', border: '#B6C9EE' },
  { name: 'vert', color: '#DDF3E4', border: '#B8DCC4' },
  { name: 'jaune', color: '#FFF1C2', border: '#E8D48F' },
  { name: 'orange', color: '#FFE6D1', border: '#F0C9A4' },
  { name: 'rose', color: '#FDE0E6', border: '#EDBCC7' },
  { name: 'violet', color: '#ECE3FF', border: '#CEBFF0' },
] as const;

/** The border colours of the design: ardoise, BRICK_BORDER_COLOR, the only one stored yet. */
export const BORDER_COLORS = [
  { name: 'ardoise', color: '#3B4250' },
  { name: 'bleu', color: '#2563EB' },
  { name: 'vert', color: '#16A34A' },
  { name: 'orange', color: '#EA580C' },
  { name: 'rouge', color: '#DC2626' },
  { name: 'violet', color: '#7C3AED' },
] as const;

// A button of a group: its name, its text or its look, whether pressed, what it does (none: to
// come, disabled)
interface ButtonSpec {
  label: string;
  text?: string;
  color?: string;
  border?: string;
  pressed?: boolean;
  press?: (() => void) | undefined;
}

// A group's name, saying when the bricks differ
const named = (label: string, value: Common<unknown>): string =>
  value === 'mixed' ? `${label} (plusieurs)` : label;

// The buttons of one group: one Tab stop (the pressed one, else the first), the arrows, Home and
// End moving among them
function ButtonGroup({
  label,
  kind,
  buttons,
}: {
  label: string;
  kind: 'swatches' | 'rounds' | 'segments';
  buttons: ButtonSpec[];
}): ReactElement {
  const [focused, setFocused] = useState<number | undefined>(undefined);
  const stop =
    focused ??
    Math.max(
      0,
      buttons.findIndex((button) => button.pressed),
    );
  const count = buttons.length;

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const step =
      event.key === 'ArrowRight' || event.key === 'ArrowDown'
        ? 1
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
          ? -1
          : 0;
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? count - 1
          : step === 0
            ? undefined
            : (stop + step + count) % count;

    if (next === undefined) {
      return;
    }

    event.preventDefault();
    setFocused(next);
    event.currentTarget.querySelectorAll('button')[next]?.focus();
  };

  return (
    <div role="group" aria-label={label} className={`inspector-${kind}`} onKeyDown={onKeyDown}>
      {buttons.map((button, i) => (
        <button
          key={button.label}
          type="button"
          aria-label={button.text === undefined ? button.label : undefined}
          aria-pressed={button.press === undefined ? undefined : (button.pressed ?? false)}
          aria-disabled={button.press === undefined ? true : undefined}
          title={button.press === undefined ? SOON : button.label}
          tabIndex={i === stop ? 0 : -1}
          style={
            button.color === undefined
              ? undefined
              : kind === 'rounds'
                ? { borderColor: button.color }
                : { background: button.color, borderColor: button.border }
          }
          onFocus={() => {
            setFocused(i);
          }}
          onClick={button.press}
        >
          {button.text}
        </button>
      ))}
    </div>
  );
}

// A section of the card: its title, its controls
function Section({
  title,
  label = title,
  children,
}: {
  title: string;
  label?: string;
  children: ReactNode;
}): ReactElement {
  return (
    <section role="group" aria-label={label} className="inspector-section">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

// A 34 px icon button of the card (none: to come, disabled)
function IconButton({
  label,
  icon,
  press,
  danger = false,
}: {
  label: string;
  icon: ReactElement;
  press?: (() => void) | undefined;
  danger?: boolean;
}): ReactElement {
  return (
    <button
      type="button"
      className={danger ? 'inspector-icon inspector-danger' : 'inspector-icon'}
      aria-label={label}
      aria-disabled={press === undefined ? true : undefined}
      title={press === undefined ? SOON : label}
      onClick={press}
    >
      {icon}
    </button>
  );
}

/**
 * Inspector
 *
 * Args:
 *   - state:  what the bricks selected have
 *   - onEdit: called with the property pressed and its value
 *   - onDuplicate, onDelete: the actions pressed
 *   - onDone: Escape pressed, the keyboard to give back to the board
 *
 * Returns: the card
 */
export function Inspector({
  state,
  onEdit,
  onDuplicate,
  onDelete,
  onDone,
}: {
  state: ShownInspector;
  onEdit: (property: InspectorProperty, value: number | boolean) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onDone: () => void;
}): ReactElement {
  const set = (property: InspectorProperty, value: number | boolean) => () => {
    onEdit(property, value);
  };

  return (
    <aside
      aria-label="Inspecteur"
      className="inspector"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onDone();
        }
      }}
      // A press keeps the keyboard where it is: an open text stays open
      onMouseDown={(event) => {
        event.preventDefault();
      }}
    >
      {'kind' in state ? (
        <ArrowSections state={state} set={set} />
      ) : (
        <BrickSections state={state} set={set} />
      )}

      <div aria-hidden="true" className="inspector-line" />
      <div className="inspector-actions">
        <IconButton label="Dupliquer (Ctrl+D)" icon={<DuplicateIcon />} press={onDuplicate} />
        <IconButton label="Ordre" icon={<OrderIcon />} />
        <IconButton label="Supprimer (Suppr)" icon={<DeleteIcon />} press={onDelete} danger />
      </div>
    </aside>
  );
}

// What a press of the card sets
type Setter = (property: InspectorProperty, value: number | boolean) => () => void;

// The card's head: a name, the kind below
function Head({
  name,
  kind,
  untitled = false,
}: {
  name: string;
  kind: string;
  untitled?: boolean;
}): ReactElement {
  return (
    <div className="inspector-head">
      <div className="inspector-name">
        <h2 className={untitled ? 'inspector-untitled' : undefined} title={name}>
          {name}
        </h2>
        <span>{kind}</span>
      </div>
      <IconButton label="Plus d'actions" icon={<MoreIcon />} />
    </div>
  );
}

// The arrows' sections (docs/specs/arrows.md, Key functionality 10): Trait and Extrémités
function ArrowSections({ state, set }: { state: ArrowInspectorState; set: Setter }): ReactElement {
  const noun = state.lines ? 'ligne' : 'flèche';
  const name =
    state.count === 1 ? (state.lines ? 'Ligne' : 'Flèche') : `${String(state.count)} ${noun}s`;
  const choices = (
    label: string,
    value: Common<number | boolean>,
    property: InspectorProperty,
    options: { label: string; value: number | boolean }[],
  ): ReactElement => (
    <ButtonGroup
      label={named(label, value)}
      kind="segments"
      buttons={options.map((option) => ({
        label: option.label,
        text: option.label,
        pressed: value === option.value,
        press: set(property, option.value),
      }))}
    />
  );
  const heads = [
    { label: 'Aucune', value: false },
    { label: 'Flèche', value: true },
  ];

  return (
    <>
      <Head name={name} kind={state.lines ? 'Ligne coudée' : 'Flèche coudée'} />
      <Section title="Trait">
        {choices('Épaisseur du trait', state.width, 'arrowWidth', [
          { label: 'Fin', value: ARROW_THIN },
          { label: 'Épais', value: ARROW_THICK },
        ])}
        {choices('Style du trait', state.dashed, 'arrowDashed', [
          { label: 'Plein', value: false },
          { label: 'Pointillé', value: true },
        ])}
      </Section>
      <Section title="Extrémités">
        {/* Each end's row named before its buttons */}
        <div className="inspector-labelled">
          <span aria-hidden="true">Début</span>
          {choices('Début', state.start, 'startHead', heads)}
        </div>
        <div className="inspector-labelled">
          <span aria-hidden="true">Fin</span>
          {choices('Fin', state.end, 'endHead', heads)}
        </div>
        {/* A route shaped by hand given back to the router (docs/specs/arrow-shaping.md) */}
        {state.shaped && (
          <button type="button" className="inspector-wide" onClick={set('autoRoute', true)}>
            Tracé automatique
          </button>
        )}
      </Section>
    </>
  );
}

// The bricks' sections (docs/specs/inspector.md): Remplissage, Bordure, Texte
function BrickSections({ state, set }: { state: InspectorState; set: Setter }): ReactElement {
  const name =
    state.name === undefined ? `${String(state.count)} briques` : state.name || 'Sans texte';

  return (
    <>
      <Head name={name} kind="Rectangle" untitled={state.name === ''} />

      <Section title="Remplissage" label={named('Remplissage', state.fill)}>
        <ButtonGroup
          label="Couleurs de remplissage"
          kind="swatches"
          buttons={FILLS.map((fill, index) => ({
            label: `Remplissage ${fill.name}`,
            color: fill.color,
            border: fill.border,
            pressed: state.fill === index,
            press: set('fill', index),
          }))}
        />
      </Section>

      <Section title="Bordure">
        <ButtonGroup
          label="Couleur de bordure"
          kind="rounds"
          buttons={BORDER_COLORS.map((border, index) => ({
            label: `Bordure ${border.name}`,
            color: border.color,
            pressed: index === 0 && state.border !== BORDER_NONE && state.border !== 'mixed',
            press: index === 0 ? () => undefined : undefined,
          }))}
        />
        <ButtonGroup
          label={named('Épaisseur de bordure', state.border)}
          kind="segments"
          buttons={[
            { label: 'Aucune', value: BORDER_NONE },
            { label: 'Fine', value: BORDER_THIN },
            { label: 'Moyenne', value: undefined },
            { label: 'Épaisse', value: BORDER_THICK },
          ].map(({ label, value }) => ({
            label,
            text: label,
            pressed: value !== undefined && state.border === value,
            press: value === undefined ? undefined : set('border', value),
          }))}
        />
        <ButtonGroup
          label={named('Style de bordure', state.dashed)}
          kind="segments"
          buttons={[
            { label: 'Continue', value: false },
            { label: 'Tirets', value: true },
            { label: 'Points', value: undefined },
          ].map(({ label, value }) => ({
            label,
            text: label,
            pressed: value !== undefined && state.dashed === value,
            press: value === undefined ? undefined : set('dashed', value),
          }))}
        />
      </Section>

      <Section title="Texte">
        <ButtonGroup
          label={named('Taille du texte', state.textSize)}
          kind="segments"
          buttons={['S', 'M', 'L', 'XL'].map((label, index) => ({
            label,
            text: label,
            pressed: state.textSize === index,
            press: set('textSize', index),
          }))}
        />
        <ButtonGroup
          label="Alignement du texte"
          kind="segments"
          buttons={['Gauche', 'Centre', 'Droite'].map((label) => ({
            label,
            text: label,
            pressed: label === 'Centre',
            press: label === 'Centre' ? () => undefined : undefined,
          }))}
        />
      </Section>
    </>
  );
}
