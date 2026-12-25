// The remarks over the board (docs/specs/one-simple-app.md, items 27 to 29): a pin of one size at any zoom on each
// object or place remarked, and the thread of the one open beside it, or the field of a new one. board/remark-pins.ts
// says which to show and moves them with the board: React draws them again only when what they show changes. Fetched
// with the project's first remark.
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
} from 'react';
import { splitRuns, webAddress } from '@applied/contracts/rich-text';
import { readTarget } from '../../api/links.js';
import type { Remark, RemarkText } from '../../api/remarks.js';
import type { BoardPlay } from '../../board/board-play.js';
import {
  NEW_PIN,
  PIN_PX,
  RemarkPins,
  type RemarksHost,
  type ShownPin,
} from '../../board/remark-pins.js';
import { runNodes } from '../../board/run-field.js';
import { Icon } from '../icons.js';
import { remarkTitle } from './remark-rows.js';
import type { RemarksShown } from './remark-slot.js';
import { RemarkField, type RemarkFieldHandle } from './remark-field.js';
import './remark-layer.css';

const small = (path: string): ReactElement => (
  <Icon size={16} view={16} width={1.4}>
    <path d={path} />
  </Icon>
);

/**
 * RemarkLayer
 *
 * Args:    board: what the engine lends them; play: its Play, which hides them; page: the one shown
 * Returns: the pins in sight and the thread open
 */
export function RemarkLayer(props: RemarksShown): ReactElement | null {
  const { board, play, page } = props;
  const made = useMemo(() => pinsWhileShown(board, play), [board, play]);
  const pins = useSyncExternalStore(made.subscribe, made.get);

  useEffect(() => {
    pins?.turned();
  }, [pins, page]);

  return pins ? <Layer pins={pins} /> : null;
}

// The page's remarks, followed from the time the layer is shown until it goes
function pinsWhileShown(
  board: RemarksHost,
  play: BoardPlay,
): { subscribe: (listener: () => void) => () => void; get: () => RemarkPins | undefined } {
  let pins: RemarkPins | undefined;

  return {
    get: () => pins,
    subscribe: () => {
      const made = new RemarkPins(board, play);
      pins = made;

      return () => {
        made.dispose();
        pins = undefined;
      };
    },
  };
}

function Layer({ pins }: { pins: RemarkPins }): ReactElement {
  const shown = useSyncExternalStore(pins.subscribe, pins.get);
  const [layer, setLayer] = useState<HTMLElement | null>(null);

  return (
    <div className="remark-layer" ref={setLayer}>
      {shown.pins.map((pin) => (
        <Pin key={pin.remark.id} pin={pin} pins={pins} />
      ))}
      {shown.writing && <NewPin pins={pins} />}
      {(shown.open ?? shown.writing) && (
        <Thread key={shown.open?.id ?? 'new'} remark={shown.open} pins={pins} layer={layer} />
      )}
    </div>
  );
}

const PinIcon = (): ReactElement => small('M3 3.5h10v7H7.5L5 13v-2.5H3z');

// Where the remark being written goes
function NewPin({ pins }: { pins: RemarkPins }): ReactElement {
  const attach = useCallback(
    (element: HTMLSpanElement | null) => {
      pins.attach(NEW_PIN, element);
    },
    [pins],
  );

  return (
    <span ref={attach} className="remark-pin" style={{ width: PIN_PX, height: PIN_PX }}>
      <PinIcon />
    </span>
  );
}

function Pin({ pin: { remark, open }, pins }: { pin: ShownPin; pins: RemarkPins }): ReactElement {
  const attach = useCallback(
    (element: HTMLButtonElement | null) => {
      pins.attach(remark.id, element);
    },
    [pins, remark.id],
  );
  // An agent spoke last: its pin says so before it is opened
  const agent = remark.texts.at(-1)?.author ?? '';
  const label = `Remark: ${remarkTitle(remark)}${agent && ` (${agent} answered)`}`;

  return (
    <button
      ref={attach}
      type="button"
      className="remark-pin"
      style={{ width: PIN_PX, height: PIN_PX }}
      aria-label={label}
      aria-expanded={open}
      data-agent={agent ? true : undefined}
      title={label}
      onClick={() => {
        if (open) {
          pins.close();
        } else {
          pins.open(remark.id);
        }
      }}
    >
      <PinIcon />
    </button>
  );
}

