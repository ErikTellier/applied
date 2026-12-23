// @vitest-environment jsdom
// The page's buttons at the board's corner (src/database/corner.ts): nothing offered of what there is
// nothing of, the marks listed with the slips first, a press on one going to it, and Escape closing them.
import { PageCorner, type CornerHost } from '../../src/database/corner.js';

const mark = (text: string, underlined = true) => ({ rule: 'noKey', text, underlined }) as never;

function shown(more: Partial<CornerHost> = {}) {
  const host = {
    marks: () => [],
    go: vi.fn(),
    states: () => ({ planned: 0, remove: 0 }),
    shown: () => undefined,
    show: vi.fn(),
    arrange: vi.fn(() => Promise.resolve()),
    ...more,
  };
  const corner = new PageCorner(host);
  document.body.append(corner.element);
  corner.update();
  const button = (name: RegExp): HTMLButtonElement | undefined =>
    [...corner.element.querySelectorAll('button')].find((one) => name.test(one.title));
  const visible = (one: HTMLElement | undefined): boolean =>
    one !== undefined &&
    one.style.display !== 'none' &&
    one.parentElement?.style.display !== 'none';
  return { corner, host, button, visible };
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('PageCorner', () => {
  it('offers Arrange alone on a page in order, and asks for it once at a time', async () => {
    const { button, visible, host } = shown();
    expect(visible(button(/slip|not said/u))).toBe(false);
    expect(visible(button(/planned/u))).toBe(false);
    const arrange = button(/^Arrange/u);
    arrange?.click();
    arrange?.click();
    expect(host.arrange).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => {
      expect(arrange?.disabled).toBe(false);
    });
  });

  it('lists the slips first, goes to the one pressed, and closes by Escape', () => {
    const marks = [mark('Nothing says what a is for', false), mark('a has no primary key')];
    const { corner, button, host } = shown({ marks: () => marks });
    const opener = button(/^What may be a slip: 1$/u);
    expect(opener?.textContent).toBe('1');
    opener?.click();
    const list = corner.element.querySelector<HTMLElement>('[aria-label="What may be a slip"]');
    expect(list?.hidden).toBe(false);
    const lines = [...(list?.querySelectorAll('button') ?? [])];
    expect(lines.map((line) => line.textContent)).toEqual([
      'a has no primary key',
      'Nothing says what a is for',
    ]);
    lines[0]?.click();
    expect(host.go).toHaveBeenCalledWith(marks[1]);
    opener?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(list?.hidden).toBe(true);
  });

  it('shows one state alone, then all again', () => {
    const now: { state?: 'planned' } = {};
    const { corner, button, visible, host } = shown({
      states: () => ({ planned: 2, remove: 0 }),
      shown: () => now.state,
    });
    expect(visible(button(/planned/u))).toBe(true);
    expect(visible(button(/removed/u))).toBe(false);
    button(/planned/u)?.click();
    expect(host.show).toHaveBeenLastCalledWith('planned');
    now.state = 'planned';
    corner.update();
    expect(button(/planned/u)?.getAttribute('aria-pressed')).toBe('true');
    button(/planned/u)?.click();
    expect(host.show).toHaveBeenLastCalledWith(undefined);
  });
});
