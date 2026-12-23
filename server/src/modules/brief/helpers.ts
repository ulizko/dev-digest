import { z } from 'zod';
import { Risk, type BlastRadius, type BriefFocusItem, type RiskSeverity } from '@devdigest/shared';
import { MAX_REVIEW_FOCUS, MAX_RISKS } from './constants.js';

/** Removes what jsonb rejects: NUL and lone surrogates (paired ones are one code point under /u). */
export function cleanText(text: string): string {
  return text.replace(/[\0\uD800-\uDFFF]/gu, '').trim();
}

/** What the model is asked for. No list limits: extra items are cut here, not refused. */
export const BriefAnswer = z.object({
  summary: z.string().refine((s) => cleanText(s) !== '', 'summary is empty'),
  risks: z.array(Risk),
  review_focus: z.array(z.object({ file: z.string(), line: z.number().int(), reason: z.string() })),
});
export type BriefAnswer = z.infer<typeof BriefAnswer>;

/** Added lines; for a patch that only deletes, the old numbers; null when nothing is known. */
export function changedLines(patch: string | null | undefined): number[] | null {
  const added: number[] = [];
  const deleted: number[] = [];
  let oldNo = 0;
  let newNo = 0;
  let inHunk = false;
  for (const line of (patch ?? '').split('\n')) {
    const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
    if (header) {
      oldNo = Number(header[1]);
      newNo = Number(header[2]);
      inHunk = true;
    } else if (!inHunk || line.startsWith('\\')) {
      continue;
    } else if (line.startsWith('+')) {
      added.push(newNo++);
    } else if (line.startsWith('-')) {
      deleted.push(oldNo++);
    } else {
      oldNo++;
      newNo++;
    }
  }
  const lines = added.length > 0 ? added : deleted;
  return lines.length > 0 ? lines : null;
}

const SEVERITY_ORDER: Record<RiskSeverity, number> = { high: 0, medium: 1, low: 2 };

const nearest = (lines: number[], target: number) =>
  lines.reduce((best, line) => {
    const delta = Math.abs(line - target) - Math.abs(best - target);
    return delta < 0 || (delta === 0 && line < best) ? line : best;
  });

/** Keeps only what can be verified against the PR files and the Blast radius map. */
export function verifyAnswer(
  answer: BriefAnswer,
  files: { path: string; patch?: string | null }[],
  map: Pick<BlastRadius, 'downstream'>,
): { risks: Risk[]; reviewFocus: BriefFocusItem[]; dropped: number } {
  const prFiles = new Map(files.map((f) => [f.path, changedLines(f.patch)]));
  const callerLines = new Map<string, Set<number>>();
  for (const caller of map.downstream.flatMap((d) => d.callers)) {
    callerLines.set(caller.file, (callerLines.get(caller.file) ?? new Set()).add(caller.line));
  }
  let dropped = 0;

  const risks: Risk[] = [];
  for (const risk of answer.risks) {
    const title = cleanText(risk.title);
    const explanation = cleanText(risk.explanation);
    const named = [...new Set(risk.file_refs.map(cleanText))];
    const known = named.filter((path) => prFiles.has(path) || callerLines.has(path));
    dropped += named.length - known.length;
    if (!title || !explanation || known.length === 0) dropped++;
    else risks.push({ kind: cleanText(risk.kind), title, explanation, severity: risk.severity, file_refs: known });
  }

  const focus = new Map<string, BriefFocusItem>();
  for (const item of answer.review_focus) {
    const file = cleanText(item.file);
    const reason = cleanText(item.reason);
    let line: number | undefined;
    if (prFiles.has(file)) {
      const changed = prFiles.get(file);
      if (changed) line = nearest(changed, item.line);
    } else if (callerLines.get(file)?.has(item.line)) {
      line = item.line;
    }
    const key = `${file}:${line}`;
    if (!reason || line === undefined || line < 1 || focus.has(key)) dropped++;
    else focus.set(key, { file, line, reason });
  }

  risks.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  return {
    risks: risks.slice(0, MAX_RISKS),
    reviewFocus: [...focus.values()].slice(0, MAX_REVIEW_FOCUS),
    dropped,
  };
}
