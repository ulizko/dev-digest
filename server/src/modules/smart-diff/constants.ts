export const SMART_DIFF_ROLE_ORDER = ['core', 'tests', 'wiring', 'docs', 'boilerplate'] as const;

export type SmartDiffRoleName = (typeof SMART_DIFF_ROLE_ORDER)[number];

export const CLASSIFY_RULES: { role: SmartDiffRoleName; patterns: RegExp[] }[] = [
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
