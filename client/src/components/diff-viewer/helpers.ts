/** Pure helpers for the DiffViewer. */
import { HUNK_HEADER_RE } from "./constants";

export interface Line {
  kind: "add" | "del" | "ctx" | "hunk";
  text: string;
  oldNo?: number;
  newNo?: number;
}

/** Where a jump into the diff lands: a file, and optionally a line of it. */
export interface DiffTarget {
  path: string;
  line?: number;
}

/** Index of the row showing `line` (-1 if none): new-side number, or the old one in a delete-only file. */
export function targetRowIndex(lines: Line[], line: number | undefined): number {
  if (line === undefined) return -1;
  const deleteOnly = !lines.some((l) => l.kind === "add") && lines.some((l) => l.kind === "del");
  return lines.findIndex((l) => (deleteOnly ? l.kind === "del" && l.oldNo === line : l.newNo === line));
}

/** Parse unified-diff patch text into renderable lines with old/new line numbers. */
export function parsePatch(patch: string | null | undefined): Line[] {
  if (!patch) return [];
  const out: Line[] = [];
  let oldNo = 0;
  let newNo = 0;
  for (const raw of patch.split("\n")) {
    if (raw.startsWith("\\")) continue; // "\ No newline at end of file" is not a line
    if (raw.startsWith("@@")) {
      const m = raw.match(HUNK_HEADER_RE);
      if (m) {
        oldNo = parseInt(m[1]!, 10);
        newNo = parseInt(m[2]!, 10);
      }
      out.push({ kind: "hunk", text: raw });
    } else if (raw.startsWith("+")) {
      out.push({ kind: "add", text: raw.slice(1), newNo });
      newNo++;
    } else if (raw.startsWith("-")) {
      out.push({ kind: "del", text: raw.slice(1), oldNo });
      oldNo++;
    } else {
      out.push({ kind: "ctx", text: raw.slice(raw.startsWith(" ") ? 1 : 0), oldNo, newNo });
      oldNo++;
      newNo++;
    }
  }
  return out;
}
