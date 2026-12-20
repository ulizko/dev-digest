import type { SmartDiffRole } from '@devdigest/shared';

export const SMART_DIFF_ROLE_ORDER: readonly SmartDiffRole[] = ['core', 'tests', 'wiring', 'docs', 'boilerplate'];

export const CLASSIFY_RULES: { role: SmartDiffRole; patterns: RegExp[] }[] = [
  {
    role: 'boilerplate',
    patterns: [
      /\.lock$/,
      /(^|\/)(pnpm-lock\.yaml|package-lock\.json)$/,
      /(^|\/)(dist|build|__snapshots__)\//,
      /\.snap$/,
      /\.min\.js$/,
      /\.generated\.[^/]+$/,
    ],
  },
  {
    role: 'tests',
    patterns: [/\.(test|spec)\.[^/]+$/, /(^|\/)(e2e|test|tests|__tests__)\//],
  },
  {
    role: 'wiring',
    patterns: [
      /(^|\/)(package\.json|index\.[cm]?[jt]sx?)$/,
      /(^|\/)(\.github|\.claude)\//,
      /(^|\/)tsconfig[^/]*\.json$/,
      /(^|\/)\.eslintrc[^/]*$/,
      /(^|\/)\.env[^/]*$/,
      /(^|\/)docker-compose[^/]*$/,
      /(^|\/)[^/]+\.config\.[^/]+$/,
    ],
  },
  {
    role: 'docs',
    patterns: [
      /\.mdx?$/i,
      /(^|\/)docs\//,
      /(^|\/)(README|LICENSE|CHANGELOG)[^/]*$/,
    ],
  },
];
