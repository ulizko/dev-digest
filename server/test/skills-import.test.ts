import { describe, it, expect } from 'vitest';
import { parseSkillFile } from '../src/modules/skills/import.js';
import { ValidationError } from '../src/platform/errors.js';
import { makeZip } from './helpers/zip.js';

const md = (text: string) => Buffer.from(text);

describe('parseSkillFile — markdown', () => {
  it('reads name and description from frontmatter and strips quotes', () => {
    const preview = parseSkillFile(
      'whatever.md',
      md(`---\nname: "edge-cases"\ndescription: 'Use when a diff adds a branch.'\n---\n\n# Edge cases\nCheck empty lists.\n`),
    );
    expect(preview).toEqual({
      name: 'edge-cases',
      description: 'Use when a diff adds a branch.',
      type: 'custom',
      body: '# Edge cases\nCheck empty lists.',
      ignored: [],
    });
  });

  it('falls back to the first heading, then to the file name', () => {
    expect(parseSkillFile('x.md', md('Intro\n# Over mocking\nRule')).name).toBe('Over mocking');
    expect(parseSkillFile('flaky-tests.md', md('Just a rule.')).name).toBe('flaky-tests');
    expect(parseSkillFile('flaky-tests.md', md('Just a rule.')).description).toBe('');
  });

  it('does not close frontmatter on a longer dash line', () => {
    const text = '---\nname: x\n----\nBody';
    expect(parseSkillFile('rule.md', md(text))).toMatchObject({ name: 'rule', body: text });
  });

  it('does not take a heading from a bare "#" line', () => {
    expect(parseSkillFile('rule.md', md('#\nCheck empty lists.')).name).toBe('rule');
  });

  it('strips an empty frontmatter block', () => {
    expect(parseSkillFile('rule.md', md('---\n---\nCheck empty lists.'))).toMatchObject({
      name: 'rule',
      body: 'Check empty lists.',
    });
  });

  it('rejects invalid UTF-8', () => {
    expect(() => parseSkillFile('x.md', Buffer.from([0x23, 0x20, 0xff, 0xfe]))).toThrow(ValidationError);
  });

  it('rejects an empty body', () => {
    expect(() => parseSkillFile('x.md', md('---\nname: a\n---\n  \n'))).toThrow(ValidationError);
  });

  it('rejects a body over 50 000 characters', () => {
    expect(() => parseSkillFile('x.md', md('b'.repeat(50_001)))).toThrow(/50 000/);
  });

  it('rejects other extensions and files over 512 KB', () => {
    expect(() => parseSkillFile('x.txt', md('# x'))).toThrow(ValidationError);
    expect(() => parseSkillFile('x.md', Buffer.alloc(512 * 1024 + 1, 'a'))).toThrow(/512 KB/);
  });
});

describe('parseSkillFile — zip', () => {
  it('imports only SKILL.md and never extracts the rest', () => {
    // run.sh carries a broken CRC: extracting it would throw, so a pass proves it was skipped.
    const archive = makeZip([
      { path: 'uncovered-branches/SKILL.md', data: 'Flag untested else paths.' },
      { path: 'uncovered-branches/scripts/run.sh', data: 'rm -rf /', crc: 1 },
    ]);
    expect(parseSkillFile('bundle.zip', archive)).toMatchObject({
      name: 'uncovered-branches',
      body: 'Flag untested else paths.',
      ignored: ['uncovered-branches/scripts/run.sh'],
    });
  });

  it('names a zip skill after its folder even when SKILL.md has a heading', () => {
    const archive = makeZip([{ path: 'over-mocking/SKILL.md', data: '# Over mocking\nRule' }]);
    expect(parseSkillFile('bundle.zip', archive).name).toBe('over-mocking');
  });

  it('picks the shallowest SKILL.md, case-insensitively', () => {
    const archive = makeZip([
      { path: 'a/b/SKILL.md', data: 'deep' },
      { path: 'a/skill.md', data: 'shallow' },
    ]);
    expect(parseSkillFile('a.zip', archive).body).toBe('shallow');
  });

  it('rejects two SKILL.md files at the same depth', () => {
    const archive = makeZip([
      { path: 'x/SKILL.md', data: 'one' },
      { path: 'y/SKILL.md', data: 'two' },
    ]);
    expect(() => parseSkillFile('a.zip', archive)).toThrow(/more than one SKILL.md/);
  });

  it('rejects an archive without SKILL.md', () => {
    expect(() => parseSkillFile('a.zip', makeZip([{ path: 'README.md', data: '# x' }]))).toThrow(/SKILL.md/);
  });

  it('uses the archive name when SKILL.md sits at the root without a name', () => {
    expect(parseSkillFile('over-mocking.zip', makeZip([{ path: 'SKILL.md', data: 'Rule' }])).name).toBe(
      'over-mocking',
    );
  });
});
