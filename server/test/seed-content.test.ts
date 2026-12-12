import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { API_CONTRACT_REVIEWER_PROMPT, TEST_QUALITY_REVIEWER_PROMPT } from '../src/db/seed-prompts.js';
import { API_CONTRACT_SKILLS } from '../src/db/seed-skills.js';

const doc = (path: string) => readFileSync(new URL(`../../docs/${path}`, import.meta.url), 'utf8');

describe('seed content matches docs/', () => {
  it.each([
    ['test-quality-reviewer', TEST_QUALITY_REVIEWER_PROMPT],
    ['api-contract-reviewer', API_CONTRACT_REVIEWER_PROMPT],
  ])('%s prompt', (name, prompt) => {
    expect(prompt).toBe(doc(`agent-prompts/${name}.md`).trimEnd());
  });

  it.each(API_CONTRACT_SKILLS.map((s) => [s.name, s] as const))('%s skill', (name, skill) => {
    const [, frontmatter, body] = doc(`skills/api-contract/${name}.md`).match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/)!;
    expect(frontmatter).toBe(`name: ${name}\ndescription: ${skill.description}`);
    expect(skill.body.trim()).toBe(body!.trim());
  });
});
