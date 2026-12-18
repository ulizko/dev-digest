import type { BlastRadiusResponse, DownstreamImpact } from "@devdigest/shared";

export function blastStats(blast: BlastRadiusResponse) {
  return {
    symbols: blast.changed_symbols.length,
    callers: blast.downstream.reduce((n, d) => n + d.callers.length, 0),
    endpoints: [...new Set(blast.downstream.flatMap((d) => d.endpoints_affected))],
    crons: [...new Set(blast.downstream.flatMap((d) => d.crons_affected))],
  };
}

export type GraphNodeKind = "symbol" | "caller" | "endpoint" | "cron" | "more";

export interface GraphNode {
  id: string;
  kind: GraphNodeKind;
  label: string;
  fullLabel: string;
  x: number;
  y: number;
  w: number;
  h: number;
  hidden?: number;
  caller?: { file: string; line: number };
}

export interface GraphLayout {
  width: number;
  height: number;
  nodes: GraphNode[];
  edges: { from: string; to: string }[];
}

const GRAPH_NODE_W = 190;
const GRAPH_NODE_H = 30;
const COL_X: number[] = [0, 285, 570];
const ROW_PITCH = 44;
const MAX_LABEL = 24;

const cut = (s: string) => (s.length > MAX_LABEL ? `${s.slice(0, MAX_LABEL - 1)}…` : s);

export function layoutGraph(entry: DownstreamImpact, maxNodes: number): GraphLayout {
  const seen = new Set<string>();
  const callers = entry.callers.filter((c) => {
    const key = `${c.file}\0${c.name}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const shownCallers = callers.slice(0, maxNodes);
  const hiddenCallers = callers.length - shownCallers.length;

  const leafKeys = new Map<string, { kind: "endpoint" | "cron"; name: string }>();
  for (const c of callers) {
    for (const e of c.endpoints ?? []) leafKeys.set(`endpoint\0${e}`, { kind: "endpoint", name: e });
  }
  for (const c of callers) {
    for (const e of c.crons ?? []) leafKeys.set(`cron\0${e}`, { kind: "cron", name: e });
  }
  const leaves = [...leafKeys.entries()];
  const shownLeaves = leaves.slice(0, maxNodes);
  const hiddenLeaves = leaves.length - shownLeaves.length;

  type Draft = Omit<GraphNode, "x" | "y" | "w" | "h">;
  const symbolCol: Draft[] = [{ id: "symbol", kind: "symbol", label: cut(`${entry.symbol}()`), fullLabel: `${entry.symbol}()` }];
  const callerCol: Draft[] = shownCallers.map((c, i) => ({
      id: `caller:${i}`,
      kind: "caller",
      label: cut(c.name),
      fullLabel: c.name,
      caller: { file: c.file, line: c.line },
  }));
  const leafCol: Draft[] = shownLeaves.map(([, l], i) => ({ id: `leaf:${i}`, kind: l.kind, label: cut(l.name), fullLabel: l.name }));
  const columns = [symbolCol, callerCol, leafCol];
  const addMore = (col: Draft[], id: string, hidden: number) => {
    if (hidden > 0) col.push({ id, kind: "more", label: `+${hidden} more`, fullLabel: `+${hidden} more`, hidden });
  };
  addMore(callerCol, "callers:more", hiddenCallers);
  addMore(leafCol, "leaves:more", hiddenLeaves);

  const height = Math.max(...columns.map((c) => c.length)) * ROW_PITCH;
  const nodes = columns.flatMap((col, ci) =>
    col.map((n, i) => ({
      ...n,
      x: COL_X[ci] ?? 0,
      y: ((i + 0.5) * height) / col.length - GRAPH_NODE_H / 2,
      w: GRAPH_NODE_W,
      h: GRAPH_NODE_H,
    })),
  );

  const edgeKeys = new Set<string>();
  const edges: GraphLayout["edges"] = [];
  const link = (from: string, to: string) => {
    if (edgeKeys.has(`${from}>${to}`)) return;
    edgeKeys.add(`${from}>${to}`);
    edges.push({ from, to });
  };
  const leafId = new Map(shownLeaves.map(([k], i) => [k, `leaf:${i}`]));

  for (const col of callerCol) link("symbol", col.id);
  callers.forEach((c, i) => {
    const from = i < maxNodes ? `caller:${i}` : "callers:more";
    for (const e of c.endpoints ?? []) link(from, leafId.get(`endpoint\0${e}`) ?? "leaves:more");
    for (const e of c.crons ?? []) link(from, leafId.get(`cron\0${e}`) ?? "leaves:more");
  });

  return { width: (COL_X[2] ?? 0) + GRAPH_NODE_W, height, nodes, edges };
}
