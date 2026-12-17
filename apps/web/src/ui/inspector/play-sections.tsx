// The inspector's rows for Play (docs/specs/variables-and-prefabs.md, step 5), shown for one object
// selected: its Link (what a press on it, or the mouse over it, does, where it leads and how the screen
// comes, or the prefab's variant it changes; a link that leads nowhere says so), whether a frame is its
// page's first screen, how a frame scrolls in Play and from where, and what a child of a frame does
// while it scrolls. They read Play's own state (board-play.ts) through PlayContext, so the inspector's
// panels need not carry it.
import { createContext, useContext, useSyncExternalStore, type ReactElement } from 'react';
import type { ScrollAxes, Stay } from '@applied/contracts/layout-more';
import type { VariantChoice } from '../../api/play.js';
import type { BoardPlay, SelectedLinks } from '../../board/board-play.js';
import {
  DEFAULT_DURATION,
  type Link,
  type PlayAction,
  type PlayEvent,
  type PlayLink,
  type Transition,
} from '../../board/play.js';
import { FlagIcon, LinkIcon } from '../shell/play-icons.js';
import { MenuField, NumberField, Row, Section, Switch, type MenuEntry } from './controls.js';

/** The engine's Play, for the rows; none where there is no board, as in a panel's test. */
export const PlayContext = createContext<BoardPlay | undefined>(undefined);

const nothing = (): (() => void) => () => undefined;
const none = (): undefined => undefined;

// What each action reads in the menu
const ACTION_NAMES: Record<PlayAction | 'none', string> = {
  none: 'None',
  screen: 'Go to a screen',
  overlay: 'Open over',
  close: 'Close',
  back: 'Back',
  variant: 'Change a variant',
  page: 'Open a page',
};

const ACTIONS: readonly (PlayAction | 'none')[] = [
  'none',
  'screen',
  'overlay',
  'close',
  'back',
  'page',
  'variant',
];

const TRANSITION_NAMES: Record<Transition, string> = {
  instant: 'At once',
  fade: 'Fade',
  left: 'Slide from the left',
  right: 'Slide from the right',
  up: 'Slide from the top',
  down: 'Slide from the bottom',
};

const TRANSITIONS: readonly Transition[] = ['instant', 'fade', 'right', 'left', 'down', 'up'];

const SCROLL_NAMES: Record<ScrollAxes | 'none', string> = {
  none: 'No scroll',
  y: 'Up and down',
  x: 'Across',
  xy: 'Both ways',
};

const STAY_NAMES: Record<Stay | 'none', string> = {
  none: 'Scrolls',
  fixed: 'Fixed',
  sticky: 'Sticky',
};

// A link as it is written, from one read
const written = (link: PlayLink | undefined): Link | null =>
  link
    ? {
        action: link.action,
        target: link.target,
        transition: link.transition,
        duration: link.duration,
        variant: link.variant,
      }
    : null;

/**
 * usePlayInUse
 *
 * Returns: how many of Play's settings the object selected has (a link on press, one on hover, the
 *          first screen, a scroll, a stay), for Simplified's last line, which does not show them
 */
export function usePlayInUse(): number {
  const play = useContext(PlayContext);
  const selected = useSyncExternalStore(play?.subscribe ?? nothing, play?.get ?? none)?.selected;

  return selected
    ? [
        selected.press !== undefined,
        selected.hover !== undefined,
        selected.first,
        (selected.scroll ?? 'none') !== 'none',
        (selected.stay ?? 'none') !== 'none',
      ].filter(Boolean).length
    : 0;
}

/**
 * PlaySections
 *
 * Returns: the Link section, then a frame's first screen and scroll, a child's stay; nothing
 *          without Play or without one saved object selected
 */
export function PlaySections(): ReactElement | null {
  const play = useContext(PlayContext);
  const state = useSyncExternalStore(play?.subscribe ?? nothing, play?.get ?? none);
  const selected = state?.selected;

  if (!play || !selected) {
    return null;
  }

  return (
    <>
      {selected.scroll !== undefined && <ScrollRows play={play} selected={selected} />}
      {selected.stay !== undefined && <StayRow play={play} selected={selected} />}
      <Section title="Link" label="Link">
        <LinkRows play={play} selected={selected} event="press" />
        <LinkRows play={play} selected={selected} event="hover" />
        {selected.frame && (
          <Switch
            label="First screen"
            tip="Play starts from this screen when none is selected"
            value={selected.first}
            set={(first) => {
              play.setFirst(first);
            }}
          />
        )}
      </Section>
    </>
  );
}

