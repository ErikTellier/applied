// Two versions compared (docs/specs/session-recorder.md, item 8 and acceptance criterion 2): the same against
// itself, noise made up, and a real fifth more, each drawn many times to know how often the answer is wrong.
import { chanceOf, compareRecordings, type Change } from '../src/session.compare.js';
import { readRecording, type Recording } from '../src/session.recording.js';
import { makeRecording, type Making } from './session-generator.js';

const run = (seed: number, making: Making = {}, plays = 3): Recording[] =>
  Array.from({ length: plays }, (_, i) =>
    readRecording(makeRecording({ seed: seed * 10 + i, play: i + 1, ...making })),
  );
const changed = (changes: Change[]): string[] =>
  changes
    .filter(({ verdict }) => verdict !== 'same')
    .map(({ name, verdict }) => `${verdict} ${name}`);

// How many draws are made of each: enough to tell 5 % from 15
const DRAWS = 60;

describe('compareRecordings', () => {
  it('says that nothing changed when a run is compared with itself', () => {
    const plays = run(1, { wavering: 0.05, shaking: 0.2, texts: 50 });
    const { changes, changed: any, steps, machine } = compareRecordings(plays, plays);

    expect(any).toBe(false);
    expect(changes.length).toBeGreaterThan(20);
    expect(changes.every(({ verdict, ratio }) => verdict === 'same' && ratio === 0)).toBe(true);
    expect(steps).toEqual({ before: 60, after: 60 });
    expect(machine).toEqual([]);

    const [one] = plays;
    expect(one && compareRecordings([one], [one])).toMatchObject({ changed: false, guessed: true });
  });

  it('takes noise for a change less than once in ten runs, however much it wavers', () => {
    for (const wavering of [0.02, 0.05, 0.1]) {
      const noise = { wavering, shaking: 0.2 };
      let wrong = 0;

      for (let draw = 1; draw <= DRAWS; draw++) {
        const { changed: any } = compareRecordings(run(draw, noise), run(draw + 5000, noise));
        wrong += any ? 1 : 0;
      }

      expect(wrong / DRAWS, `with ${String(wavering * 100)} % from a play to another`).toBeLessThan(
        0.1,
      );
    }
  }, 60_000);

  it('sees a real fifth more nine times in ten, when the plays are within 2 % of one another', () => {
    const noise = { wavering: 0.02, shaking: 0.1 };
    let seen = 0;
    let gains = 0;

    for (let draw = 1; draw <= DRAWS; draw++) {
      const { changes } = compareRecordings(
        run(draw, noise),
        run(draw + 5000, { ...noise, slower: { 'db write': 1.2 } }),
      );
      const write = changes.find(({ name }) => name.startsWith('db write of POST'));
      seen += write?.verdict === 'worse' ? 1 : 0;
      gains += write?.verdict === 'better' ? 1 : 0;
    }

    expect(seen / DRAWS).toBeGreaterThan(0.9);
    expect(gains).toBe(0);
  }, 60_000);

  it('names what is better and what is worse, the largest first', () => {
    const noise = { wavering: 0.02, shaking: 0.05 };
    const { changes } = compareRecordings(
      run(1, { ...noise, texts: 50 }),
      run(2, { ...noise, write: 200 }),
    );

    expect(changed(changes)).toEqual([
      'worse db write of POST /v1/changes, in the server',
      'worse POST /v1/changes, in the server',
      'worse POST /v1/changes',
      'better time lost: late frames during "type": laying out the texts',
      'better action type',
      'better late frames',
    ]);
  });

  it('tells only what is large with one play on each side', () => {
    const verdicts = (ratio: number): string[] => {
      const slower = { 'db read': ratio };
      const { changes } = compareRecordings(run(1, {}, 1), run(2, { slower }, 1));
      return changed(changes);
    };
    expect(verdicts(1.3)).toEqual([]);
    expect(verdicts(4)).toContain('worse db read of GET /v1/pages/{id}, in the server');
  });

  it('tells what is new and what is gone, but calls it neither better nor worse', () => {
    const without = (recording: Recording, name: string): Recording => ({
      ...recording,
      spans: recording.spans.filter((span) => span.name !== name),
    });
    const plays = run(1);
    const less = plays.map((play) => without(play, 'bake chunks'));
    const names = (changes: Change[]): string[] =>
      changed(changes).filter((one) => /^(new|gone)/u.test(one));

    const gone = compareRecordings(plays, less);
    expect(names(gone.changes)).toEqual(['gone bake chunks, in the server']);
    expect(names(compareRecordings(less, plays).changes)).toEqual([
      'new bake chunks, in the server',
    ]);
    // Missing from one play of three, nothing can be said of its time
    const [first, ...others] = less;
    const some = compareRecordings(less, [
      ...(first ? [first] : []),
      ...plays.slice(0, 1),
      ...others,
    ]);
    expect(names(some.changes)).toEqual([]);
  });

  it('says what of the machine, and of the journey, is not the same', () => {
    const elsewhere = run(1, { seconds: 30 }).map((play) => ({
      ...play,
      info: { ...play.info, machine: { ...play.info.machine, gpu: 'another', rate: 144 } },
    }));
    expect(compareRecordings(run(1), elsewhere)).toMatchObject({
      machine: ['gpu', 'rate'],
      steps: { before: 60, after: 30 },
    });
  });
});

describe('chanceOf', () => {
  it("is Student's distribution, both ways", () => {
    // The usual table: 5 % and 1 %, for 4, 8 and 10 degrees of freedom
    expect(chanceOf(2.776, 4)).toBeCloseTo(0.05, 4);
    expect(chanceOf(-2.306, 8)).toBeCloseTo(0.05, 4);
    expect(chanceOf(3.169, 10)).toBeCloseTo(0.01, 4);
    expect(chanceOf(0, 8)).toBe(1);
  });
});
