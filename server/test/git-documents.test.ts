import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, mkdir, writeFile, readFile, rename, symlink, lstat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { SimpleGitClient } from '../src/adapters/git/simple-git.js';

/** Records the subcommand of every `git.raw` call the adapter makes. */
const gitCalls = vi.hoisted(() => [] as string[]);
vi.mock('simple-git', async (importOriginal) => {
  const actual = await importOriginal<typeof import('simple-git')>();
  return {
    ...actual,
    simpleGit: (options: Parameters<typeof actual.simpleGit>[0]) => {
      const git = actual.simpleGit(options);
      const raw = git.raw.bind(git);
      git.raw = ((args: string[]) => {
        gitCalls.push(args[0]!);
        return raw(args);
      }) as typeof git.raw;
      return git;
    },
  };
});

const run = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();

async function commit(repo: string, files: Record<string, string>): Promise<string> {
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(repo, path)), { recursive: true });
    await writeFile(join(repo, path), text);
  }
  run(repo, 'add', '-A');
  run(repo, 'commit', '-q', '-m', 'change');
  return run(repo, 'rev-parse', 'HEAD');
}

let work: string;
let cloneDir: string;
let n = 0;

beforeAll(async () => {
  work = await mkdtemp(join(tmpdir(), 'dd-git-documents-'));
  cloneDir = join(work, 'clones');
});

afterAll(async () => {
  await rm(work, { recursive: true, force: true });
});

async function upstreamWith(branch: string): Promise<string> {
  const dir = join(work, `upstream-${++n}`);
  await mkdir(dir);
  run(dir, 'init', '-q', '-b', branch);
  run(dir, 'config', 'user.email', 't@example.com');
  run(dir, 'config', 'user.name', 't');
  await commit(dir, { 'docs/first.md': 'first\n' });
  return dir;
}

/** A shallow single-branch clone, as the clone job makes it. */
async function cloneOf(upstream: string, client = new SimpleGitClient(cloneDir)) {
  const ref = { owner: 'acme', name: `repo-${++n}` };
  const { path, cloned } = await client.clone(ref, pathToFileURL(upstream).href, { depth: 1 });
  expect(cloned).toBe(true);
  return { client, ref, path };
}

describe('SimpleGitClient.listFiles', () => {
  it('lists regular files and no committed link, in both checkout forms', async () => {
    const upstream = await upstreamWith('main');
    await mkdir(join(upstream, 'specs'));
    await symlink('../docs/first.md', join(upstream, 'specs', 'file-link.md'));
    await symlink('../docs', join(upstream, 'specs', 'folder-link'));
    await symlink('../.git/HEAD', join(upstream, 'specs', 'git-link.md'));
    await symlink('../../outside.md', join(upstream, 'specs', 'out-link.md'));
    await commit(upstream, { 'specs/real.md': 'real\n' });

    const plain = await cloneOf(upstream);
    const real = { owner: 'acme', name: 'real-links' };
    run(work, 'clone', '-q', '-c', 'core.symlinks=true', upstream, plain.client.clonePathFor(real));
    const linkIn = (dir: string) => lstat(join(dir, 'specs', 'file-link.md'));
    expect((await linkIn(plain.path)).isSymbolicLink()).toBe(false);
    expect((await linkIn(plain.client.clonePathFor(real))).isSymbolicLink()).toBe(true);

    for (const ref of [plain.ref, real]) {
      expect((await plain.client.listFiles(ref))?.sort()).toEqual(['docs/first.md', 'specs/real.md']);
      expect((await plain.client.listLinks(ref)).sort()).toEqual([
        'specs/file-link.md',
        'specs/folder-link',
        'specs/git-link.md',
        'specs/out-link.md',
      ]);
    }
  });

  it('returns null without a clone, even inside another repository', async () => {
    const parent = await upstreamWith('main');
    const client = new SimpleGitClient(join(parent, 'clones'));
    const ref = { owner: 'acme', name: 'missing' };
    expect(await client.listFiles(ref)).toBeNull();
    expect(await client.listLinks(ref)).toEqual([]);
    await mkdir(client.clonePathFor(ref), { recursive: true });
    expect(await client.listFiles(ref)).toBeNull();
  });
});

describe('SimpleGitClient.sync', () => {
  it.each([
    { layout: 'main only', branch: 'main', other: undefined },
    { layout: 'develop only', branch: 'develop', other: undefined },
    { layout: 'develop next to main', branch: 'develop', other: 'main' },
  ])('brings the default branch up to date: $layout', async ({ branch, other }) => {
    const upstream = await upstreamWith(branch);
    if (other) {
      run(upstream, 'checkout', '-q', '-b', other);
      await commit(upstream, { 'docs/elsewhere.md': 'other branch\n' });
      run(upstream, 'checkout', '-q', branch);
    }
    const { client, ref } = await cloneOf(upstream);
    const head = await commit(upstream, { 'docs/new.md': 'new\n' });

    expect(await client.sync(ref)).toEqual({ head });
    expect((await client.listFiles(ref))?.sort()).toEqual(['docs/first.md', 'docs/new.md']);
  });

  it('follows a default branch switched to develop and leaves local main where it was', async () => {
    const upstream = await upstreamWith('main');
    const { client, ref, path } = await cloneOf(upstream);
    const mainBefore = run(path, 'rev-parse', 'main');
    run(upstream, 'checkout', '-q', '-b', 'develop');
    const head = await commit(upstream, { 'docs/develop.md': 'develop\n' });

    expect(await client.sync(ref)).toEqual({ head });
    expect(run(path, 'symbolic-ref', '--short', 'HEAD')).toBe('develop');
    expect(run(path, 'rev-parse', 'main')).toBe(mainBefore);
  });

  it('overwrites a dirty worktree', async () => {
    const upstream = await upstreamWith('main');
    const { client, ref, path } = await cloneOf(upstream);
    await writeFile(join(path, 'docs/first.md'), 'edited locally\n');

    await client.sync(ref);

    expect(await readFile(join(path, 'docs/first.md'), 'utf8')).toBe('first\n');
  });

  it('never overlaps two syncs of one clone', async () => {
    const { client, ref } = await cloneOf(await upstreamWith('main'));
    gitCalls.length = 0;

    await Promise.all([client.sync(ref), client.sync(ref)]);

    const oneSync = ['ls-remote', 'fetch', 'checkout'];
    expect(gitCalls).toEqual([...oneSync, ...oneSync]);
  });

  it('runs the next sync after a failed one', async () => {
    let fail = false;
    const client = new SimpleGitClient(cloneDir, {
      getToken: async () => {
        if (!fail) return undefined;
        fail = false;
        throw new Error('no token');
      },
    });
    const { ref } = await cloneOf(await upstreamWith('main'), client);
    fail = true;

    const [first, second] = await Promise.allSettled([client.sync(ref), client.sync(ref)]);

    expect(first.status).toBe('rejected');
    expect(second.status).toBe('fulfilled');
  });

  it('rejects for an unreachable remote and for a folder without .git', async () => {
    const upstream = await upstreamWith('main');
    const { client, ref, path } = await cloneOf(upstream);
    await rename(upstream, `${upstream}-gone`);
    await expect(client.sync(ref)).rejects.toThrow();

    await rm(join(path, '.git'), { recursive: true });
    await expect(client.sync(ref)).rejects.toThrow(/No clone/);
  });
});
