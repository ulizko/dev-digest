import { describe, it, expect } from 'vitest';
import { loadConfig } from '../src/platform/config.js';

const load = (value?: string) =>
  loadConfig(value === undefined ? {} : { PROJECT_CONTEXT_FOLDERS: value }).projectContextFolders;

describe('PROJECT_CONTEXT_FOLDERS', () => {
  it('defaults to specs, docs and insights when absent', () => {
    expect(load()).toEqual(['specs', 'docs', 'insights']);
  });

  it('takes custom names, trimmed and deduplicated', () => {
    expect(load(' adr , notes,adr')).toEqual(['adr', 'notes']);
  });

  it.each(['', ' ', 'docs,', 'docs,,specs', '.', '..', '/docs', 'a/b', 'a\\b', 'a\0b'])(
    'rejects %j at load, naming the setting',
    (value) => {
      expect(() => load(value)).toThrow(/PROJECT_CONTEXT_FOLDERS/);
    },
  );
});
