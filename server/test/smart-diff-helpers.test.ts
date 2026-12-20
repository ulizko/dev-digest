import { describe, it, expect } from 'vitest';
import { SmartDiffRole } from '@devdigest/shared';
import { classifyFile } from '../src/modules/smart-diff/helpers.js';
import { SMART_DIFF_ROLE_ORDER } from '../src/modules/smart-diff/constants.js';

describe('SMART_DIFF_ROLE_ORDER', () => {
  it('is core, tests, wiring, docs, boilerplate', () => {
    expect([...SMART_DIFF_ROLE_ORDER]).toEqual(['core', 'tests', 'wiring', 'docs', 'boilerplate']);
  });

  it('lists every contract role exactly once', () => {
    expect([...SMART_DIFF_ROLE_ORDER].sort()).toEqual([...SmartDiffRole.options].sort());
  });
});

describe('classifyFile', () => {
  const cases: [string, string][] = [
    // wiring
    ['package.json', 'wiring'],
    ['client/package.json', 'wiring'],
    ['client/src/foo/index.ts', 'wiring'],
    ['server/src/index.ts', 'wiring'],
    ['.github/workflows/ci.yml', 'wiring'],
    ['tsconfig.base.json', 'wiring'],
    ['.env.local', 'wiring'],
    ['docker-compose.dev.yml', 'wiring'],
    ['vite.config.ts', 'wiring'],
    ['client/.eslintrc.json', 'wiring'],
    // boilerplate
    ['server/pnpm-lock.yaml', 'boilerplate'],
    ['package-lock.json', 'boilerplate'],
    ['yarn.lock', 'boilerplate'],
    ['Cargo.lock', 'boilerplate'],
    ['Gemfile.lock', 'boilerplate'],
    ['src/foo.snap', 'boilerplate'],
    ['dist/app.js', 'boilerplate'],
    ['server/build/x.js', 'boilerplate'],
    ['a.min.js', 'boilerplate'],
    ['x.generated.ts', 'boilerplate'],
    // tests
    ['src/x.spec.ts', 'tests'],
    ['server/test/a.it.test.ts', 'tests'],
    ['src/test/util.ts', 'tests'],
    ['client/src/a.test.tsx', 'tests'],
    // docs
    ['README', 'docs'],
    ['docs/x.png', 'docs'],
    ['LICENSE', 'docs'],
    ['CHANGELOG.md', 'docs'],
    ['server/specs/M9-smart-diff.md', 'docs'],
    // core
    ['src/config.ts', 'core'],
    ['server/src/modules/blast/service.ts', 'core'],
    ['client/public/logo.svg', 'core'],
    ['client/src/index.css', 'core'],
  ];

  it.each(cases)('%s -> %s', (path, role) => {
    expect(classifyFile(path)).toBe(role);
  });

  describe('deliberate rule-order decisions', () => {
    it('snapshots rule is above tests: src/__tests__/__snapshots__/x.snap -> boilerplate', () => {
      expect(classifyFile('src/__tests__/__snapshots__/x.snap')).toBe('boilerplate');
    });

    it('.claude/** rule is above docs: .claude/skills/security/SKILL.md -> wiring', () => {
      expect(classifyFile('.claude/skills/security/SKILL.md')).toBe('wiring');
    });

    it('e2e/** rule is above docs: e2e/README.md -> tests', () => {
      expect(classifyFile('e2e/README.md')).toBe('tests');
    });
  });
});
