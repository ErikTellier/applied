// The bars above the drawn screens (docs/specs/one-simple-app.md, C): each its screen's name and Play;
// under the pointer, chosen or playing, also Start again, Full screen, Download and More. The engine says
// which to show and moves them with the board (board/screen-list.ts): React draws a bar again only when
// what it shows changes. On the whole display, two buttons in its corner. Fetched as the board is shown,
// outside the first script.
import {
  useCallback,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import type { FileKind } from '../../board/screen-files.js';
import type { BoardPlay } from '../../board/board-play.js';
import { ScreenList, type ScreenBar, type ScreensHost } from '../../board/screen-list.js';
import { BAR_GAP, BAR_HEIGHT } from '../../board/screens.js';
import { ListMenu, type MenuEntry } from '../list-menu.js';
import {
  DownloadIcon,
  FullIcon,
  LeaveFullIcon,
  MoreIcon,
  PlayIcon,
  RestartIcon,
  StopIcon,
} from './screen-icons.js';
import './screen-bars.css';

// What a screen is downloaded as: its name, the kind said beside it, and the file's
const FILES: readonly (readonly [string, string, FileKind])[] = [
  ['Picture', 'PNG', 'png'],
  ['Picture, twice as sharp', 'PNG 2x', 'png2'],
  ['Page to print', 'PDF', 'pdf'],
  ['Page that plays', 'HTML', 'html'],
  ['Every screen', 'ZIP', 'zip'],
];

interface OpenMenu {
  kind: 'download' | 'more';
  key: string;
  name: string;
  x: number;
  y: number;
}

/**
 * ScreenBars
 *
 * Args:    board: what the engine lends them; play: its Play
 * Returns: the bars of the screens in sight, the menu open on one, and the display's buttons while a
 *          Play has it
 */
export function ScreenBars({
  board,
  play,
}: {
  board: ScreensHost;
  play: BoardPlay;
}): ReactElement | null {
  const list = useMemo(() => listWhileShown(board, play), [board, play]);
  const screens = useSyncExternalStore(list.subscribe, list.get);

  return screens ? <Bars screens={screens} /> : null;
}

// The page's screens, followed from the time the bars are shown until they go
function listWhileShown(
  board: ScreensHost,
  play: BoardPlay,
): { subscribe: () => () => void; get: () => ScreenList | undefined } {
  let screens: ScreenList | undefined;

  return {
    get: () => screens,
    subscribe: () => {
      const made = new ScreenList(board, play);
      screens = made;

      return () => {
        made.dispose();
        screens = undefined;
      };
    },
  };
}

function Bars({ screens }: { screens: ScreenList }): ReactElement {
  const bars = useSyncExternalStore(screens.subscribe, screens.get);
  const play = useSyncExternalStore(screens.play.subscribe, screens.play.get);
  const [menu, setMenu] = useState<OpenMenu>();
  const close = useCallback((): void => {
    setMenu(undefined);
    screens.hold(undefined);

    if (screens.play.get().playing) {
      screens.play.focus();
    } else {
      screens.board.focusBoard();
    }
  }, [screens]);

  const open = (kind: OpenMenu['kind'], bar: ScreenBar, from: HTMLElement): void => {
    const box = (from.closest('[role="toolbar"]') ?? from).getBoundingClientRect();
    screens.hold(bar.key);
    setMenu({ kind, key: bar.key, name: bar.name, x: box.left, y: box.bottom + BAR_GAP });
  };

  return (
    <div className="screen-bars">
      {bars.map((bar) => (
        <Bar key={bar.key} bar={bar} moved={play.moved} screens={screens} open={open} />
      ))}
      {menu && (
        <ListMenu
          x={menu.x}
          y={menu.y}
          label={menu.kind === 'download' ? 'Download' : 'More'}
          entries={
            menu.kind === 'download' ? filesOf(screens, menu, close) : moreOf(screens, menu, close)
          }
          onClose={close}
        />
      )}
      {play.full &&
        createPortal(
          <div role="toolbar" aria-label="Playing" className="screen-full-bar">
            {play.moved && (
              <BarButton
                label="Start again"
                icon={<RestartIcon />}
                press={() => {
                  screens.play.restart();
                }}
              />
            )}
            <BarButton
              label="Leave full screen (Escape)"
              icon={<LeaveFullIcon />}
              press={() => {
                screens.play.setFull(false);
              }}
            />
          </div>,
          play.full,
        )}
    </div>
  );
}

function Bar({
  bar,
  moved,
  screens,
  open,
}: {
  bar: ScreenBar;
  moved: boolean;
  screens: ScreenList;
  open: (kind: OpenMenu['kind'], bar: ScreenBar, from: HTMLElement) => void;
}): ReactElement {
  const { key, name, room, playing } = bar;
  const { play } = screens;
  const attach = useCallback(
    (element: HTMLDivElement | null) => {
      screens.attach(key, element);
    },
    [screens, key],
  );
  const whole = bar.open && room === 'all';

  return (
    <div
      ref={attach}
      role="toolbar"
      aria-label={name}
      className="screen-bar"
      style={{ height: BAR_HEIGHT }}
      data-chosen={bar.chosen || playing || undefined}
    >
      <span className="screen-bar-cover" aria-hidden="true">
        {bar.title}
      </span>
      <span className="screen-bar-name">{name}</span>
      {room !== 'name' &&
        (playing ? (
          <BarButton
            label="Stop (Escape)"
            icon={<StopIcon />}
            press={() => {
              play.stop();
            }}
          />
        ) : (
          <BarButton
            label="Play here (Ctrl+Alt+P)"
            icon={<PlayIcon />}
            press={() => {
              play.start(key);
            }}
          />
        ))}
      {whole && playing && moved && (
        <BarButton
          label="Start again"
          icon={<RestartIcon />}
          press={() => {
            play.restart();
          }}
        />
      )}
      {whole && (
        <>
          <BarButton
            label="Full screen"
            icon={<FullIcon />}
            press={() => {
              play.start(key);
              play.setFull(true);
            }}
          />
          <BarButton
            label="Download"
            icon={<DownloadIcon />}
            menu
            press={(from) => {
              open('download', bar, from);
            }}
          />
          <BarButton
            label="More"
            icon={<MoreIcon />}
            menu
            press={(from) => {
              open('more', bar, from);
            }}
          />
        </>
      )}
    </div>
  );
}

function BarButton({
  label,
  icon,
  menu = false,
  press,
}: {
  label: string;
  icon: ReactNode;
  menu?: boolean;
  press: (from: HTMLElement) => void;
}): ReactElement {
  return (
    <button
      type="button"
      className="screen-bar-button"
      aria-label={label}
      aria-haspopup={menu ? 'menu' : undefined}
      title={label}
      // The keyboard stays where it is: on the board, or on the screen playing
      onMouseDown={(event) => {
        event.preventDefault();
      }}
      onClick={(event) => {
        press(event.currentTarget);
      }}
    >
      {icon}
    </button>
  );
}

// What fails is said, under the board
const tried = (screens: ScreenList, what: string, doing: Promise<unknown>): void => {
  doing.catch(() => {
    screens.board.notice(`${what} did not work. Try again.`);
  });
};

function filesOf(screens: ScreenList, { key, name }: OpenMenu, close: () => void): MenuEntry[] {
  const lost = screens.play.lost(key);
  const missing = [lost.scroll && 'what scrolls', lost.variant && 'what changes when pressed']
    .filter(Boolean)
    .join(' nor ');

  return [
    ...FILES.map(([label, shortcut, kind]): MenuEntry => ({
      kind: 'item',
      label,
      shortcut,
      onPick: () => {
        close();
        tried(
          screens,
          'The download',
          import('../../board/screen-files.js').then(({ download }) =>
            download(screens, { key, name }, kind),
          ),
        );
      },
    })),
    ...(missing === ''
      ? []
      : ([
          {
            kind: 'element',
            key: 'lost',
            element: (
              <p className="screen-menu-note">{`The page that plays does not carry ${missing}.`}</p>
            ),
          },
        ] satisfies MenuEntry[])),
  ];
}

function moreOf(screens: ScreenList, { key }: OpenMenu, close: () => void): MenuEntry[] {
  const { board, play } = screens;
  const id = board.idOf(key);
  const first = id !== undefined && play.currentLinks.startOf(board.page().id) === id;
  const item = (label: string, run: () => void, more: { shortcut?: string } = {}): MenuEntry => ({
    kind: 'item',
    label,
    ...more,
    onPick: () => {
      close();
      run();
    },
  });

  return [
    item('Copy as a picture', () => {
      tried(
        screens,
        'The copy',
        import('../../board/screen-files.js').then(({ copyPicture }) => copyPicture(screens, key)),
      );
    }),
    ...(id === undefined
      ? []
      : [
          item('Copy the link', () => {
            tried(screens, 'The copy', navigator.clipboard.writeText(board.addressOf(id)));
          }),
          item(first ? 'The project no longer starts here' : 'The project starts here', () => {
            play.setFirst(!first, id);
          }),
        ]),
    item(
      'Duplicate',
      () => {
        play.stop();
        board.duplicate(key);
      },
      { shortcut: 'Ctrl+D' },
    ),
  ];
}
