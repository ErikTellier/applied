// The comparison's words (docs/specs/session-recorder.md, item 14): a difference signed, and what changed in a line.
import { compareRecordings } from '@applied/contracts/session-compare';
import { signed, summary } from '@/session-window/compare.js';
import { sidesOf, type Listed } from '@/session-window/recordings.js';
import { recordingOf } from './recording.js';

it('signs a difference, but not what rounds to nothing', () => {
  expect([
    signed(-90, 'time'),
    signed(3, 'count'),
    signed(0.02, 'time'),
    signed(0, 'size'),
  ]).toEqual(['−90 ms', '+3', '0.0 ms', '0 KB']);
});

it('says what a slower write changed, and that the same twice changed nothing', () => {
  const plays = (more: object): ReturnType<typeof recordingOf>[] =>
    [1, 2, 3].map((play) => recordingOf({ play, seed: play, shaking: 0.02, ...more }));
  const { title, about } = summary(compareRecordings(plays({}), plays({ write: 300 })));
  expect(title).toMatch(/^\d+ worse/u);
  expect(about).toMatch(/^Worst loss: .+ to 30\d ms\.$/u);
  expect(summary(compareRecordings(plays({}), plays({}))).title).toBe('Nothing changed');
});

it('puts the plays of a run on one side, and leaves out what is under way', () => {
  const one = (id: string, more: Partial<Listed> = {}): Listed => ({
    id,
    started: '2026-12-23T10:00:00.000Z',
    ended: '2026-12-23T10:01:00.000Z',
    bytes: 1,
    running: false,
    ...more,
  });
  const run = (play: number): Partial<Listed> => ({ journey: { name: 'example', play, run: 'r' } });
  const sides = sidesOf([
    one('e', { running: true }),
    one('d'),
    one('c', run(2)),
    one('b', run(1)),
  ]);
  expect(sides.map(({ ids }) => ids)).toEqual([['d'], ['b', 'c']]);
  expect(sides.map(({ about }) => about)).toEqual(['1:00', '2 plays']);
});
