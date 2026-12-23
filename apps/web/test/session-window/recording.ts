// A made-up session for the Session window's tests: the contracts' generator (packages/contracts/test), read as the
// window reads one.
import { readRecording, type Recording } from '@applied/contracts/session-recording';
import {
  makeRecording,
  type Making,
} from '../../../../packages/contracts/test/session-generator.js';

export const recordingOf = (making: Making = {}): Recording =>
  readRecording(makeRecording({ seed: 7, ...making }));
