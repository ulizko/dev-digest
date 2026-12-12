import type { Skill, SkillListItem, SkillSource, SkillType, SkillVersion } from '@devdigest/shared';
import type { SkillRow, SkillVersionRow } from '../../db/rows.js';

export function toSkillVersionDto(row: SkillVersionRow): SkillVersion {
  return { skill_id: row.skillId, version: row.version, body: row.body, created_at: row.createdAt.toISOString() };
}

export function toSkillDto(row: SkillRow): Skill {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    type: row.type as SkillType,
    source: row.source as SkillSource,
    body: row.body,
    enabled: row.enabled,
    version: row.version,
    evidence_files: row.evidenceFiles ?? null,
  };
}

export function toSkillListItem(row: SkillRow & { agentCount: number }): SkillListItem {
  return { ...toSkillDto(row), agent_count: row.agentCount };
}
