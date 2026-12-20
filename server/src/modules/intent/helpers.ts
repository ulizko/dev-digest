import { createHash } from 'node:crypto';
import { z } from 'zod';
import { wrapUntrusted } from '@devdigest/reviewer-core';
import {
  IntentCategory,
  type ChatMessage,
  type IntentConfidence,
  type IntentSource,
  type IntentSourceKind,
  type IntentSourceNote,
  type IntentWarning,
  type PrIntent,
} from '@devdigest/shared';
import {
  INTENT_PROMPT_VERSION,
  INTENT_SYSTEM_PROMPT,
  MAX_BRANCH_CHARS,
  MAX_COMMITS,
  MAX_COMMIT_CHARS,
  MAX_DESCRIPTION_CHARS,
  MAX_DOCS,
  MAX_DOC_CHARS,
  MAX_DOC_PATH_CHARS,
  MAX_EXTERNAL_LINKS,
  MAX_ISSUES,
  MAX_ISSUE_CHARS,
  MAX_PATHS,
  MAX_REF_CHARS,
  MAX_SCOPE_ITEMS,
  MAX_SCOPE_ITEM_CHARS,
  MAX_SUMMARY_CHARS,
  MAX_TITLE_CHARS,
  MIN_DESCRIPTION_CHARS,
} from './constants.js';

export const PrIntentClassification = z.object({
  category: IntentCategory,
  summary: z.string().refine((s) => /\S/.test(s), 'summary is blank'),
  in_scope: z.array(z.string()),
  out_of_scope: z.array(z.string()),
  injection_suspected: z.boolean(),
});
export type PrIntentClassification = z.infer<typeof PrIntentClassification>;

export type IntentDraft = Pick<
  PrIntent,
  'category' | 'confidence' | 'intent' | 'in_scope' | 'out_of_scope' | 'sources' | 'warnings'
>;

export interface RawDoc {
  kind: 'spec' | 'issue';
  ref: string;
  text: string | null;
  note: IntentSourceNote | null;
}

export interface IntentEvidence {
  title: string;
  description: string;
  hasDescription: boolean;
  branch: string;
  commits: string[];
  paths: string[];
  docs: { kind: 'spec' | 'issue'; ref: string; text: string }[];
  sources: IntentSource[];
  warnings: IntentWarning[];
  truncated: { kind: IntentSourceKind; orig: number; kept: number }[];
}

export interface EvidenceInput {
  title: string;
  body: string;
  branch: string;
  commits: string[];
  paths: string[];
  docs: RawDoc[];
  external: string[];
}

const COMMENT_BLOCK = /<!--[\s\S]*?-->/g;
const DOC_PATH = /^[A-Za-z0-9_][A-Za-z0-9_./-]*\.md$/;
const CATEGORY_PREFIX = 'feat|fix|refactor|perf|docs|test|build|ci|chore|style|revert';
const CONVENTIONAL = new RegExp(`^(${CATEGORY_PREFIX})(\\([^)]*\\))?!?:`, 'i');
const BRANCH_PREFIX = new RegExp(`^(${CATEGORY_PREFIX}|feature|bugfix|hotfix)[/-]`, 'i');
const BRANCH_ALIAS: Record<string, IntentCategory> = { feature: 'feat', bugfix: 'fix', hotfix: 'fix' };

export function sanitizeText(s: string, max: number): string {
  return s.replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, (c) => (c === '\n' || c === '\t' ? c : '')).slice(0, max);
}

function stripComments(body: string): string {
  return body.replace(COMMENT_BLOCK, '');
}

