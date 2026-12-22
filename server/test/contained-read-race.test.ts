import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtemp, mkdir, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const race = vi.hoisted(() => ({ swap: undefined as undefined | (() => Promise<void>) }));

vi.mock('node:fs/promises', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...fs,
    realpath: async (path: string) => {
      const real = await fs.realpath(path);
      if (race.swap && real.endsWith('.md')) {
        const swap = race.swap;
        race.swap = undefined;
        await swap();
      }
      return real;
    },
  };
});

import { readContainedFile, readContainedText } from '../src/platform/contained-read.js';

/** A resync can replace a file right after its path was checked. */
describe('contained reads when the checkout changes after the path check', () => {
  let base: string;
  let clone: string;
  const rel = 'docs/a.md';

  beforeEach(async () => {
    base = await mkdtemp(join(tmpdir(), 'dd-race-'));
    clone = join(base, 'clone');
    await mkdir(join(clone, 'docs'), { recursive: true });
    await writeFile(join(clone, rel), 'inside');
    await mkdir(join(base, 'outside'));
    await writeFile(join(base, 'outside', 'a.md'), 'secret');
  });

  afterEach(async () => {
    race.swap = undefined;
    await rm(base, { recursive: true, force: true });
  });

  const swaps: Record<string, () => Promise<void>> = {
    'the file becomes a link out of the clone': async () => {
      await rm(join(clone, rel));
      await symlink(join(base, 'outside', 'a.md'), join(clone, rel));
    },
    'its folder becomes a link out of the clone': async () => {
      await rename(join(clone, 'docs'), join(clone, 'old'));
      await symlink(join(base, 'outside'), join(clone, 'docs'));
    },
  };

  it.each(Object.keys(swaps))('reads nothing when %s', async (name) => {
    race.swap = swaps[name];
    expect(await readContainedFile(clone, rel)).toBeNull();
    expect(race.swap).toBeUndefined();
  });

  it.each(Object.keys(swaps))('readContainedText reads nothing when %s', async (name) => {
    race.swap = swaps[name];
    expect(await readContainedText(clone, rel, 100)).toBeNull();
    expect(race.swap).toBeUndefined();
  });

  it('applies the limit to a file that was replaced by a bigger one', async () => {
    const grow = () => writeFile(join(clone, rel), 'x'.repeat(1000));
    race.swap = grow;
    expect(await readContainedFile(clone, rel, { maxBytes: 10 })).toBeNull();
    race.swap = grow;
    expect(await readContainedText(clone, rel, 10)).toBe('too_large');
  });
});
