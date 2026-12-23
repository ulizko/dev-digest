import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { LLMProvider } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { SimpleGitClient } from '../src/adapters/git/simple-git.js';

/** Set to break the response schema after the document text has been read. */
const broken = vi.hoisted(() => ({ tokens: false }));
vi.mock('../src/modules/project-context/helpers.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/modules/project-context/helpers.js')>();
  return { ...actual, estimateTokens: (text: string) => (broken.tokens ? -1 : actual.estimateTokens(text)) };
});

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const PLANTED = 'PLANTED-9f3c1b-DOCUMENT-TEXT';

const run = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();

d('project-context routes', () => {
  let pg: PgFixture;
  let work: string;
  let app: FastifyInstance;
  let repoId: string;
  let clone: string;
  let workspaceId: string;
  let llmCalls = 0;
  const logs: string[] = [];
  const syncedAt = new Date('2026-12-01T10:00:00.000Z');

  async function write(path: string, text: string) {
    await mkdir(dirname(join(clone, path)), { recursive: true });
    await writeFile(join(clone, path), text);
  }

  async function insertRepo(name: string, clonePath: string | null, workspace = workspaceId) {
    const [row] = await pg.handle.db
      .insert(t.repos)
      .values({
        workspaceId: workspace,
        owner: 'local',
        name,
        fullName: `local/${name}`,
        clonePath,
        lastSyncedAt: clonePath ? syncedAt : null,
      })
      .returning();
    return row!.id;
  }

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [seeded] = await pg.handle.db.select().from(t.repos);
    workspaceId = seeded!.workspaceId;

    work = await mkdtemp(join(tmpdir(), 'dd-project-context-it-'));
    const git = new SimpleGitClient(join(work, 'clones'));
    clone = git.clonePathFor({ owner: 'local', name: 'docs' });
    await mkdir(clone, { recursive: true });
    await write('docs/guide.md', `# Guide\n${PLANTED}\n`);
    await write('docs/empty.md', '');
    await write('docs/gone.md', 'gone soon\n');
    await write('docs/grows.md', 'small\n');
    run(clone, 'init', '-q', '-b', 'main');
    run(clone, 'add', '-A');
    run(clone, '-c', 'user.email=t@example.com', '-c', 'user.name=t', 'commit', '-q', '-m', 'init');
    repoId = await insertRepo('docs', clone);

    const llm = new Proxy({} as LLMProvider, {
      get: (_target, property) => {
        // Not a thenable, so the container can hand it out.
        if (property === 'then') return undefined;
        llmCalls += 1;
        throw new Error('no LLM call is allowed here');
      },
    });
    app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'trace' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: { git, llm: { openai: llm, anthropic: llm, openrouter: llm } },
      logStream: { write: (line) => void logs.push(line) },
    });
  });

  afterAll(async () => {
    await app?.close();
    await pg?.stop();
    if (work) await rm(work, { recursive: true, force: true });
  });

  const get = (url: string) => app.inject({ method: 'GET', url });
  const list = (id = repoId) => get(`/repos/${id}/context`);
  const read = (path: string, id = repoId) =>
    get(`/repos/${id}/context/document?path=${encodeURIComponent(path)}`);

  it('lists the documents with the last sync time and returns their text', async () => {
    const listed = (await list()).json();
    expect(listed).toMatchObject({
      cloned: true,
      folders: ['specs', 'docs', 'insights'],
      last_synced_at: syncedAt.toISOString(),
    });
    expect(listed.documents.map((doc: { path: string }) => doc.path)).toEqual([
      'docs/empty.md',
      'docs/gone.md',
      'docs/grows.md',
      'docs/guide.md',
    ]);
    expect(listed.documents[0]).toEqual({
      path: 'docs/empty.md',
      type: 'docs',
      state: 'usable',
      tokens: 0,
      agent_count: 0,
    });

    const text = `# Guide\n${PLANTED}\n`;
    expect((await read('docs/guide.md')).json()).toEqual({
      path: 'docs/guide.md',
      state: 'usable',
      text,
      tokens: Math.ceil(text.length / 4),
    });
  });

  it('returns an empty document as usable with empty text', async () => {
    expect((await read('docs/empty.md')).json()).toEqual({
      path: 'docs/empty.md',
      state: 'usable',
      text: '',
      tokens: 0,
    });
  });

  it('answers 404 for a document deleted after it was listed', async () => {
    expect((await list()).body).toContain('docs/gone.md');
    await rm(join(clone, 'docs/gone.md'));

    expect((await read('docs/gone.md')).statusCode).toBe(404);
  });

  it('answers too_large without text for a document that grew after it was listed', async () => {
    expect((await list()).body).toContain('docs/grows.md');
    await write('docs/grows.md', `${PLANTED}${'x'.repeat(50_001)}`);

    const res = await read('docs/grows.md');

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ path: 'docs/grows.md', state: 'too_large' });
  });

  it('says a repository is not cloned', async () => {
    const id = await insertRepo('not-cloned', null);

    expect((await list(id)).json()).toEqual({
      folders: ['specs', 'docs', 'insights'],
      cloned: false,
      documents: [],
    });
    expect((await read('docs/guide.md', id)).statusCode).toBe(404);
  });

  it('answers 404 for a repository of another workspace', async () => {
    const [workspace] = await pg.handle.db
      .insert(t.workspaces)
      .values({ name: `other-${randomUUID()}` })
      .returning();
    const foreign = await insertRepo('foreign', clone, workspace!.id);

    expect((await list(foreign)).statusCode).toBe(404);
    expect((await read('docs/guide.md', foreign)).statusCode).toBe(404);
  });

  it('logs no document text and calls no LLM', async () => {
    broken.tokens = true;
    const failed = await read('docs/guide.md');
    const failedList = await list();
    broken.tokens = false;

    expect(failed.statusCode).toBe(500);
    expect(failedList.statusCode).toBe(500);
    expect(failed.body).not.toContain(PLANTED);
    // Every earlier test (success, 404, too large) wrote to the same stream.
    expect(logs.join('')).toContain('response serialization failed');
    expect(logs.join('')).not.toContain(PLANTED);
    expect(llmCalls).toBe(0);
  });
});
