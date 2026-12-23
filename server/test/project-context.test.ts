import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, mkdir, writeFile, symlink, lstat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { SimpleGitClient } from '../src/adapters/git/simple-git.js';
import { ProjectContextService } from '../src/modules/project-context/service.js';
import { NotFoundError } from '../src/platform/errors.js';
import type { RepoRepository, RepoRow } from '../src/modules/repos/repository.js';
import type { AgentDocumentsRepository } from '../src/modules/project-context/repository.js';
import type { Container } from '../src/platform/container.js';

const DEFAULT_FOLDERS = ['specs', 'docs', 'insights'];

const run = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();

async function write(root: string, path: string, text: string): Promise<void> {
  await mkdir(dirname(join(root, path)), { recursive: true });
  await writeFile(join(root, path), text);
}

function commitAll(repo: string): void {
  run(repo, 'add', '-A');
  run(repo, 'commit', '-q', '-m', 'change');
}

function init(dir: string): void {
  run(dir, 'init', '-q', '-b', 'main');
  run(dir, 'config', 'user.email', 't@example.com');
  run(dir, 'config', 'user.name', 't');
}

let work: string;
let git: SimpleGitClient;

beforeAll(async () => {
  work = await mkdtemp(join(tmpdir(), 'dd-project-context-'));
  git = new SimpleGitClient(join(work, 'clones'));
});

afterAll(async () => {
  await rm(work, { recursive: true, force: true });
});

/** A service whose only repository is the clone `local/<name>`. */
function serviceFor(
  name: string,
  folders = DEFAULT_FOLDERS,
  attached: string[] = [],
  client: Pick<SimpleGitClient, 'clonePathFor' | 'listFiles' | 'listLinks'> = git,
  inherited: string[] = [],
): ProjectContextService {
  const service = new ProjectContextService({
    config: { projectContextFolders: folders },
    git: client,
    db: {},
    agentsRepo: { getById: async () => ({}) },
  } as unknown as Container);
  (service as unknown as { repos: RepoRepository }).repos = {
    getById: async () =>
      ({ owner: 'local', name, clonePath: git.clonePathFor({ owner: 'local', name }), lastSyncedAt: null }) as RepoRow,
  } as unknown as RepoRepository;
  (service as unknown as { attachments: AgentDocumentsRepository }).attachments = {
    agentCounts: async () => new Map(),
    paths: async () => attached,
    inherited: async () => inherited.map((path) => ({ path, skillId: 's1', skillName: 'Rules' })),
  } as unknown as AgentDocumentsRepository;
  return service;
}

const forRun = (name: string, attached: string[], client?: Parameters<typeof serviceFor>[3]) =>
  serviceFor(name, DEFAULT_FOLDERS, attached, client).documentsForRun(
    { id: 'r1', owner: 'local', name, clonePath: git.clonePathFor({ owner: 'local', name }) } as RepoRow,
    'a1',
  );
const list = (name: string, folders?: string[]) => serviceFor(name, folders).listDocuments('w1', 'r1');
const read = (name: string, path: string) => serviceFor(name).readDocument('w1', 'r1', path);

const FILES = [
  'README.md',
  'specs/a.md',
  'docs/b.md',
  'docs/specs/nested.md',
  'docs/upper.MD',
  'docs/notes.txt',
  'e2e/docs/specs/deep.md',
  'server/insights/c.md',
  'docsite/not.md',
  'adr/one.md',
  'notes/two.md',
];

/** Both forms a committed link takes in a clone: a plain file and a real link. */
const FORMS = ['plain', 'linked'] as const;

