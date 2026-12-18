"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { DownstreamImpact } from "@devdigest/shared";
import { githubBlobUrl } from "@/lib/github-urls";
import { layoutGraph, type GraphNode } from "../../helpers";
import { MAX_GRAPH_NODES } from "../../constants";
import { nodeFill, nodeStroke, s } from "./styles";

interface BlastGraphProps {
  entry: DownstreamImpact;
  sha: string | null;
  repoFullName: string | null;
  first: boolean;
}

export function BlastGraph({ entry, sha, repoFullName, first }: BlastGraphProps) {
  const t = useTranslations("blast");
  const { width, height, nodes, edges } = layoutGraph(entry, MAX_GRAPH_NODES);
  const byId = new Map(nodes.map((n) => [n.id, n]));

  return (
    <div style={first ? s.wrapFirst : s.wrap}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
        role="group"
        aria-label={t("graph.ariaLabel")}
        style={s.svg}
      >
        {edges.map((e) => {
          const a = byId.get(e.from)!;
          const b = byId.get(e.to)!;
          const x1 = a.x + a.w;
          const x2 = b.x;
          const y1 = a.y + a.h / 2;
          const y2 = b.y + b.h / 2;
          const mx = (x1 + x2) / 2;
          return <path key={`${e.from}>${e.to}`} d={`M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}`} style={s.edge} />;
        })}
        {nodes.map((n) => {
          const href =
            n.caller && sha && repoFullName ? githubBlobUrl(repoFullName, sha, n.caller.file, n.caller.line) : null;
          const body = <NodeBox node={n} label={n.kind === "more" ? t("graph.more", { count: n.hidden ?? 0 }) : n.label} />;
          return href ? (
            <a key={n.id} href={href} target="_blank" rel="noreferrer" style={{ cursor: "pointer" }}>
              {body}
            </a>
          ) : (
            <g key={n.id}>{body}</g>
          );
        })}
      </svg>
    </div>
  );
}

function NodeBox({ node, label }: { node: GraphNode; label: string }) {
  const more = node.kind === "more";
  return (
    <>
      <title>{node.fullLabel}</title>
      <rect
        x={node.x}
        y={node.y}
        width={node.w}
        height={node.h}
        rx={6}
        fill={nodeFill[node.kind]}
        stroke={nodeStroke[node.kind]}
        strokeWidth={1.25}
        strokeDasharray={more ? "4 3" : undefined}
      />
      <text
        className="mono"
        x={node.x + node.w / 2}
        y={node.y + node.h / 2}
        textAnchor="middle"
        dominantBaseline="central"
        style={more ? s.labelMuted : s.label}
      >
        {label}
      </text>
    </>
  );
}

export function BlastGraphLegend() {
  const t = useTranslations("blast");
  const items = [
    ["symbol", "var(--accent)"],
    ["callers", "var(--border-strong)"],
    ["leaves", "var(--accent)"],
  ] as const;
  return (
    <div style={s.legend}>
      {items.map(([key, color]) => (
        <span key={key} style={s.legendItem}>
          <span style={s.dot(color)} />
          {t(`graph.legend.${key}`)}
        </span>
      ))}
    </div>
  );
}
