import { and, asc, eq } from 'drizzle-orm';
import type { PrBrief } from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';

export interface BriefSnapshot {
  pr: typeof t.pullRequests.$inferSelect;
  repo: typeof t.repos.$inferSelect;
  files: (typeof t.prFiles.$inferSelect)[];
}

export class BriefRepository {
  constructor(private db: Db) {}

  async getPull(workspaceId: string, prId: string): Promise<BriefSnapshot['pr'] | undefined> {
    const [pr] = await this.db
      .select()
      .from(t.pullRequests)
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, prId)));
    return pr;
  }

  async get(prId: string): Promise<unknown> {
    const [row] = await this.db.select().from(t.prBrief).where(eq(t.prBrief.prId, prId));
    return row?.json;
  }

  /** Stores the brief and returns the head commit of the same moment; `beforeCommit` may roll it back. */
  save(prId: string, brief: PrBrief, beforeCommit: () => void): Promise<string> {
    return this.db.transaction(async (tx) => {
      await tx
        .insert(t.prBrief)
        .values({ prId, json: brief })
        .onConflictDoUpdate({ target: t.prBrief.prId, set: { json: brief } });
      const [pr] = await tx
        .select({ headSha: t.pullRequests.headSha })
        .from(t.pullRequests)
        .where(eq(t.pullRequests.id, prId));
      beforeCommit();
      return pr!.headSha;
    });
  }

  /** The PR and its files as of one moment, so a running file refresh is seen whole or not at all. */
  snapshot(workspaceId: string, prId: string): Promise<BriefSnapshot | undefined> {
    return this.db.transaction(
      async (tx) => {
        const [row] = await tx
          .select({ pr: t.pullRequests, repo: t.repos })
          .from(t.pullRequests)
          .innerJoin(t.repos, eq(t.repos.id, t.pullRequests.repoId))
          .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, prId)));
        if (!row) return undefined;
        const files = await tx.select().from(t.prFiles).where(eq(t.prFiles.prId, prId)).orderBy(asc(t.prFiles.path));
        return { ...row, files };
      },
      { isolationLevel: 'repeatable read' },
    );
  }

  /** Existing agents with a stored review of the PR, by name. */
  reviewingAgents(prId: string): Promise<{ id: string; name: string }[]> {
    return this.db
      .selectDistinct({ id: t.agents.id, name: t.agents.name })
      .from(t.agents)
      .innerJoin(t.reviews, eq(t.reviews.agentId, t.agents.id))
      .where(and(eq(t.reviews.prId, prId), eq(t.reviews.kind, 'review')))
      .orderBy(asc(t.agents.name), asc(t.agents.id));
  }
}