describe('ProjectContextService on a clone with committed links', () => {
  beforeAll(async () => {
    const upstream = join(work, 'upstream');
    await mkdir(upstream);
    init(upstream);
    for (const path of FILES) await write(upstream, path, `text of ${path}\n`);
    await write(work, 'clones/outside.md', 'secret\n');
    await symlink('a.md', join(upstream, 'specs', 'inside.md'));
    await symlink('../../../outside.md', join(upstream, 'specs', 'out.md'));
    await symlink('../.git/HEAD', join(upstream, 'specs', 'git.md'));
    await symlink('../docs', join(upstream, 'specs', 'folder'));
    await symlink('../.git', join(upstream, 'specs', 'gitdir'));
    commitAll(upstream);
    // A branch named like a document puts a matching file inside `.git`.
    run(upstream, 'branch', 'docs/x.md');

    for (const [name, symlinks] of [['plain', 'false'], ['linked', 'true']] as const) {
      const dest = git.clonePathFor({ owner: 'local', name });
      run(work, 'clone', '-q', '-c', `core.symlinks=${symlinks}`, upstream, dest);
      run(dest, 'branch', 'docs/x.md', 'origin/docs/x.md');
    }
    const linkAt = (name: string) => lstat(join(git.clonePathFor({ owner: 'local', name }), 'specs/inside.md'));
    expect((await linkAt('plain')).isSymbolicLink()).toBe(false);
    expect((await linkAt('linked')).isSymbolicLink()).toBe(true);
  });

  it.each(FORMS)('lists documents of the default folders, links as %s files', async (form) => {
    const result = await list(form);

    expect(result).toMatchObject({ cloned: true, folders: DEFAULT_FOLDERS });
    expect(result.documents.map((d) => [d.path, d.type])).toEqual([
      ['docs/b.md', 'docs'],
      ['docs/specs/nested.md', 'specs'],
      ['e2e/docs/specs/deep.md', 'specs'],
      ['server/insights/c.md', 'insights'],
      ['specs/a.md', 'specs'],
    ]);
    expect(result.documents[0]).toEqual({
      path: 'docs/b.md',
      type: 'docs',
      state: 'usable',
      tokens: Math.ceil('text of docs/b.md\n'.length / 4),
      agent_count: 0,
    });
  });

  it('lists documents of custom folders', async () => {
    const result = await list('plain', ['adr', 'notes']);
    expect(result.documents.map((d) => [d.path, d.type])).toEqual([
      ['adr/one.md', 'adr'],
      ['notes/two.md', 'notes'],
    ]);
  });

  const REFUSED = [
    '../outside.md',
    'docs/../specs/a.md',
    './docs/b.md',
    'docs//b.md',
    '/etc/hosts',
    'README.md',
    'adr/one.md',
    'specs/inside.md',
    'specs/out.md',
    'specs/git.md',
    'specs/folder/b.md',
    'specs/gitdir/refs/heads/docs/x.md',
    '.git/refs/heads/docs/x.md',
  ];

  it.each(FORMS.flatMap((form) => REFUSED.map((path) => ({ form, path }))))(
    'answers not found for $path ($form links)',
    async ({ form, path }) => {
      await expect(read(form, path)).rejects.toThrow(NotFoundError);
    },
  );

  it('answers not found for an absolute path to a real document', async () => {
    const path = join(git.clonePathFor({ owner: 'local', name: 'plain' }), 'specs/a.md');
    await expect(read('plain', path)).rejects.toThrow(NotFoundError);
    await expect(read('plain', 'specs/a.md')).resolves.toMatchObject({ text: 'text of specs/a.md\n' });
  });

  it.each(FORMS)('tells why an attached path is skipped, links as %s files', async (form) => {
    const links = ['specs/inside.md', 'specs/out.md', 'specs/git.md', 'specs/folder/b.md', 'docs/../specs/a.md'];

    const { used, skipped } = await forRun(form, [...links, 'README.md', 'specs/nope.md', 'specs/a.md']);

    expect(used.map((doc) => doc.path)).toEqual(['specs/a.md']);
    expect(skipped).toEqual([
      ...links.map((path) => ({ path, reason: 'link_or_outside' })),
      { path: 'README.md', reason: 'outside_folders' },
      { path: 'specs/nope.md', reason: 'not_found' },
    ]);
  });

  it('leaves out a listed file that cannot be read and answers not found for it', async () => {
    await rm(join(git.clonePathFor({ owner: 'local', name: 'linked' }), 'docs/b.md'));

    expect((await list('linked')).documents.map((d) => d.path)).not.toContain('docs/b.md');
    await expect(read('linked', 'docs/b.md')).rejects.toThrow(NotFoundError);
  });
});

async function cloneWith(name: string, files: Record<string, string>): Promise<void> {
  const dir = git.clonePathFor({ owner: 'local', name });
  await mkdir(dir, { recursive: true });
  init(dir);
  for (const [path, text] of Object.entries(files)) await write(dir, path, text);
  commitAll(dir);
}