// An event's rows: its action, its target, how the screen comes
function LinkRows({
  play,
  selected,
  event,
}: {
  play: BoardPlay;
  selected: SelectedLinks;
  event: PlayEvent;
}): ReactElement {
  const link = selected[event];
  const action = link?.action ?? 'none';
  const label = event === 'press' ? 'On press' : 'On hover';
  const set = (next: Partial<Link> | null): void => {
    play.setLink(event, next === null ? null : ({ ...written(link), ...next } as Link));
  };
  // "Change a variant" for what a prefab with variants holds
  const offered = ACTIONS.filter(
    (name) => name !== 'variant' || action === 'variant' || selected.variants.length > 0,
  );
  const actionEntries: MenuEntry[] = offered.map((name) => ({
    label: ACTION_NAMES[name],
    chosen: name === action,
    choose: () => {
      if (name === 'none') {
        set(null);
      } else if (name === 'variant') {
        const variant = firstVariant(selected.variants[0]);

        if (variant && action !== 'variant') {
          play.setLink(event, { action: name, variant });
        }
      } else {
        const needs = name === 'screen' || name === 'overlay' || name === 'page';
        const target = needs ? firstTarget(selected, name, link) : undefined;

        if (!needs || target !== undefined) {
          play.setLink(event, {
            action: name,
            target,
            transition: link?.transition,
            duration: link?.duration,
          });
        }
      }
    },
  }));
  const needsFrame = action === 'screen' || action === 'overlay';
  const leads = needsFrame || action === 'close' || action === 'back';

  return (
    <>
      <Row label={label}>
        <MenuField
          label={label}
          value={ACTION_NAMES[action]}
          face={
            <>
              <span className="insp-lead" aria-hidden="true">
                <LinkIcon />
              </span>
              <span>
                {event === 'press' ? 'Press' : 'Hover'}: {ACTION_NAMES[action]}
              </span>
            </>
          }
          entries={actionEntries}
        />
      </Row>
      {(needsFrame || action === 'page') && link && (
        <Row label={`${label}: target`}>
          <TargetField play={play} selected={selected} link={link} set={set} />
        </Row>
      )}
      {action === 'variant' && link && (
        <VariantRows label={label} choices={selected.variants} link={link} set={set} />
      )}
      {link?.broken === true && (
        <p className="insp-note insp-link-broken" role="status">
          {action === 'variant'
            ? 'No prefab holding it has this variant: Play passes over it.'
            : 'Its target was deleted: Play passes over it.'}
        </p>
      )}
      {leads && link && (
        <Row label={`${label}: transition`}>
          <MenuField
            label="Transition"
            value={TRANSITION_NAMES[link.transition ?? 'instant']}
            face={<span>{TRANSITION_NAMES[link.transition ?? 'instant']}</span>}
            entries={TRANSITIONS.map((transition) => ({
              label: TRANSITION_NAMES[transition],
              chosen: transition === (link.transition ?? 'instant'),
              choose: () => {
                set({ transition });
              },
            }))}
          />
          {(link.transition ?? 'instant') !== 'instant' && (
            <NumberField
              label="Duration"
              lead="ms"
              value={link.duration ?? DEFAULT_DURATION}
              min={0}
              max={5000}
              step={50}
              set={(duration) => {
                set({ duration });
              }}
            />
          )}
        </Row>
      )}
    </>
  );
}

// What a switch does first: the nearest prefab's first property given another of its values
function firstVariant(choice: VariantChoice | undefined): Record<string, string> | undefined {
  const property = choice?.properties[0];
  const value = property?.values.find((one) => one !== property.now) ?? property?.values[0];

  return property && value !== undefined ? { [property.name]: value } : undefined;
}

// The variant a link changes to: the prefab when several hold the object, then a list for each of its
// properties, "As it is" for one the link leaves alone
function VariantRows({
  label,
  choices,
  link,
  set,
}: {
  label: string;
  choices: readonly VariantChoice[];
  link: PlayLink;
  set: (next: Partial<Link>) => void;
}): ReactElement {
  const variant = link.variant ?? {};
  const choice =
    choices.find(({ instance }) => instance === link.instance) ??
    choices.find(({ properties }) => properties.some(({ name }) => name in variant)) ??
    choices[0];

  return (
    <>
      {choice && choices.length > 1 && (
        <Row label={`${label}: prefab`}>
          <MenuField
            label="Prefab"
            value={choice.name}
            face={<span>{choice.name}</span>}
            entries={choices.map((one) => ({
              label: one.name,
              chosen: one === choice,
              choose: () => {
                set({ variant: firstVariant(one) });
              },
            }))}
          />
        </Row>
      )}
      {choice?.properties.map(({ name, values }) => {
        const wanted = variant[name];
        const others = Object.fromEntries(
          Object.entries(variant).filter(
            ([one]) => one !== name && choice.properties.some((property) => property.name === one),
          ),
        );

        return (
          <Row key={name} label={`${label}: ${name}`}>
            <MenuField
              label={name}
              value={wanted ?? 'As it is'}
              face={
                <span>
                  {name}: {wanted ?? 'As it is'}
                </span>
              }
              entries={[
                // A link changes one property at least
                ...(Object.keys(others).length > 0
                  ? [
                      {
                        label: 'As it is',
                        chosen: wanted === undefined,
                        choose: () => {
                          set({ variant: others });
                        },
                      },
                    ]
                  : []),
                ...values.map((value) => ({
                  label: value,
                  chosen: value === wanted,
                  choose: () => {
                    set({ variant: { ...others, [name]: value } });
                  },
                })),
              ]}
            />
          </Row>
        );
      })}
    </>
  );
}

