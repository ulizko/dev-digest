/** Traffic-light band for a review score, used by the PR list badge. */
export type ScoreBand = 'pass' | 'warn' | 'fail';

export const PASS_AT = 80;
export const WARN_AT = 50;

export function scoreBand(score: number): ScoreBand {
  if (!Number.isFinite(score) || score < 0 || score > 100) {
    throw new RangeError(`score must be within 0..100, got ${score}`);
  }
  if (score >= PASS_AT) return 'pass';
  if (score >= WARN_AT) return 'warn';
  return 'fail';
}
