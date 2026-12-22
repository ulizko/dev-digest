import { readFile, realpath, stat } from 'node:fs/promises';
import { isAbsolute, resolve, sep } from 'node:path';

/** Upper bound for a single file read off a checkout (sources, configs, docs). */
export const MAX_CHECKOUT_FILE_BYTES = 2 * 1024 * 1024;

/**
 * Read a repository-relative file from a clone, or `null` when it can't be
 * read safely. A cloned repo is untrusted input — it can commit a symlink such
 * as `src/config.ts -> ../../../.env` that a plain `readFile(join(clone, rel))`
 * follows straight out of the checkout and into prompts, traces and the index.
 * Here the path must resolve (after symlinks) inside the clone, be a regular
 * file, and be at most `maxBytes`.
 *
 * Returns `null` for every refusal (escape, missing, directory, too big,
 * unreadable) — callers treat "no content" as "skip this file".
 */
export async function readContainedFile(
  cloneRoot: string,
  rel: string,
  opts: { maxBytes?: number } = {},
): Promise<string | null> {
  const maxBytes = opts.maxBytes ?? MAX_CHECKOUT_FILE_BYTES;
  try {
    const file = await containedFile(cloneRoot, rel);
    if (!file || file.size > maxBytes) return null;
    return await readFile(file.real, 'utf8');
  } catch {
    return null;
  }
}

/**
 * Like `readContainedFile`, but never follows a link, not even one that stays
 * inside the clone, and tells a text over `maxChars` apart from a refusal.
 */
export async function readContainedText(
  cloneRoot: string,
  rel: string,
  maxChars: number,
): Promise<{ text: string } | 'too_large' | null> {
  try {
    const file = await containedFile(cloneRoot, rel);
    if (!file || file.real !== resolve(file.realRoot, rel)) return null;
    // A UTF-16 unit takes at most 3 UTF-8 bytes.
    if (file.size > maxChars * 3) return 'too_large';
    const text = await readFile(file.real, 'utf8');
    return text.length > maxChars ? 'too_large' : { text };
  } catch {
    return null;
  }
}

/** A regular file that resolves inside the clone; throws when the path is missing. */
async function containedFile(cloneRoot: string, rel: string) {
  if (!rel || isAbsolute(rel) || rel.includes('\0')) return null;
  const realRoot = await realpath(cloneRoot);
  const real = await realpath(resolve(realRoot, rel));
  if (real === realRoot || !real.startsWith(realRoot.endsWith(sep) ? realRoot : realRoot + sep)) {
    return null;
  }
  const info = await stat(real);
  return info.isFile() ? { realRoot, real, size: info.size } : null;
}
