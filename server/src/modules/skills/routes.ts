import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { SkillType } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { NotFoundError } from '../../platform/errors.js';
import { SKILL_LIMITS } from './constants.js';
import { SkillsService } from './service.js';

// The name lands in the prompt as `### <name>`: one line, no control characters.
const SkillName = z
  .string()
  .trim()
  .min(1)
  .max(SKILL_LIMITS.name)
  .regex(/^[^\p{Cc}\p{Zl}\p{Zp}]+$/u, 'Name must be a single line');
const CreateSkillBody = z.object({
  name: SkillName,
  description: z.string().trim().min(1).max(SKILL_LIMITS.description),
  type: SkillType,
  body: z.string().min(1).max(SKILL_LIMITS.body),
});

const ImportPreviewBody = z.object({
  filename: z.string().min(1).max(255),
  content_base64: z.string().min(1).base64(),
});

const UpdateSkillBody = CreateSkillBody.partial()
  .extend({ enabled: z.boolean().optional() })
  .refine((b) => Object.keys(b).length > 0, { message: 'Provide at least one field to update' });

export default async function skillsRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new SkillsService(app.container);

  app.get('/skills', async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.list(workspaceId);
  });

  app.get('/skills/:id', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    const skill = await service.get(workspaceId, req.params.id);
    if (!skill) throw new NotFoundError('Skill not found');
    return skill;
  });

  app.post('/skills', { schema: { body: CreateSkillBody } }, async (req, reply) => {
    const { workspaceId } = await getContext(app.container, req);
    const skill = await service.create(workspaceId, req.body);
    return reply.code(201).send(skill);
  });

  app.post('/skills/import/preview', { schema: { body: ImportPreviewBody } }, async (req) => {
    await getContext(app.container, req);
    return service.previewImport(req.body.filename, req.body.content_base64);
  });

  app.post('/skills/import', { schema: { body: CreateSkillBody } }, async (req, reply) => {
    const { workspaceId } = await getContext(app.container, req);
    const skill = await service.importSkill(workspaceId, req.body);
    return reply.code(201).send(skill);
  });

  app.put('/skills/:id', { schema: { params: IdParams, body: UpdateSkillBody } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    const skill = await service.update(workspaceId, req.params.id, req.body);
    if (!skill) throw new NotFoundError('Skill not found');
    return skill;
  });

  app.delete('/skills/:id', { schema: { params: IdParams } }, async (req, reply) => {
    const { workspaceId } = await getContext(app.container, req);
    if (!(await service.remove(workspaceId, req.params.id))) throw new NotFoundError('Skill not found');
    return reply.code(204).send();
  });
}