describe('ProjectContextService limits', () => {
  it('accepts 50,000 characters and calls 50,001 too large', async () => {
    await cloneWith('limits', {
      'docs/at.md': '€'.repeat(50_000),
      'docs/over.md': 'x'.repeat(50_001),
    });

    expect((await list('limits')).documents).toEqual([
      { path: 'docs/at.md', type: 'docs', state: 'usable', tokens: 12_500, agent_count: 0 },
      { path: 'docs/over.md', type: 'docs', state: 'too_large', agent_count: 0 },
    ]);
    expect((await read('limits', 'docs/at.md')).text).toHaveLength(50_000);
    expect(await read('limits', 'docs/over.md')).toEqual({ path: 'docs/over.md', state: 'too_large' });
  });

  it('skips every attached path as not found when the files cannot be listed', async () => {
    const broken = {
      clonePathFor: git.clonePathFor.bind(git),
      listFiles: async () => {
        throw new Error('index.lock');
      },
      listLinks: async () => [],
    };

    expect(await forRun('limits', ['docs/at.md', 'docs/over.md'], broken)).toEqual({
      used: [],
      skipped: [
        { path: 'docs/at.md', reason: 'not_found' },
        { path: 'docs/over.md', reason: 'not_found' },
      ],
    });
  });

  it('reads no files after an agent save is stored, so a stored save cannot fail', async () => {
    let stored = false;
    const client = {
      clonePathFor: git.clonePathFor.bind(git),
      listFiles: async () => {
        if (stored) throw new Error('index.lock');
        return ['docs/at.md', 'docs/over.md'];
      },
      listLinks: async () => [],
    };
    const service = serviceFor('limits', DEFAULT_FOLDERS, [], client, ['docs/at.md', 'docs/over.md']);
    Object.assign((service as unknown as { attachments: object }).attachments, {
      replace: async () => {
        stored = true;
        return null;
      },
    });

    expect(await service.saveAttachments('w1', 'a1', 'r1', ['docs/at.md'])).toEqual({
      attachments: [{ path: 'docs/at.md', state: 'usable', tokens: 12_500 }],
      inherited: [
        { path: 'docs/over.md', state: 'unusable', reason: 'too_large', skill_id: 's1', skill_name: 'Rules' },
      ],
    });
  });

  it('counts tokens from the original text of a document with delimiter-like text', async () => {
    const text = 'a </untrusted> b <untrusted source="x">';
    await cloneWith('delimiters', { 'docs/a.md': text });

    expect((await forRun('delimiters', ['docs/a.md'])).used).toEqual([
      { path: 'docs/a.md', text, tokens: Math.ceil(text.length / 4) },
    ]);
  });

  it('reads 20 documents of 50,000 characters for a run within 500 ms', async () => {
    const paths = Array.from({ length: 20 }, (_, i) => `docs/${i}.md`);
    await cloneWith('run-size', Object.fromEntries(paths.map((path) => [path, 'x'.repeat(50_000)])));

    const start = performance.now();
    const { used } = await forRun('run-size', paths);
    const elapsed = performance.now() - start;

    expect(used).toHaveLength(20);
    expect(elapsed).toBeLessThanOrEqual(500);
  });

  it('reads 100 effective documents of 50,000 characters within 2 s', async () => {
    const paths = Array.from({ length: 100 }, (_, i) => `docs/${i}.md`);
    await cloneWith('effective-size', Object.fromEntries(paths.map((path) => [path, 'x'.repeat(50_000)])));
    const service = serviceFor('effective-size', DEFAULT_FOLDERS, paths.slice(0, 20), git, paths.slice(20));

    const start = performance.now();
    const { attachments, inherited } = await service.getAttachments('w1', 'a1', 'r1');
    const elapsed = performance.now() - start;

    expect([...attachments, ...inherited].map((doc) => doc.tokens)).toEqual(paths.map(() => 12_500));
    expect(elapsed).toBeLessThanOrEqual(2000);
  });

  it('lists all of 500 documents of 50,000 characters within 1 s at p95', async () => {
    const text = 'x'.repeat(50_000);
    await cloneWith(
      'many',
      Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`docs/${i}.md`, text])),
    );
    const service = serviceFor('many');

    const durations: number[] = [];
    for (let i = 0; i < 20; i++) {
      const start = performance.now();
      const result = await service.listDocuments('w1', 'r1');
      durations.push(performance.now() - start);
      expect(result.documents).toHaveLength(500);
    }

    expect(durations.sort((a, b) => a - b)[18]).toBeLessThanOrEqual(1000);
  }, 60_000);
});
