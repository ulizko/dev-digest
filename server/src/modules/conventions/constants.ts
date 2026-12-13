/** Repo-root config files sampled alongside the top-ranked sources. */
export const CONFIG_FILES = [
  '.eslintrc',
  '.eslintrc.json',
  '.eslintrc.js',
  '.eslintrc.cjs',
  'eslint.config.js',
  'eslint.config.mjs',
  'tsconfig.json',
  '.prettierrc',
  '.prettierrc.json',
  'prettier.config.js',
  '.editorconfig',
] as const;

export const SAMPLE_FILES = 12;
export const SAMPLE_MAX_LINES = 200;
export const SAMPLE_MAX_CHARS = 8000;

export const MAX_CANDIDATES = 15;
export const SNIPPET_MIN_CHARS = 10;
export const SNIPPET_MAX_LINES = 15;
export const SNIPPET_MAX_CHARS = 2000;
export const RULE_MAX = 500;
