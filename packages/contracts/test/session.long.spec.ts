// An hour of a session, told in the time the spec gives (docs/specs/session-recorder.md, Performance): a
// screen at 180 Hz, a person who drags for all of it, and late frames throughout.
import { reportOf } from '../src/session.report.js';
import { readFrames, readRecording, type Recording, type Span } from '../src/session.recording.js';
import { frameBlock, STARTED } from './session-generator.js';

const HOUR = 3_600_000;
const FRAME = 1000 / 180;
const DRAGS = 4000;

function anHour(): Recording {
  const rows = Array.from({ length: Math.floor(HOUR / FRAME) }, (_, i) => ({
    at: STARTED + (i + 1) * FRAME,
    interval: i % 150 === 0 ? 40 : FRAME,
    work: 1,
  }));
  const spans = Array.from({ length: DRAGS }, (_, i): Span[] => {
    const id = String(i);
    const start = STARTED + (i * HOUR) / DRAGS;
    const span = (name: string, more: Partial<Span>): Span => ({
      trace: id,
      id: `${name} ${id}`,
      parent: undefined,
      name,
      kind: 1,
      service: 'applied-web',
      start,
      duration: 800,
      attributes: {},
      failed: false,
      ...more,
    });
    return [
      span('action drag', { attributes: { 'applied.shown_ms': 120 } }),
      span('long task', { start: start + 10, duration: 60 }),
      span('POST /v1/changes', { kind: 3, start: start + 800, duration: 30 }),
    ];
  }).flat();

  return {
    ...readRecording({ session: '{"version":1,"machine":{"rate":180}}' }),
    spans,
    frames: readFrames(frameBlock(rows)).frames,
  };
}

it('tells an hour of a busy session in less than 2 s', () => {
  const recording = anHour();
  const began = performance.now();
  const report = reportOf([recording]);
  const took = performance.now() - began;

  expect(report.findings[0]?.name).toContain('late frames during "drag"');
  expect(report.findings[0]?.times.length).toBeGreaterThan(1000);
  expect(took).toBeLessThan(2000);
});
