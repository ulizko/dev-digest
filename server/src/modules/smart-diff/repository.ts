import { and, desc, eq, inArray } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';

export interface SmartDiffFileRow {
  path: string;
  additions: number;
  deletions: number;
}

export interface SmartDiffFindingRow {
  file: string;
  startLine: number;
  dismissedAt: Date | null;
}

export class SmartDiffRepository {
  constructor(private db: Db) {}

  async getPull(workspaceId: string, prId: string): Promise<{ id: string } | undefined> {
    const [row] = await this.db
      .select({ id: t.pullRequests.id })
      .from(t.pullRequests)
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, prId)));
    return row;
  }

  async getFiles(prId: string): Promise<SmartDiffFileRow[]> {
    return this.db
      .select({ path: t.prFiles.path, additions: t.prFiles.additions, deletions: t.prFiles.deletions })
      .from(t.prFiles)
      .where(eq(t.prFiles.prId, prId));
  }

  async latestFindings(prId: string): Promise<SmartDiffFindingRow[]> {
    const reviews = await this.db
      .select({ id: t.reviews.id, agentId: t.reviews.agentId })
      .from(t.reviews)
      .where(and(eq(t.reviews.prId, prId), eq(t.reviews.kind, 'review')))
      .orderBy(desc(t.reviews.createdAt), desc(t.reviews.id));
    const latestPerAgent = new Map<string, string>();
    for (const r of reviews) {
      const key = r.agentId ?? '';
      if (!latestPerAgent.has(key)) latestPerAgent.set(key, r.id);
    }
    const ids = [...latestPerAgent.values()];
    if (ids.length === 0) return [];
    return this.db
      .select({ file: t.findings.file, startLine: t.findings.startLine, dismissedAt: t.findings.dismissedAt })
      .from(t.findings)
      .where(inArray(t.findings.reviewId, ids));
  }
}
