/**
 * tokenizer adapter — token counter for the repo-map budget search (T3).
 *
 * The repo-map renderer (pipeline/repo-map.ts) binary-searches the largest set
 * of symbols that fits a token budget; that loop calls `count()` ≤ ~13 times.
 *
 * Default impl: js-tiktoken `cl100k_base` (pure-JS, no natives). The encoder is
 * lazy-initialised (loading the BPE ranks is the heavy part) and any failure
 * falls back to the `ceil(chars / 4)` heuristic — the renderer must never throw.
 *
 * Special tokens count as plain text. `upperBound` is for hard budgets: it never
 * undercounts, at the price of exactness.
 *
 * Swappable in tests via a mock counter (ContainerOverrides.tokenizer).
 */
import { getEncoding, type Tiktoken } from 'js-tiktoken';

export interface Tokenizer {
  count(text: string, opts?: { upperBound?: boolean }): number;
}

/** Runs the BPE merge is quadratic in: one long one, or many shorter ones, would block the process. */
const LONG_RUNS = /\p{L}{51,}|[^\s\p{L}\p{N}]{51,}|\s{51,}/gu;

/** Heuristic fallback used before/instead of a real encoder. */
export function approxTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export class TiktokenTokenizer implements Tokenizer {
  private enc?: Tiktoken;
  private broken = false;

  count(text: string, opts: { upperBound?: boolean } = {}): number {
    const fallback = () => (opts.upperBound ? Buffer.byteLength(text) : approxTokens(text));
    if (this.broken) return fallback();
    try {
      this.enc ??= getEncoding('cl100k_base');
      let runBytes = 0;
      const rest = opts.upperBound
        ? text.replace(LONG_RUNS, (run) => {
            runBytes += Buffer.byteLength(run);
            return '\n';
          })
        : text;
      return this.enc.encode(rest, [], []).length + runBytes;
    } catch {
      // BPE load failed once — don't retry per call; stick to the heuristic.
      this.broken = true;
      return fallback();
    }
  }
}
