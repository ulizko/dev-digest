import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { and, asc, eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { seed } from '../src/db/seed.js';
import { API_CONTRACT_SKILLS, TEST_QUALITY_SKILLS } from '../src/db/seed-skills.js';
import * as t from '../src/db/schema.js';

const d = (await dockerAvailable()) ? describe : describe.skip;

d('seed: skill-backed reviewer agents', () => {
  let pg: PgFixture;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
  });
  afterAll(async () => {
    await pg?.stop();
  });

  async function linkedSkills(agentName: string) {
    return pg.handle.db
      .select({ name: t.skills.name, order: t.agentSkills.order, enabled: t.agentSkills.enabled, skillId: t.skills.id })
      .from(t.agentSkills)
      .innerJoin(t.agents, eq(t.agents.id, t.agentSkills.agentId))
      .innerJoin(t.skills, eq(t.skills.id, t.agentSkills.skillId))
      .where(eq(t.agents.name, agentName))
      .orderBy(asc(t.agentSkills.order));
  }

  it.each([
    ['Test Quality Reviewer', TEST_QUALITY_SKILLS],
    ['API Contract Reviewer', API_CONTRACT_SKILLS],
  ])('%s gets its four skills linked, enabled and in order, each with v1', async (agent, expected) => {
    const links = await linkedSkills(agent);
    expect(links.map((l) => [l.name, l.order, l.enabled])).toEqual(expected.map((s, i) => [s.name, i, true]));
    for (const [i, l] of links.entries()) {
      const versions = await pg.handle.db.select().from(t.skillVersions).where(eq(t.skillVersions.skillId, l.skillId));
      expect(versions.map((v) => [v.version, v.body])).toEqual([[1, expected[i]!.body]]);
    }
  });

  it('re-running adds no agents, skills or links', async () => {
    const count = async () => ({
      agents: (await pg.handle.db.select().from(t.agents)).length,
      skills: (await pg.handle.db.select().from(t.skills)).length,
      links: (await pg.handle.db.select().from(t.agentSkills)).length,
    });
    const before = await count();
    await seed(pg.handle.db);
    expect(await count()).toEqual(before);
  });

  it('leaves an existing agent alone: a deleted skill and its link stay gone', async () => {
    const [first] = await linkedSkills('API Contract Reviewer');
    await pg.handle.db.delete(t.skills).where(eq(t.skills.id, first!.skillId));
    await seed(pg.handle.db);
    expect((await linkedSkills('API Contract Reviewer')).map((l) => l.name)).not.toContain(first!.name);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    const again = await pg.handle.db
      .select()
      .from(t.skills)
      .where(and(eq(t.skills.workspaceId, ws!.id), eq(t.skills.name, first!.name)));
    expect(again).toEqual([]);
  });
});
