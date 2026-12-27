import { describe, it, expect } from 'vitest';
import { scoreBand } from '../src/review/score-band.js';

describe('scoreBand', () => {
  it('returns pass for a high score', () => {
    expect(scoreBand(95)).toBe('pass');
  });
});