// The thread of a remark, or the field alone of a new one
function Thread({
  remark,
  pins,
  layer,
}: {
  remark: Remark | undefined;
  pins: RemarkPins;
  layer: HTMLElement | null;
}): ReactElement {
  const [edited, setEdited] = useState<number>();
  const [written, setWritten] = useState(false);
  const field = useRef<RemarkFieldHandle>(null);
  const section = useRef<HTMLElement | null>(null);
  const attach = useCallback(
    (element: HTMLElement | null) => {
      section.current = element;
      pins.attachThread(element);
    },
    [pins],
  );

  // What fails is said under the board, and what was typed stays
  const tried = (doing: Promise<void>): Promise<boolean> =>
    doing.then(
      () => true,
      () => {
        pins.board.notice('The remark was not saved. Try again.');
        return false;
      },
    );
  const send = async (text: string): Promise<boolean> =>
    tried(edited === undefined ? pins.say(text) : pins.edit(edited, text)).then((done) => {
      if (done) {
        setEdited(undefined);
      }

      return done;
    });
  const sending = useRef(send);

  useEffect(() => {
    sending.current = send;
  });

  // A press elsewhere closes it, and keeps what was typed as Enter would: nothing written is lost
  useEffect(() => {
    const press = (event: PointerEvent): void => {
      if (event.target instanceof Element && event.target.closest('.remark-layer')) {
        return;
      }

      const text = field.current?.text() ?? '';
      void (text === '' ? Promise.resolve(true) : sending.current(text)).then((done) => {
        if (done) {
          pins.close(false);
        }
      });
    };
    window.addEventListener('pointerdown', press, { capture: true });

    return () => {
      window.removeEventListener('pointerdown', press, { capture: true });
    };
  }, [pins]);

  // Its height changed: it is kept whole on the screen
  useEffect(() => {
    pins.attachThread(section.current);
  }, [pins, remark, edited]);

  const being = remark?.texts.find(({ id }) => id === edited);

  return (
    <section
      ref={attach}
      role="dialog"
      aria-label={remark ? 'Remark' : 'New remark'}
      className="remark-thread"
      onKeyDown={(event) => {
        // The board's keys are not for what is typed or pressed here
        event.stopPropagation();

        if (event.key === 'Escape') {
          pins.close();
        }
      }}
    >
      {remark && (
        <div className="remark-texts">
          {remark.texts
            .filter(({ id }) => id !== edited)
            .map((text) => (
              <Said
                key={text.id}
                text={text}
                pins={pins}
                onEdit={() => {
                  setEdited(text.id);
                }}
                onDelete={() => {
                  void tried(pins.remove(text.id));
                }}
              />
            ))}
        </div>
      )}
      <div className="remark-answer">
        <RemarkField
          key={edited ?? 'answer'}
          ref={field}
          board={pins.board}
          host={layer}
          label={being ? 'Edit' : remark ? 'Answer' : 'Remark'}
          value={being?.text ?? ''}
          onSend={send}
          onWritten={setWritten}
          onEscape={() => {
            if (edited === undefined) {
              pins.close();
            } else {
              setEdited(undefined);
            }
          }}
        />
        {written ? (
          <ThreadButton
            label="Send (Enter)"
            press={() => {
              field.current?.send();
            }}
          >
            {small('M8 13V3.5M4 7l4-3.8L12 7')}
          </ThreadButton>
        ) : (
          remark &&
          edited === undefined && (
            <ThreadButton
              label={remark.settled ? 'Open again' : 'Settled'}
              press={() => {
                void tried(pins.settle(remark.id, !remark.settled));
              }}
            >
              {small(
                remark.settled
                  ? 'M3.2 8a4.8 4.8 0 1 0 1.5-3.5M3.2 2.6v2.6h2.6'
                  : 'M3 8.5l3.2 3.2L13 4.8',
              )}
            </ThreadButton>
          )
        )}
      </div>
    </section>
  );
}

// A text of a thread, its links to press; one's own can be written again and deleted
function Said({
  text,
  pins,
  onEdit,
  onDelete,
}: {
  text: RemarkText;
  pins: RemarkPins;
  onEdit: () => void;
  onDelete: () => void;
}): ReactElement {
  const own = text.author === '';
  const words = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    words.current?.replaceChildren(...runNodes(text.text));
  }, [text.text]);

  return (
    <article className="remark-text" title={new Date(text.at).toLocaleString('en-GB')}>
      <div className="remark-author" data-agent={own ? undefined : true}>
        <span>{own ? 'You' : text.author}</span>
        {own && (
          <span className="remark-own">
            <ThreadButton label="Edit" press={onEdit}>
              {small('M3 13l.7-3L10.5 3.2l2.3 2.3L6 12.3zM9 4.7L11.3 7')}
            </ThreadButton>
            <ThreadButton label="Delete" press={onDelete}>
              {small('M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5')}
            </ThreadButton>
          </span>
        )}
      </div>
      <p
        ref={words}
        className="remark-words"
        onClick={(event) => {
          const pieces = [...event.currentTarget.querySelectorAll('.text-linked')];
          const piece = event.target instanceof Element && event.target.closest('.text-linked');

          if (piece) {
            void follow(text.text, pieces.indexOf(piece), pins.board);
          }
        }}
      />
    </article>
  );
}

// Goes where a link of a text leads, by its rank among them
async function follow(text: string, rank: number, board: RemarksHost): Promise<void> {
  const links = splitRuns(text).flatMap((part) =>
    typeof part !== 'string' && part.link ? [{ ...part.link, id: part.id }] : [],
  );
  const link = links[rank];

  if (!link) {
    return;
  }

  if (link.kind === 'web') {
    const url = webAddress(link.url ?? '');

    if (url !== undefined) {
      window.open(url, '_blank', 'noopener,noreferrer');
    }

    return;
  }

  const target = await readTarget(link.kind, link.id).catch(() => undefined);

  if (!target) {
    board.notice('What this leads to was deleted.');
  } else if (target.page === undefined) {
    board.notice('This value is on no page.');
  } else {
    board.go({ ...target, page: target.page });
  }
}

function ThreadButton({
  label,
  press,
  children,
}: {
  label: string;
  press: () => void;
  children: ReactNode;
}): ReactElement {
  return (
    <button
      type="button"
      className="remark-button"
      aria-label={label}
      title={label}
      onMouseDown={(event) => {
        event.preventDefault();
      }}
      onClick={press}
    >
      {children}
    </button>
  );
}
