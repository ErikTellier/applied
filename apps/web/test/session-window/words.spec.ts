// The Session window's words (docs/specs/session-recorder.md, items 9 to 14): times, moments and sizes as they are
// read, the findings of a session with faults put in, and where the strip draws their numbers.
import { reportOf } from '@applied/contracts/session-report';
import { clock, duration, findingWords, shortRoute, size } from '@/session-window/words.js';
import { flagsAt } from '@/session-window/strip.js';
import { ticks } from '@/session-window/timeline-paint.js';
import { elapsed } from '@/session/dot.js';
import { recordingOf } from './recording.js';

describe('the words', () => {
  it('says a duration at a glance', () => {
    expect([0, 0.31, 9.96, 38.4, 999.4, 999.7, 1_840, 59_990, 125_000].map(duration)).toEqual([
      '0 ms',
      '0.3 ms',
      '10 ms',
      '38 ms',
      '999 ms',
      '1.00 s',
      '1.84 s',
      '59.99 s',
      '2 min 5 s',
    ]);
  });

  it('says a moment, to a fraction when asked', () => {
    expect(clock(271_206)).toBe('4:31');
    expect(clock(271_206, 3)).toBe('4:31.206');
    expect(clock(59_999, 1)).toBe('1:00.0');
    expect(clock(3_729_000)).toBe('1:02:09');
    expect([elapsed(192_900), elapsed(3_729_000), elapsed(-4)]).toEqual([
      '3:12',
      '1:02:09',
      '0:00',
    ]);
  });

  it('says a size, a route', () => {
    expect([size(41_000), size(1.5 * 2 ** 20), size(486 * 2 ** 20)]).toEqual([
      '41 KB',
      '1.5 MB',
      '486 MB',
    ]);
    expect(shortRoute('POST /v1/board/{version}/changes')).toBe('POST …/changes');
    expect(shortRoute('db write')).toBe('db write');
  });

  it('says each finding of a session with a fault put in, the cause with it', () => {
    const { findings } = reportOf([recordingOf({ texts: 40, write: 300 })]);
    const said = findings.map(findingWords);
    const texts = said.find(({ title }) => title.includes('typing'));
    const write = said.find(({ title }) => title.includes('write was slow'));
    expect(texts).toMatchObject({ felt: true });
    expect(texts?.why).toMatch(/text/iu);
    expect(texts?.big).toMatch(/^\d+ (frames|ms)$/u);
    expect(write).toMatchObject({ felt: false });
    expect(write?.why).toMatch(/^\d+ ms /u);
    // Every one has a title, a cause and a figure
    expect(said.every(({ title, why, big }) => title !== '' && why !== '' && big !== '')).toBe(
      true,
    );
  });
});

describe('the strip', () => {
  it('moves aside the numbers that would cover one another, none past the end', () => {
    expect(flagsAt([100, 300], 500)).toEqual([100, 300]);
    expect(flagsAt([104, 100, 101], 500)).toEqual([150, 100, 125]);
    const last = flagsAt([499, 498, 500], 500);
    expect(Math.max(...last)).toBeLessThanOrEqual(500);
    const sorted = [...last].sort((a, b) => a - b);
    expect(Number(sorted[1]) - Number(sorted[0])).toBeGreaterThanOrEqual(25);
  });

  it('writes the moments apart enough to be read', () => {
    const found = ticks({ from: 0, to: 3_600_000 }, 1_000);
    expect(found.length).toBeGreaterThan(3);
    expect(found.slice(1).every(({ x }, i) => x - Number(found[i]?.x) >= 78)).toBe(true);
    expect(ticks({ from: 1_000, to: 1_040 }, 1_000)[0]?.text).toBe('0:01.000');
  });
});