// The frame or page a link leads to, the frames read when the menu opens
function TargetField({
  selected,
  link,
  set,
}: {
  play: BoardPlay;
  selected: SelectedLinks;
  link: PlayLink;
  set: (next: Partial<Link>) => void;
}): ReactElement {
  const page = link.action === 'page';
  const targets = page
    ? selected.pages.map(({ id, title }) => ({ id, name: title }))
    : selected.frames();
  const named = targets.find(({ id }) => id === link.target)?.name;
  const value =
    link.broken === true
      ? 'Deleted'
      : named === undefined || named === ''
        ? `${page ? 'Page' : 'Frame'} ${String(link.target)}`
        : named;

  return (
    <MenuField
      label={page ? 'Page' : 'Screen'}
      value={value}
      face={<span>{value}</span>}
      entries={targets.map(({ id, name }) => ({
        label: name === '' ? `${page ? 'Page' : 'Frame'} ${String(id)}` : name,
        chosen: id === link.target,
        choose: () => {
          set({ target: id });
        },
      }))}
    />
  );
}

// The target a link starts with: the one it has, else the first frame or page
function firstTarget(
  selected: SelectedLinks,
  action: 'screen' | 'overlay' | 'page',
  link: PlayLink | undefined,
): number | undefined {
  if (action === 'page') {
    return link?.action === 'page' ? link.target : selected.pages[0]?.id;
  }

  return link?.action === 'screen' || link?.action === 'overlay'
    ? link.target
    : selected.frames()[0]?.id;
}

// A frame's scroll in Play, and where it starts
function ScrollRows({
  play,
  selected,
}: {
  play: BoardPlay;
  selected: SelectedLinks;
}): ReactElement {
  const scroll = selected.scroll ?? 'none';

  return (
    <Section title="Scroll" label="Scroll">
      <Row label="Scroll">
        <MenuField
          label="Scroll in Play"
          value={SCROLL_NAMES[scroll]}
          face={<span>{SCROLL_NAMES[scroll]}</span>}
          entries={(['none', 'y', 'x', 'xy'] as const).map((axes) => ({
            label: SCROLL_NAMES[axes],
            chosen: axes === scroll,
            choose: () => {
              play.setScroll(axes === 'none' ? null : axes);
            },
          }))}
        />
      </Row>
      {scroll !== 'none' && (
        <Row label="Where the scroll starts">
          {scroll !== 'y' && (
            <NumberField
              label="Scroll starts across"
              lead="X"
              value={selected.scrollX ?? 0}
              min={0}
              max={32000}
              set={(value) => {
                play.setScrollStart('x', value);
              }}
            />
          )}
          {scroll !== 'x' && (
            <NumberField
              label="Scroll starts down"
              lead="Y"
              value={selected.scrollY ?? 0}
              min={0}
              max={32000}
              set={(value) => {
                play.setScrollStart('y', value);
              }}
            />
          )}
        </Row>
      )}
    </Section>
  );
}

// What a child does while its frame scrolls
function StayRow({ play, selected }: { play: BoardPlay; selected: SelectedLinks }): ReactElement {
  const stay = selected.stay ?? 'none';

  return (
    <Section label="While its frame scrolls">
      <Row label="While its frame scrolls">
        <MenuField
          label="While its frame scrolls"
          value={STAY_NAMES[stay]}
          face={
            <>
              <span className="insp-lead" aria-hidden="true">
                <FlagIcon />
              </span>
              <span>{STAY_NAMES[stay]}</span>
            </>
          }
          entries={(['none', 'fixed', 'sticky'] as const).map((name) => ({
            label: STAY_NAMES[name],
            chosen: name === stay,
            choose: () => {
              play.setStay(name === 'none' ? null : name);
            },
          }))}
        />
      </Row>
    </Section>
  );
}
