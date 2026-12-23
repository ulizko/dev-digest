import { z } from 'zod';

/**
 * PR Brief building blocks: Intent, Blast radius, Risks, PR History,
 * Smart Diff, and the PR Brief.
 */

// ---- Intent ----
export const Intent = z.object({
  intent: z.string(),
  in_scope: z.array(z.string()),
  out_of_scope: z.array(z.string()),
});
export type Intent = z.infer<typeof Intent>;

export const IntentCategory = z.enum([
  'feat',
  'fix',
  'refactor',
  'perf',
  'docs',
  'test',
  'build',
  'ci',
  'chore',
  'style',
  'revert',
  'unknown',
]);
export type IntentCategory = z.infer<typeof IntentCategory>;

export const IntentConfidence = z.enum(['high', 'medium', 'low']);
export type IntentConfidence = z.infer<typeof IntentConfidence>;

export const IntentSourceKind = z.enum([
  'spec',
  'issue',
  'description',
  'title',
  'commits',
  'branch',
  'paths',
  'external_link',
]);
export type IntentSourceKind = z.infer<typeof IntentSourceKind>;

export const IntentSourceNote = z.enum([
  'truncated',
  'not_found',
  'github_unavailable',
  'from_clone_default_branch',
  'not_fetched_policy',
]);
export type IntentSourceNote = z.infer<typeof IntentSourceNote>;

export const IntentSource = z.object({
  kind: IntentSourceKind,
  ref: z.string().max(300),
  used: z.boolean(),
  note: IntentSourceNote.nullable(),
});
export type IntentSource = z.infer<typeof IntentSource>;

export const IntentWarning = z.enum([
  'no_description',
  'classifier_unavailable',
  'classifier_invalid',
  'injection_suspected',
  'external_links_skipped',
  'doc_not_found',
]);
export type IntentWarning = z.infer<typeof IntentWarning>;

export const PrIntent = Intent.extend({
  category: IntentCategory,
  confidence: IntentConfidence,
  sources: z.array(IntentSource),
  warnings: z.array(IntentWarning),
  model: z.string().nullable(),
  cost_usd: z.number().nullable(),
  head_sha: z.string(),
  computed_at: z.string(),
});
export type PrIntent = z.infer<typeof PrIntent>;

export const PrIntentResponse = z.object({
  intent: PrIntent.nullable(),
  stale: z.boolean(),
});
export type PrIntentResponse = z.infer<typeof PrIntentResponse>;

// ---- Blast radius ----
export const ChangedSymbol = z.object({
  name: z.string(),
  file: z.string(),
  kind: z.string(),
});
export type ChangedSymbol = z.infer<typeof ChangedSymbol>;

export const BlastCaller = z.object({
  name: z.string(),
  file: z.string(),
  line: z.number().int(),
  endpoints: z.array(z.string()).optional(),
  crons: z.array(z.string()).optional(),
});
export type BlastCaller = z.infer<typeof BlastCaller>;

export const DownstreamImpact = z.object({
  symbol: z.string(),
  file: z.string(),
  callers: z.array(BlastCaller),
  endpoints_affected: z.array(z.string()),
  crons_affected: z.array(z.string()),
});
export type DownstreamImpact = z.infer<typeof DownstreamImpact>;

export const BlastRadius = z.object({
  changed_symbols: z.array(ChangedSymbol),
  downstream: z.array(DownstreamImpact),
  summary: z.string(),
});
export type BlastRadius = z.infer<typeof BlastRadius>;

export const BlastDegradedReason = z.enum([
  'flag_off',
  'index_failed',
  'index_partial',
  'repo_too_large',
  'no_data',
]);
export type BlastDegradedReason = z.infer<typeof BlastDegradedReason>;

export const BlastRadiusResponse = BlastRadius.extend({
  sha: z.string().min(1).nullable(),
  degraded: z.boolean(),
  reason: BlastDegradedReason.nullable(),
}).refine((b) => b.degraded === (b.reason !== null), {
  message: 'reason is set exactly when degraded',
});
export type BlastRadiusResponse = z.infer<typeof BlastRadiusResponse>;

