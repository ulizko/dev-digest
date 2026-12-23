import type { DocumentAttachments, ProjectDocument, UnusableReason } from "@devdigest/shared";

export interface AttachmentRow {
  path: string;
  type?: string;
  /** Index in the attached order; null when not attached. */
  position: number | null;
  /** Why the document cannot go into a prompt; absent when it can. */
  reason?: UnusableReason;
  tokens?: number;
}

/** Attached documents in their order, then the others by path. */
export function buildRows(
  documents: ProjectDocument[],
  attachments: DocumentAttachments["attachments"],
): AttachmentRow[] {
  const byPath = new Map(documents.map((d) => [d.path, d]));
  const attached = attachments.map((a, position): AttachmentRow => ({
    path: a.path,
    type: byPath.get(a.path)?.type,
    position,
    reason: a.state === "usable" ? undefined : (a.reason ?? "not_found"),
    tokens: a.tokens,
  }));
  const taken = new Set(attachments.map((a) => a.path));
  const others = documents
    .filter((d) => !taken.has(d.path))
    .sort((a, b) => a.path.localeCompare(b.path))
    .map((d): AttachmentRow => ({
      path: d.path,
      type: d.type,
      position: null,
      reason: d.state === "too_large" ? "too_large" : undefined,
      tokens: d.tokens,
    }));
  return [...attached, ...others];
}
