// The strip of the whole session (docs/specs/session-recorder.md, item 10; design A), always in sight: its frames, the
// findings where they happened, and the part the timeline shows. A press on it goes there.
import { useEffect, useRef, type PointerEvent, type ReactElement } from 'react';
import type { Finding } from '@applied/contracts/session-report';
import { useWidth } from './findings.js';
import type { Lanes } from './lanes.js';
import type { StretchShown } from './stretch.js';
import { STRIP_HEIGHT, paintStrip, sized } from './timeline-paint.js';
import { clock, findingWords } from './words.js';

const FLAG_PX = 25;
// Where a press goes from the whole session, ms round it
const ROUND_MS = 20_000;

/**
 * flagsAt
 *
 * Args:    moments: where each is, px; width
 * Returns: where to draw each number so that none covers another: moved aside as little as it takes, in the
 *          moments' order
 */
export function flagsAt(moments: readonly number[], width: number): number[] {
  const order = moments.map((x, i) => ({ x, i })).sort((a, b) => a.x - b.x);
  const places = moments.map(() => 0);
  let free = 0;

  for (const { x, i } of order) {
    const place = Math.max(free, x);
    places[i] = place;
    free = place + FLAG_PX;
  }

  // Pushed past the end, they are drawn back from it
  let limit = width;

  for (const { i } of [...order].reverse()) {
    const place = Math.min(places[i] ?? 0, limit);
    places[i] = place;
    limit = place - FLAG_PX;
  }

  return places;
}

/**
 * Strip
 *
 * Args:    lanes; findings; chosen: the number of the one shown; stretch: what the timeline shows, followed: whether
 *          it is in sight; onChoose: a number pressed; onGo: the strip pressed
 * Returns: the strip
 */
export function Strip({
  lanes,
  findings,
  chosen,
  stretch,
  followed,
  onChoose,
  onGo,
}: {
  lanes: Lanes;
  findings: readonly Finding[];
  chosen: number | undefined;
  stretch: StretchShown;
  followed: boolean;
  onChoose: (number: number) => void;
  onGo: () => void;
}): ReactElement {
  const canvas = useRef<HTMLCanvasElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const pressed = useRef(false);
  const width = useWidth(canvas);
  const { from, to } = lanes;
  const placeOf = (at: number): number => ((at - from) / (to - from)) * width;

  useEffect(() => {
    const made = canvas.current && width > 0 && sized(canvas.current, width, STRIP_HEIGHT);

    if (made) {
      paintStrip(made.to, lanes, width);
    }
  }, [lanes, width]);

  useEffect(() => {
    const follow = (): void => {
      const { current } = frame;

      if (current) {
        const shown = stretch.value;
        current.style.left = `${String(Math.min(99.5, ((shown.from - from) / (to - from)) * 100))}%`;
        current.style.width = `max(6px, ${String(((shown.to - shown.from) / (to - from)) * 100)}%)`;
      }
    };
    follow();

    return stretch.follow(follow);
  }, [stretch, from, to, followed]);

  const go = (event: PointerEvent<HTMLCanvasElement>): void => {
    const { left } = event.currentTarget.getBoundingClientRect();
    const at = from + ((event.clientX - left) / width) * (to - from);
    const shown = stretch.value.to - stretch.value.from;
    stretch.around(at, shown > (to - from) * 0.6 ? Math.min(ROUND_MS, shown) : shown);
  };
  const places = flagsAt(
    findings.map(({ example }) => placeOf(example.at)),
    width,
  );

  return (
    <div className="strip">
      <div className="strip-room">
        <canvas
          ref={canvas}
          role="img"
          aria-label="Frames of the whole session, as high as each lasted"
          title="The whole session: press to go there"
          onPointerDown={(event) => {
            pressed.current = true;
            event.currentTarget.setPointerCapture(event.pointerId);
            onGo();
            go(event);
          }}
          onPointerMove={(event) => {
            if (pressed.current) {
              go(event);
            }
          }}
          onPointerUp={() => {
            pressed.current = false;
          }}
          onPointerCancel={() => {
            pressed.current = false;
          }}
        />
        {followed && <div ref={frame} className="strip-shown" />}
        {width > 0 &&
          findings.map((finding, i) => {
            const { title, big } = findingWords(finding);
            const label = `${String(finding.number)}: ${title}, ${big}, at ${clock(finding.example.at - from)}`;

            return (
              <button
                key={finding.number}
                type="button"
                className="number flag"
                aria-label={label}
                title={label}
                aria-pressed={finding.number === chosen}
                style={{ left: Number(places[i]) - 10 }}
                onClick={() => {
                  onChoose(finding.number);
                }}
              >
                {finding.number}
              </button>
            );
          })}
      </div>
    </div>
  );
}