// ---- Risks ----
export const RiskSeverity = z.enum(['high', 'medium', 'low']);
export type RiskSeverity = z.infer<typeof RiskSeverity>;

export const Risk = z.object({
  kind: z.string(),
  title: z.string(),
  explanation: z.string(),
  severity: RiskSeverity,
  file_refs: z.array(z.string()),
});
export type Risk = z.infer<typeof Risk>;

export const Risks = z.object({
  risks: z.array(Risk),
});
export type Risks = z.infer<typeof Risks>;

// ---- PR History ----
export const PrHistoryItem = z.object({
  pr_number: z.number().int(),
  title: z.string(),
  merged_at: z.string(),
  author: z.string(),
  files_overlap: z.array(z.string()),
  notes: z.string(),
});
export type PrHistoryItem = z.infer<typeof PrHistoryItem>;

export const PrHistory = z.object({
  history: z.array(PrHistoryItem),
});
export type PrHistory = z.infer<typeof PrHistory>;

export const PriorPr = PrHistoryItem.omit({ notes: true }).extend({ merged_at: z.string().datetime(), repo: z.string() });
export type PriorPr = z.infer<typeof PriorPr>;

export const PriorPrs = z.object({ history: z.array(PriorPr) });
export type PriorPrs = z.infer<typeof PriorPrs>;

// ---- Smart Diff ----
export const SmartDiffRole = z.enum(['core', 'tests', 'wiring', 'docs', 'boilerplate']);
export type SmartDiffRole = z.infer<typeof SmartDiffRole>;

export const SmartDiffFile = z.object({
  path: z.string(),
  pseudocode_summary: z.string().nullish(),
  additions: z.number().int(),
  deletions: z.number().int(),
  finding_lines: z.array(z.number().int()),
});
export type SmartDiffFile = z.infer<typeof SmartDiffFile>;

export const SmartDiffGroup = z.object({
  role: SmartDiffRole,
  files: z.array(SmartDiffFile),
});
export type SmartDiffGroup = z.infer<typeof SmartDiffGroup>;

export const ProposedSplit = z.object({
  name: z.string(),
  files: z.array(z.string()),
});
export type ProposedSplit = z.infer<typeof ProposedSplit>;

export const SmartDiff = z.object({
  groups: z.array(SmartDiffGroup),
  split_suggestion: z.object({
    too_big: z.boolean(),
    total_lines: z.number().int(),
    proposed_splits: z.array(ProposedSplit),
  }),
});
export type SmartDiff = z.infer<typeof SmartDiff>;

// ---- PR Brief (pr_brief.json) ----
export const BriefFocusItem = z.object({
  file: z.string(),
  line: z.number().int().min(1),
  reason: z.string().min(1),
});
export type BriefFocusItem = z.infer<typeof BriefFocusItem>;

export const BriefNote = z.object({
  about: z.enum([
    'intent',
    'blast',
    'documents',
    'description',
    'callers',
    'files',
    'line_ranges',
    'symbols',
  ]),
  what: z.enum([
    'missing',
    'incomplete',
    'other_commit',
    'no_review',
    'none_attached',
    'shortened',
    'omitted_budget',
    'unusable',
  ]),
  path: z.string().optional(),
  count: z.number().int().optional(),
});
export type BriefNote = z.infer<typeof BriefNote>;

export const PrBrief = z.object({
  summary: z.string().min(1),
  risks: z
    .array(
      Risk.extend({
        title: z.string().min(1),
        explanation: z.string().min(1),
        file_refs: z.array(z.string()).min(1),
      }),
    )
    .max(6),
  review_focus: z.array(BriefFocusItem).max(8),
  notes: z.array(BriefNote),
  head_sha: z.string(),
  model: z.string(),
  generated_at: z.string(),
  cost_usd: z.number().nullable(),
  tokens_in: z.number().int().nullable(),
  tokens_out: z.number().int().nullable(),
});
export type PrBrief = z.infer<typeof PrBrief>;

export const PrBriefResponse = z.object({
  brief: PrBrief.nullable(),
  outdated: z.boolean(),
});
export type PrBriefResponse = z.infer<typeof PrBriefResponse>;
