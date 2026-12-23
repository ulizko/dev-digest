import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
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
  const file = await readChecked(cloneRoot, rel, maxBytes);
  return file && file !== 'too_large' ? file.text : null;
}

/**
 * Like `readContainedFile`, but never follows a link, not even one that stays
 * inside the clone, and tells a text over `maxChars` apart from a refusal.
 * NUL becomes U+FFFD, as in CommonMark: Postgres cannot store it.
 */
export async function readContainedText(
  cloneRoot: string,
  rel: string,
  maxChars: number,
): Promise<{ text: string } | 'too_large' | null> {
  // A UTF-16 unit takes at most 3 UTF-8 bytes.
  const file = await readChecked(cloneRoot, rel, maxChars * 3, { followLinks: false });
  if (!file || file === 'too_large') return file;
  if (file.text.length > maxChars) return 'too_large';
  return { text: file.text.replaceAll('\0', '\uFFFD') };
}

/**
 * Opens the file once and checks and reads that same open file, so a resync
 * that replaces the path in between cannot redirect the read.
 */
async function readChecked(
  cloneRoot: string,
  rel: string,
  maxBytes: number,
  { followLinks = true } = {},
): Promise<{ text: string } | 'too_large' | null> {
  if (!rel || isAbsolute(rel) || rel.includes('\0')) return null;
  try {
    const realRoot = await realpath(cloneRoot);
    const real = await realpath(resolve(realRoot, rel));
    if (real === realRoot || !real.startsWith(realRoot.endsWith(sep) ? realRoot : realRoot + sep)) {
      return null;
    }
    if (!followLinks && real !== resolve(realRoot, rel)) return null;

    // O_NONBLOCK: opening a FIFO must not hang.
    const file = await open(real, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const info = await file.stat();
      if (!info.isFile()) return null;
      // O_NOFOLLOW guards the last segment only: a folder may have become a link.
      if ((await realpath(real)) !== real) return null;
      const current = await lstat(real);
      if (current.ino !== info.ino || current.dev !== info.dev) return null;
      if (info.size > maxBytes) return 'too_large';

      const buffer = Buffer.alloc(info.size);
      let length = 0;
      while (length < buffer.length) {
        const { bytesRead } = await file.read(buffer, length, buffer.length - length);
        if (bytesRead === 0) break;
        length += bytesRead;
      }
      return { text: buffer.toString('utf8', 0, length) };
    } finally {
      await file.close();
    }
  } catch {
    return null;
  }
}
