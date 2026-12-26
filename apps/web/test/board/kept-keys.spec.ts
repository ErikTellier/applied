// The keys kept from the board while a field is on its way (docs/specs/one-simple-app.md, items 27 to 29): what lands in
// the field and in which order, and each way the board has its keys again.
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepKeys } from '../../src/board/kept-keys.js';

const board = vi.fn();
const press = (key: string, init: KeyboardEventInit = {}): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  document.body.dispatchEvent(event);
  return event;
};
const field = (tag: 'input' | 'textarea', name: string): HTMLInputElement | HTMLTextAreaElement => {
  const made = document.createElement(tag);
  made.className = name;
  document.body.append(made);
  return made;
};

let stop: () => void;
const gaveUp = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  board.mockClear();
  gaveUp.mockClear();
  document.body.addEventListener('keydown', board);
  stop = keepKeys('.awaited', gaveUp);
});

afterEach(() => {
  stop();
  document.body.removeEventListener('keydown', board);
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe('keepKeys', () => {
  it('writes what was typed in the field, in its order, and lets go of the keys', () => {
    ['Delete', 'a', 'x', 'Backspace', 'Enter', 'b'].forEach((key) => press(key));
    press('d', { ctrlKey: true });
    const made = field('textarea', 'awaited');
    made.focus();
    press('c');
    vi.runAllTimers();
    expect(made.value).toBe('a\nbc');
    expect(board).not.toHaveBeenCalled();
    press('d');
    expect(board).toHaveBeenCalledOnce();
    expect(gaveUp).not.toHaveBeenCalled();
  });

  it('leaves a key pressed in the field to it, what was kept written first', () => {
    const made = field('textarea', 'awaited');
    const own = vi.fn(() => made.value);
    made.addEventListener('keydown', own);
    ['a', 'Enter', 'b'].forEach((key) => press(key));
    made.focus();
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    made.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(false);
    expect(own).toHaveReturnedWith('a\nb');
    // Once, whatever comes later
    vi.runAllTimers();
    expect(made.value).toBe('a\nb');

    stop = keepKeys('.awaited', gaveUp);
    press('c');
    made.blur();
    made.focus();
    made.dispatchEvent(new Event('paste', { bubbles: true, cancelable: true }));
    expect(made.value).toBe('a\nbc');
  });

  it('keeps the keys from a field of the same kind left for the one waited for', () => {
    stop();
    const was = field('input', 'awaited');
    was.focus();
    stop = keepKeys('.awaited', gaveUp);
    was.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    expect(was.value).toBe('');
    const made = field('input', 'awaited');
    made.focus();
    made.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', bubbles: true }));
    expect(made.value).toBe('a');
  });

  it('writes in the field made again, not in the one it replaces', () => {
    press('a');
    const first = field('input', 'awaited');
    first.focus();
    first.remove();
    const made = field('input', 'awaited');
    made.focus();
    vi.runAllTimers();
    expect(made.value).toBe('a');
  });

  it('gives up on Escape, and after ten seconds', () => {
    press('Escape');
    expect(gaveUp).toHaveBeenCalledOnce();
    press('a');
    expect(board).toHaveBeenCalledOnce();

    stop = keepKeys('.awaited', gaveUp);
    vi.advanceTimersByTime(10_000);
    expect(gaveUp).toHaveBeenCalledTimes(2);
    press('b');
    expect(board).toHaveBeenCalledTimes(2);
  });

  it('leaves the keys to another field that took the keyboard', () => {
    press('a');
    const other = field('input', 'other');
    other.focus();
    press('b');
    vi.runAllTimers();
    expect(board).toHaveBeenCalledOnce();
    expect(other.value).toBe('');
  });

  it('keeps the browser its own keys', () => {
    expect(press('F5').defaultPrevented).toBe(false);
    expect(press('v', { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(press('Tab').defaultPrevented).toBe(true);
    expect(board).not.toHaveBeenCalled();
  });
});
