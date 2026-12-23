import { describe, it, expect, vi } from 'vitest';
import { getEncoding } from 'js-tiktoken';
import { TiktokenTokenizer } from '../src/adapters/tokenizer/index.js';

const exact = (text: string) => getEncoding('cl100k_base').encode(text, [], []).length;

describe('TiktokenTokenizer upper bound', () => {
  it('counts a special token as plain text and stays exact afterwards', () => {
    const tok = new TiktokenTokenizer();
    expect(tok.count('a <|endoftext|> b')).toBeGreaterThan(3);
    const text = 'The quick brown fox jumps over the lazy dog.';
    expect(tok.count(text)).toBe(exact(text));
  });

  it('gives the exact count for ordinary text', () => {
    const text = 'export function add(a: number, b: number) {\n  return a + b;\n}\n'.repeat(20);
    expect(new TiktokenTokenizer().count(text, { upperBound: true })).toBe(exact(text));
  });

  it('counts a 50,000-letter run fast and not under', () => {
    const started = Date.now();
    const n = new TiktokenTokenizer().count('a'.repeat(50_000), { upperBound: true });
    expect(Date.now() - started).toBeLessThan(2000);
    expect(n).toBeGreaterThanOrEqual(50_000);
  });

  it('counts runs over 50 letters by bytes, so many of them stay fast', () => {
    const tok = new TiktokenTokenizer();
    const run = (length: number) => 'Реєстр'.repeat(20).slice(0, length);
    expect(tok.count(run(50), { upperBound: true })).toBe(exact(run(50)));
    expect(tok.count(run(51), { upperBound: true })).toBeGreaterThanOrEqual(Buffer.byteLength(run(51)));
  });

  it('falls back to UTF-8 bytes when the encoder cannot load', async () => {
    vi.resetModules();
    vi.doMock('js-tiktoken', () => ({
      getEncoding: () => {
        throw new Error('no ranks');
      },
    }));
    const { TiktokenTokenizer: Broken } = await import('../src/adapters/tokenizer/index.js');
    const tok = new Broken();
    const text = 'Привіт, світ';
    expect(tok.count(text, { upperBound: true })).toBe(Buffer.byteLength(text));
    expect(tok.count(text)).toBe(Math.ceil(text.length / 4));
    vi.doUnmock('js-tiktoken');
  });
});
