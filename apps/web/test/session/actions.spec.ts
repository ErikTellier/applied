// The person's actions as a recording keeps them (docs/specs/session-recorder.md, step S1): their kinds, when the
// screen showed them, and what a request or a frame is a part of.
import { Actions, keyKind, type Doing } from '@/session/actions.js';
import type { Span } from '@/session/spans.js';

const REST: Doing = { gesture: undefined, draws: false, panned: false, objects: 0 };

const setup = (): { actions: Actions; kept: Span[]; doing: Doing } => {
  const kept: Span[] = [];
  const doing = { ...REST };
  const actions = new Actions(
    () => doing,
    (span) => kept.push(span),
  );

  return { actions, kept, doing };
};

const key = (name: string, more: object = {}): string | undefined =>
  keyKind(
    { key: name, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...more },
    false,
  );

describe('Actions', () => {
  it('keeps a move from its press to the frame that showed its last event, with the longest wait', () => {
    const { actions, kept, doing } = setup();
    actions.press(100, 0, 0, 'press');
    actions.frame(110);
    doing.gesture = 'move';
    doing.objects = 3;
    actions.move(112, 50, 0);
    // Drawn by the frame of 120, shown as the next one begins, late
    actions.frame(120);
    actions.frame(160);
    actions.release(165);
    doing.gesture = undefined;
    actions.frame(170);
    expect(kept).toEqual([]);
    actions.frame(180);
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({
      name: 'action move',
      start: 100,
      end: 180,
      facts: { kind: { word: 'move' }, objects: { count: 3 }, shown_ms: { ms: 48 } },
    });
  });

  it('names a press by what it does', () => {
    const { actions, kept, doing } = setup();
    let at = 0;
    const press = (on: 'press' | 'slide' | 'turn', moves: boolean, what: Partial<Doing>): void => {
      Object.assign(doing, REST);
      actions.press((at += 100), 0, 0, on);
      Object.assign(doing, what);

      if (moves) {
        actions.move((at += 1), 30, 0);
      }

      actions.release((at += 1));
      actions.frame((at += 1));
      actions.frame((at += 1));
    };
    press('press', false, {});
    press('press', true, { panned: true });
    press('press', true, { draws: true });
    press('press', true, { gesture: 'rect' });
    press('slide', true, {});
    press('turn', true, {});
    expect(kept.map(({ name }) => name)).toEqual([
      'action click',
      'action pan',
      'action draw',
      'action select',
      'action slide',
      'action turn',
    ]);
  });

  it('makes one action of the keys typed in a row, and says nothing of which', () => {
    const { actions, kept } = setup();
    actions.key(0, 'type');
    actions.key(400, 'type');
    actions.key(2_000, 'type');
    actions.finish();
    expect(kept.map(({ start, end }) => [start, end])).toEqual([
      [0, 400],
      [2_000, 2_000],
    ]);
  });

  it('knows a key by its kind alone', () => {
    expect(key('Shift')).toBeUndefined();
    expect(key('Delete')).toBe('delete');
    expect(key('ArrowLeft')).toBe('nudge');
    expect(key('q')).toBe('key');
    expect(key('z', { ctrlKey: true })).toBe('undo');
    expect(key('z', { ctrlKey: true, shiftKey: true })).toBe('redo');
    expect(key('b', { ctrlKey: true })).toBe('shortcut');
  });

  it('is the cause of what follows it for a second, and of the frames it lasted', () => {
    const { actions, kept } = setup();
    expect(actions.cause(0)).toBeUndefined();
    actions.key(100, 'undo');
    actions.frame(110);
    actions.frame(120);
    const id = kept[0]?.id;
    expect(actions.cause(900)?.id).toBe(id);
    expect(actions.cause(2_000)).toBeUndefined();
    expect(actions.during(115, 140)?.id).toBe(id);
    expect(actions.during(130, 140)).toBeUndefined();
  });
});