const TEMPLATE_LINE = /^\s*(#{1,6}\s.*|[-*]\s+\[[ xX]\].*|[\w ]+:\s*)$/gm;

export function hasDocumentation(body: string): boolean {
  return stripComments(body).replace(TEMPLATE_LINE, '').replace(/\s/g, '').length >= MIN_DESCRIPTION_CHARS;
}

export function extractIssueRefs(body: string, prNumber: number, owner: string, name: string): number[] {
  const text = stripComments(body);
  const found: number[] = [];
  const add = (ref: string) => {
    const n = Number(ref);
    if (n !== prNumber && !found.includes(n)) found.push(n);
  };
  for (const m of text.matchAll(/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)[:\s]+#(\d{1,9})\b/gi)) add(m[1]!);
  for (const m of text.matchAll(/(?<![\w/&])#(\d{1,9})\b/g)) add(m[1]!);
  for (const m of text.matchAll(/\bhttps?:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/issues\/(\d{1,9})\b/gi)) {
    if (m[1]!.toLowerCase() === owner.toLowerCase() && m[2]!.toLowerCase() === name.toLowerCase()) add(m[3]!);
  }
  return found.slice(0, MAX_ISSUES);
}

export function isSafeDocPath(path: string): boolean {
  return path.length <= MAX_DOC_PATH_CHARS && DOC_PATH.test(path) && !path.includes('..');
}

function sameRepoBlobPath(url: URL, owner: string, name: string, branch: string): string | null {
  const [, o, n, kind, ...rest] = url.pathname.split('/');
  if (o?.toLowerCase() !== owner.toLowerCase() || n?.toLowerCase() !== name.toLowerCase()) return null;
  if (kind !== 'blob' || rest.length < 2) return null;
  let refAndPath: string;
  try {
    refAndPath = decodeURIComponent(rest.join('/'));
  } catch {
    return null;
  }
  if (branch && refAndPath.startsWith(`${branch}/`)) return refAndPath.slice(branch.length + 1);
  return refAndPath.slice(refAndPath.indexOf('/') + 1);
}

export function extractDocLinks(
  body: string,
  owner: string,
  name: string,
  branch = '',
): { docs: string[]; external: string[] } {
  const text = stripComments(body);
  const docs: string[] = [];
  const external: string[] = [];
  const addDoc = (p: string) => {
    if (isSafeDocPath(p) && !docs.includes(p)) docs.push(p);
  };

  for (const raw of text.match(/https?:\/\/[^\s<>)\]"']+/g) ?? []) {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      continue;
    }
    const isGithub = url.hostname === 'github.com' || url.hostname === 'www.github.com';
    const sameRepo = isGithub && sameRepoBlobPath(url, owner, name, branch);
    if (sameRepo) {
      addDoc(sameRepo);
      continue;
    }
    const [, o, n] = url.pathname.split('/');
    if (isGithub && o?.toLowerCase() === owner.toLowerCase() && n?.toLowerCase() === name.toLowerCase()) continue;
    const ref = `${url.hostname}${url.pathname}`.slice(0, MAX_REF_CHARS);
    if (!external.includes(ref)) external.push(ref);
  }

  const withoutUrls = text.replace(/https?:\/\/[^\s<>)\]"']+/g, ' ');
  for (const m of withoutUrls.matchAll(/(?<![\w./-])([A-Za-z0-9_][A-Za-z0-9_./-]*\.md)(?![\w/-]|\.\w)/g)) {
    addDoc(m[1]!);
  }

  return { docs: docs.slice(0, MAX_DOCS), external: external.slice(0, MAX_EXTERNAL_LINKS) };
}

export function conventionalCategory(title: string, commits: string[], branch: string): IntentCategory {
  for (const subject of [title, ...commits]) {
    const m = CONVENTIONAL.exec(subject.trim());
    if (m) return m[1]!.toLowerCase() as IntentCategory;
  }
  const b = BRANCH_PREFIX.exec(branch.trim());
  if (b) {
    const word = b[1]!.toLowerCase();
    return BRANCH_ALIAS[word] ?? (word as IntentCategory);
  }
  return 'unknown';
}

export function assembleEvidence(input: EvidenceInput): IntentEvidence {
  const truncated: IntentEvidence['truncated'] = [];
  const sources: IntentSource[] = [];
  const docs: IntentEvidence['docs'] = [];
  const warnings: IntentWarning[] = [];

  for (const doc of input.docs) {
    if (doc.text === null) {
      sources.push({ kind: doc.kind, ref: doc.ref, used: false, note: doc.note });
      if (doc.kind === 'spec' && doc.note === 'not_found') warnings.push('doc_not_found');
      continue;
    }
    const cap = doc.kind === 'spec' ? MAX_DOC_CHARS : MAX_ISSUE_CHARS;
    const text = sanitizeText(doc.text, cap).trim();
    const wasTruncated = doc.text.length > cap;
    if (wasTruncated) truncated.push({ kind: doc.kind, orig: doc.text.length, kept: cap });
    const used = text.length > 0;
    if (used) docs.push({ kind: doc.kind, ref: doc.ref, text });
    sources.push({
      kind: doc.kind,
      ref: doc.ref,
      used,
      note: doc.note ?? (wasTruncated ? 'truncated' : null),
    });
  }

  const hasDescription = hasDocumentation(input.body);
  const rawDescription = stripComments(input.body);
  if (rawDescription.length > MAX_DESCRIPTION_CHARS) {
    truncated.push({ kind: 'description', orig: rawDescription.length, kept: MAX_DESCRIPTION_CHARS });
  }
  const description = sanitizeText(rawDescription, MAX_DESCRIPTION_CHARS).trim();
  const title = sanitizeText(input.title, MAX_TITLE_CHARS).trim();
  const branch = sanitizeText(input.branch, MAX_BRANCH_CHARS).trim();
  const commits = input.commits.slice(0, MAX_COMMITS).map((c) => sanitizeText(c, MAX_COMMIT_CHARS).trim());
  const paths = input.paths.slice(0, MAX_PATHS).map((p) => sanitizeText(p, MAX_REF_CHARS));

  sources.push(
    { kind: 'description', ref: 'description', used: description.length > 0, note: null },
    { kind: 'title', ref: 'title', used: title.length > 0, note: null },
    { kind: 'commits', ref: `${commits.length} commit(s)`, used: commits.length > 0, note: null },
    { kind: 'branch', ref: branch || 'branch', used: branch.length > 0, note: null },
    { kind: 'paths', ref: `${paths.length} path(s)`, used: paths.length > 0, note: null },
  );
  for (const ref of input.external) {
    sources.push({ kind: 'external_link', ref, used: false, note: 'not_fetched_policy' });
  }

  if (!hasDescription) warnings.push('no_description');
  if (input.external.length > 0) warnings.push('external_links_skipped');

  return { title, description, hasDescription, branch, commits, paths, docs, sources, warnings, truncated };
}

export function buildIntentMessages(evidence: IntentEvidence): ChatMessage[] {
  const blocks: string[] = [];
  const counters: Record<string, number> = {};
  const next = (kind: string) => `${kind}-${(counters[kind] = (counters[kind] ?? -1) + 1)}`;

  for (const doc of evidence.docs) blocks.push(wrapUntrusted(next(doc.kind), `ref: ${doc.ref}\n\n${doc.text}`));
  if (evidence.description) blocks.push(wrapUntrusted('description', evidence.description));
  if (evidence.title) blocks.push(wrapUntrusted('title', evidence.title));
  if (evidence.branch) blocks.push(wrapUntrusted('branch', evidence.branch));
  if (evidence.commits.length > 0) blocks.push(wrapUntrusted('commits', evidence.commits.join('\n')));
  if (evidence.paths.length > 0) blocks.push(wrapUntrusted('paths', evidence.paths.join('\n')));

  return [
    { role: 'system', content: INTENT_SYSTEM_PROMPT },
    { role: 'user', content: `${blocks.join('\n\n')}\n\nClassify why this pull request exists.` },
  ];
}

function cleanList(items: string[]): string[] {
  return items
    .slice(0, MAX_SCOPE_ITEMS)
    .map((i) => sanitizeText(i, MAX_SCOPE_ITEM_CHARS).trim())
    .filter((i) => i.length > 0);
}

export function deriveConfidence(
  evidence: IntentEvidence,
  classification: PrIntentClassification | null,
): IntentConfidence {
  if (!classification || classification.category === 'unknown' || classification.injection_suspected) {
    return 'low';
  }
  const directDoc = evidence.sources.some(
    (s) => s.used && (s.kind === 'spec' || s.kind === 'issue') && s.note !== 'from_clone_default_branch',
  );
  if (directDoc) return 'high';
  return evidence.docs.length > 0 || evidence.hasDescription ? 'medium' : 'low';
}

export function composeIntent(evidence: IntentEvidence, classification: PrIntentClassification): IntentDraft {
  const warnings = [...evidence.warnings];
  if (classification.injection_suspected) warnings.push('injection_suspected');
  return {
    category: classification.category,
    confidence: deriveConfidence(evidence, classification),
    intent: sanitizeText(classification.summary, MAX_SUMMARY_CHARS).trim(),
    in_scope: cleanList(classification.in_scope),
    out_of_scope: cleanList(classification.out_of_scope),
    sources: evidence.sources,
    warnings,
  };
}

export function fallbackIntent(
  evidence: IntentEvidence,
  warning: 'classifier_unavailable' | 'classifier_invalid',
): IntentDraft {
  return {
    category: conventionalCategory(evidence.title, evidence.commits, evidence.branch),
    confidence: 'low',
    intent: evidence.title,
    in_scope: [],
    out_of_scope: [],
    sources: evidence.sources,
    warnings: [...evidence.warnings, warning],
  };
}

export function inputHash(messages: ChatMessage[], model: string): string {
  return createHash('sha256')
    .update(JSON.stringify({ v: INTENT_PROMPT_VERSION, model, messages }))
    .digest('hex');
}
