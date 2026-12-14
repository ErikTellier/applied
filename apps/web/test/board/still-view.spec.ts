// The page's title shown once the view is still (board/still-view.ts): hidden at once by a move,
// shown again STILL_MS after the last one, at once when a page opens, the listeners told only
// when it is shown or hidden.
import { STILL_MS, StillViewStore } from '../../src/board/still-view.js';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

const store = (): { still: StillViewStore; told: () => number } => {
  const still = new StillViewStore(STILL_MS, () => Date.now());
  let count = 0;
  still.subscribe(() => {
    count += 1;
  });
  return { still, told: () => count };
};

test('a move hides the title at once, and it shows again after the view has been still', () => {
  const { still, told } = store();
  expect(still.shown()).toBe(true);

  still.moved();
  expect(still.shown()).toBe(false);
  expect(told()).toBe(1);

  vi.advanceTimersByTime(STILL_MS - 1);
  expect(still.shown()).toBe(false);
  vi.advanceTimersByTime(1);
  expect(still.shown()).toBe(true);
  expect(told()).toBe(2);
});

test('every move puts the showing off, the listeners told only of the two changes', () => {
  const { still, told } = store();

  // A gesture: a move every 16 ms for a second
  for (let time = 0; time < 1000; time += 16) {
    still.moved();
    vi.advanceTimersByTime(16);
  }

  expect(still.shown()).toBe(false);
  vi.advanceTimersByTime(STILL_MS - 100);
  expect(still.shown()).toBe(false);
  vi.advanceTimersByTime(100);
  expect(still.shown()).toBe(true);
  expect(told()).toBe(2);
  expect(vi.getTimerCount()).toBe(0);
});

test('a page opened shows the title at once, and stop clears the timer', () => {
  const { still } = store();
  still.moved();
  still.show();
  expect(still.shown()).toBe(true);
  expect(vi.getTimerCount()).toBe(0);

  still.moved();
  still.stop();
  expect(vi.getTimerCount()).toBe(0);
});
