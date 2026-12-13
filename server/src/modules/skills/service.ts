import type { Container } from '../../platform/container.js';
import type { Skill, SkillImportPreview, SkillListItem, SkillType, SkillVersion } from '@devdigest/shared';
import { parseSkillFile } from './import.js';
import { SkillsRepository, type UpdateSkill } from './repository.js';
import { toSkillDto, toSkillListItem, toSkillVersionDto } from './helpers.js';

export interface CreateSkillInput {
  name: string;
  description: string;
  type: SkillType;
  body: string;
}

export class SkillsService {
  private repo: SkillsRepository;

  constructor(container: Container) {
    this.repo = new SkillsRepository(container.db);
  }

  async list(workspaceId: string): Promise<SkillListItem[]> {
    return (await this.repo.list(workspaceId)).map(toSkillListItem);
  }

  async get(workspaceId: string, id: string): Promise<Skill | undefined> {
    const row = await this.repo.getById(workspaceId, id);
    return row && toSkillDto(row);
  }

  async create(workspaceId: string, input: CreateSkillInput): Promise<Skill> {
    return toSkillDto(await this.repo.insert({ workspaceId, ...input, source: 'manual' }));
  }

  previewImport(filename: string, contentBase64: string): SkillImportPreview {
    return parseSkillFile(filename, Buffer.from(contentBase64, 'base64'));
  }

  /** Imported skills are someone else's instructions: saved disabled until vetted. */
  async importSkill(workspaceId: string, input: CreateSkillInput): Promise<Skill> {
    return toSkillDto(
      await this.repo.insert({ workspaceId, ...input, source: 'imported_file', enabled: false }),
    );
  }

  async update(workspaceId: string, id: string, patch: UpdateSkill): Promise<Skill | undefined> {
    const row = await this.repo.update(workspaceId, id, patch);
    return row && toSkillDto(row);
  }

  async listVersions(workspaceId: string, id: string): Promise<SkillVersion[] | undefined> {
    if (!(await this.repo.getById(workspaceId, id))) return undefined;
    return (await this.repo.listVersions(id)).map(toSkillVersionDto);
  }

  /** Saves version N's body as the next version; the same body as now changes nothing. */
  async restore(workspaceId: string, id: string, version: number): Promise<Skill | undefined> {
    if (!(await this.repo.getById(workspaceId, id))) return undefined;
    const snapshot = await this.repo.getVersion(id, version);
    return snapshot && this.update(workspaceId, id, { body: snapshot.body });
  }

  async remove(workspaceId: string, id: string): Promise<boolean> {
    return this.repo.remove(workspaceId, id);
  }
}
