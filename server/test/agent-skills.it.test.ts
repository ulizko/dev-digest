import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockGitClient, MockGitHubClient } from '../src/adapters/mocks.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

d('agent skill links API', () => {
  let pg: PgFixture;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
  });
  afterAll(async () => {
    await pg?.stop();
  });

  function makeApp() {
    const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
    return buildApp({
      config,
      db: pg.handle.db,
      overrides: { git: new MockGitClient(), github: new MockGitHubClient() },
    });
  }

  type App = Awaited<ReturnType<typeof makeApp>>;

  async function createSkill(app: App, name: string) {
    const res = await app.inject({
      method: 'POST',
      url: '/skills',
      payload: { name, description: 'Use when reviewing tests.', type: 'rubric', body: `# ${name}` },
    });
    expect(res.statusCode).toBe(201);
    return res.json().id as string;
  }

  async function createAgent(app: App, name: string) {
    const res = await app.inject({
      method: 'POST',
      url: '/agents',
      payload: { name, provider: 'openai', model: 'gpt-4o-mini', system_prompt: 'x' },
    });
    return res.json().id as string;
  }

  async function foreignSkillId() {
    const [ws] = await pg.handle.db.insert(t.workspaces).values({ name: `other-${Math.random()}` }).returning();
    const [skill] = await pg.handle.db
      .insert(t.skills)
      .values({ workspaceId: ws!.id, name: 'foreign', description: 'd', type: 'custom', source: 'manual', body: 'b' })
      .returning();
    return skill!.id;
  }

  const save = (app: App, agentId: string, skills: { skill_id: string; enabled: boolean }[]) =>
    app.inject({ method: 'POST', url: `/agents/${agentId}/skills`, payload: { skills } });
  const links = async (app: App, agentId: string) =>
    (await app.inject({ method: 'GET', url: `/agents/${agentId}/skills` })).json();

  it('saves the order and the per-agent enabled flag', async () => {
    const app = await makeApp();
    const agentId = await createAgent(app, 'Ordered');
    const a = await createSkill(app, 'order-a');
    const b = await createSkill(app, 'order-b');

    const res = await save(app, agentId, [
      { skill_id: b, enabled: false },
      { skill_id: a, enabled: true },
    ]);
    expect(res.statusCode).toBe(200);
    expect(await links(app, agentId)).toEqual([
      { agent_id: agentId, skill_id: b, order: 0, enabled: false },
      { agent_id: agentId, skill_id: a, order: 1, enabled: true },
    ]);
    await app.close();
  });

  it('rejects a skill from another workspace and keeps the links', async () => {
    const app = await makeApp();
    const agentId = await createAgent(app, 'Guarded');
    const own = await createSkill(app, 'guarded-own');
    await save(app, agentId, [{ skill_id: own, enabled: true }]);

    const res = await save(app, agentId, [{ skill_id: await foreignSkillId(), enabled: true }]);
    expect(res.statusCode).toBe(404);
    expect((await links(app, agentId)).map((l: { skill_id: string }) => l.skill_id)).toEqual([own]);
    await app.close();
  });

  it('returns 404 for an unknown agent or an unknown skill id', async () => {
    const app = await makeApp();
    const agentId = await createAgent(app, 'Missing');
    const skill = await createSkill(app, 'missing-own');
    const unknown = '00000000-0000-4000-8000-000000000000';

    expect((await save(app, unknown, [{ skill_id: skill, enabled: true }])).statusCode).toBe(404);
    expect((await save(app, agentId, [{ skill_id: unknown, enabled: true }])).statusCode).toBe(404);
    expect(await links(app, agentId)).toEqual([]);
    await app.close();
  });

  it('unlinks the last skill with an empty set', async () => {
    const app = await makeApp();
    const agentId = await createAgent(app, 'Emptied');
    const skill = await createSkill(app, 'emptied-skill');
    await save(app, agentId, [{ skill_id: skill, enabled: true }]);
    expect((await save(app, agentId, [])).statusCode).toBe(200);
    expect(await links(app, agentId)).toEqual([]);
    await app.close();
  });

  it('rejects duplicate skill ids', async () => {
    const app = await makeApp();
    const agentId = await createAgent(app, 'Dupes');
    const a = await createSkill(app, 'dupe-a');
    const res = await save(app, agentId, [
      { skill_id: a, enabled: true },
      { skill_id: a, enabled: false },
    ]);
    expect(res.statusCode).toBe(422);
    await app.close();
  });

  it('parallel saves both succeed and leave one of the sets', async () => {
    const app = await makeApp();
    const agentId = await createAgent(app, 'Racy');
    const a = await createSkill(app, 'race-a');
    const b = await createSkill(app, 'race-b');
    const first = [{ skill_id: a, enabled: true }, { skill_id: b, enabled: true }];
    const second = [{ skill_id: b, enabled: false }];

    const [r1, r2] = await Promise.all([save(app, agentId, first), save(app, agentId, second)]);
    expect([r1.statusCode, r2.statusCode]).toEqual([200, 200]);
    const saved = (await links(app, agentId)).map((l: { skill_id: string; enabled: boolean }) => ({
      skill_id: l.skill_id,
      enabled: l.enabled,
    }));
    expect([first, second]).toContainEqual(saved);
    await app.close();
  });

  it('hides a pre-existing link to another workspace skill', async () => {
    const app = await makeApp();
    const agentId = await createAgent(app, 'Leaky');
    await pg.handle.db.insert(t.agentSkills).values({ agentId, skillId: await foreignSkillId() });
    expect(await links(app, agentId)).toEqual([]);
    await app.close();
  });
});
