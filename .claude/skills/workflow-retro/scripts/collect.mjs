#!/usr/bin/env node
// Usage, from the repository root: node collect.mjs <spec-slug | session-id>...
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
if (args.length === 0) {
  console.error('usage: collect.mjs <spec-slug | session-id>...');
  process.exit(2);
}
const cwd = process.cwd();
const dir = path.join(os.homedir(), '.claude', 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'));
if (!fs.existsSync(dir)) {
  console.error(`no transcripts at ${dir}; run from the repository root`);
  process.exit(1);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f-]{27}$/;
const sessionIds = args.filter((a) => UUID.test(a));
const slugs = args.filter((a) => !UUID.test(a));
const specId = (s) => s.match(/SPEC-\d+/gi)?.map((x) => x.toUpperCase()) ?? [];

const ms = (t) => Date.parse(t);
const time = (t) => new Date(t).toISOString().slice(5, 16).replace('T', ' ');
const mins = (n) => `${(n / 60000).toFixed(1)}m`;
const k = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : `${Math.round(n / 1000)}k`);
const flat = (s) => String(s).replace(/\s+/g, ' ').trim();
const cell = (s) => flat(s).replace(/\|/g, '\\|');
const short = (s, n = 150) => (flat(s).length > n ? `${flat(s).slice(0, n)}…` : flat(s));
const rel = (p) => (p.startsWith(`${cwd}/`) ? p.slice(cwd.length + 1) : p);
const names = (slug, text) => text.toLowerCase().includes(slug.toLowerCase());
const add = (map, key, item) => map.set(key, [...(map.get(key) ?? []), item]);

function parse(file) {
  const t = { usage: new Map(), tools: new Map(), errors: [], results: new Map(), prompts: [], handbacks: [], active: [], lastAt: 0, turns: [] };
  let lastAssistant = 0;
  fs.readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
    if (!line) return;
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      return; // the last line of a live session can be half-written
    }
    const at = ms(row.timestamp ?? '');
    const { message } = row;
    if (!at || (row.type !== 'assistant' && row.type !== 'user') || !message) return;
    const blocks = Array.isArray(message.content) ? message.content : [{ type: 'text', text: message.content }];
    if (row.type === 'assistant') {
      if (message.usage) t.usage.set(message.id, { ...message.usage, model: message.model, at });
      for (const b of blocks) {
        if (b.type !== 'tool_use') continue;
        t.tools.set(b.id, { id: b.id, name: b.name, input: b.input ?? {}, at, line: i + 1 });
        if (b.name === 'SubagentHandback') t.handbacks.push(at);
      }
      t.active.push(at);
      lastAssistant = at;
      t.lastAt = at;
      return;
    }
    for (const b of blocks) {
      if (b.type !== 'tool_result') continue;
      const text = typeof b.content === 'string' ? b.content : (b.content ?? []).map((c) => c.text ?? '').join('\n');
      t.results.set(b.tool_use_id, { at, chars: text.length });
      if (b.is_error) t.errors.push({ id: b.tool_use_id, text, line: i + 1 });
    }
    const text = blocks.filter((b) => b.type === 'text').map((b) => b.text ?? '').join('\n');
    if (!text) return;
    if (!row.isMeta || row.origin?.kind === 'coordinator') t.prompts.push({ at, text });
    if (row.origin?.kind === 'human') t.turns.push({ at, text, wait: lastAssistant ? at - lastAssistant : 0 });
  });
  return t;
}

function tokens(t, from = 0, to = Infinity) {
  const sum = { fresh: 0, cached: 0, output: 0 };
  for (const u of t.usage.values()) {
    if (u.at < from || u.at > to) continue;
    sum.fresh += (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
    sum.cached += u.cache_read_input_tokens ?? 0;
    sum.output += u.output_tokens ?? 0;
  }
  return sum;
}

/** Work periods: from a prompt to the last hand-back, or else the last activity, before the next prompt. */
function segments(t) {
  return t.prompts.flatMap(({ at }, i) => {
    const next = t.prompts[i + 1]?.at ?? Infinity;
    const last = (times) => times.filter((x) => x >= at && x < next).at(-1);
    const end = last(t.handbacks) ?? last(t.active);
    return end ? [[at, end]] : [];
  });
}

function filesRead(tool) {
  if (tool.name === 'Read') return [rel(tool.input.file_path ?? '')];
  const command = (tool.input.command ?? '').split('<<')[0];
  if (tool.name !== 'Bash' || !/(^|[;&|]\s*)(cat|sed -n|head|tail|nl)\b/.test(command)) return [];
  return [...new Set((command.match(/[\w@.()[\]/-]+\.(?:tsx?|mjs|md|json|sql|sh|ya?ml)\b/g) ?? []).map(rel))].filter((f) => f.includes('/'));
}

function walk(root) {
  return fs.readdirSync(root, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(root, e.name);
    return e.isDirectory() ? walk(p) : p.endsWith('.meta.json') ? [p] : [];
  });
}

function loadSession(id) {
  const file = path.join(dir, `${id}.jsonl`);
  const sub = path.join(dir, id, 'subagents');
  if (!fs.existsSync(file)) return null;
  const metas = fs.existsSync(sub) ? walk(sub) : [];
  if (metas.length === 0 && !sessionIds.includes(id)) return null;
  const main = parse(file);
  const agents = metas.flatMap((metaFile) => {
    const log = metaFile.replace('.meta.json', '.jsonl');
    if (!fs.existsSync(log)) return [];
    const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
    const t = parse(log);
    if (t.prompts.length === 0 || /\bretro\b/i.test(meta.description ?? '')) return []; // a retro does not count itself
    const periods = segments(t);
    return [{ id: path.basename(log, '.jsonl').replace('agent-', ''), meta, log, t, periods, start: t.prompts[0].at, end: periods.at(-1)?.[1] ?? t.lastAt }];
  });
  if (sessionIds.includes(id)) return { id, file, main, agents, others: 0 };

  const ran = slugs.filter((s) => main.turns.some((h) => h.text.includes('/implement</command-name>') && names(s, h.text)));
  const wanted = slugs.flatMap(specId);
  const direct = new Set(
    agents
      .filter(({ meta, t }) => {
        const named = specId(meta.description ?? '');
        if (named.length > 0 && wanted.length > 0) return named.some((n) => wanted.includes(n));
        return ran.length > 0 || slugs.some((s) => names(s, `${meta.description} ${t.prompts[0].text}`));
      })
      .map((a) => a.id),
  );
  let grew = true;
  while (grew) {
    grew = false;
    for (const a of agents) {
      if (!direct.has(a.id) && direct.has(a.meta.parentAgentId)) {
        direct.add(a.id);
        grew = true;
      }
    }
  }
  if (direct.size === 0 && ran.length === 0) return null;
  return { id, file, main, agents: agents.filter((a) => direct.has(a.id)), others: agents.length - direct.size };
}

const all = fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')).map((f) => f.slice(0, -6));
const sessions = (slugs.length > 0 ? all : sessionIds)
  .map(loadSession)
  .filter(Boolean)
  .sort((a, b) => (a.main.turns[0]?.at ?? 0) - (b.main.turns[0]?.at ?? 0));
const covers = (s, slug) =>
  [...s.main.turns.map((h) => h.text), ...s.agents.map((a) => `${a.meta.description} ${a.t.prompts[0].text}`)].some((text) => names(slug, text));
const unmatched = args.filter((a) => !sessions.some((s) => s.id === a || covers(s, a)));
if (unmatched.length > 0) {
  console.error(`no session ran agents for: ${unmatched.join(', ')}`);
  process.exit(1);
}

const out = [`# Workflow data: ${args.join(', ')}`, ''];
const p = (...lines) => out.push(...lines);
const agents = sessions.flatMap((s) => s.agents).sort((a, b) => a.start - b.start);
const total = { fresh: 0, cached: 0, output: 0 };
const mainTotal = { fresh: 0, cached: 0, output: 0 };
const grow = (sum, x) => Object.keys(sum).forEach((key) => (sum[key] += x[key]));
agents.forEach((a) => grow(total, tokens(a.t)));

p('Fresh = uncached input plus cache writes. Cached = cache reads, summed over every request. Times are UTC.', '');
p('## Sessions', '', '| Session | Counted period | Agents counted (other) | Fresh | Cached | Output | Waiting for the user |', '|---|---|---|---|---|---|---|');
for (const s of sessions) {
  const shared = s.others > 0 && s.agents.length > 0;
  const from = shared ? Math.min(...s.agents.map((a) => a.start)) : 0;
  const to = shared ? Math.max(...s.agents.map((a) => a.end)) : Infinity;
  const u = tokens(s.main, from, to);
  grow(mainTotal, u);
  const inPeriod = (at) => at >= from && at <= to;
  const asked = [...s.main.tools.values()].filter((t) => t.name === 'AskUserQuestion' && inPeriod(t.at));
  const dialogs = asked.reduce((sum, t) => sum + Math.max(0, (s.main.results.get(t.id)?.at ?? t.at) - t.at), 0);
  const replies = s.main.turns.filter((h) => inPeriod(h.at)).reduce((sum, h) => sum + h.wait, 0);
  const first = shared ? from : (s.main.turns[0]?.at ?? s.main.lastAt);
  const last = shared ? to : s.main.lastAt;
  p(`| ${s.id} | ${time(first)} to ${time(last)}${shared ? ' (agents\' span: the session is shared)' : ''} | ${s.agents.length} (${s.others}) | ${k(u.fresh)} | ${k(u.cached)} | ${k(u.output)} | dialogs ${mins(dialogs)}, between turns ${mins(replies)} |`);
}
p('', `Agents: ${agents.length} launched, ${agents.reduce((n, a) => n + Math.max(0, a.periods.length - 1), 0)} resumed. Fresh ${k(total.fresh)}, cached ${k(total.cached)}, output ${k(total.output)}.`);
p(`Main sessions: fresh ${k(mainTotal.fresh)}, cached ${k(mainTotal.cached)}, output ${k(mainTotal.output)}.`, '');

p('## Agents in launch order', '', '| # | Start | Agent | Task | Model | Working | Runs | Parallel with | Fresh | Cached | Output | Calls | Errors |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|');
const overlap = (a, b) => a.periods.some(([s1, e1]) => b.periods.some(([s2, e2]) => s1 < e2 && s2 < e1));
agents.forEach((a, i) => {
  const u = tokens(a.t);
  const parallel = agents.flatMap((b, j) => (i !== j && overlap(a, b) ? [j + 1] : [])).join(', ') || '-';
  const child = a.meta.parentAgentId ? ` (child of #${agents.findIndex((x) => x.id === a.meta.parentAgentId) + 1})` : '';
  const model = [...new Set([...a.t.usage.values()].map((x) => x.model))].join(', ');
  const working = a.periods.reduce((sum, [s, e]) => sum + e - s, 0);
  p(`| ${i + 1} | ${time(a.start)} | ${a.meta.agentType}${child} | ${cell(a.meta.description ?? '')} | ${model} | ${mins(working)} | ${a.periods.length} | ${parallel} | ${k(u.fresh)} | ${k(u.cached)} | ${k(u.output)} | ${a.t.tools.size} | ${a.t.errors.length} |`);
});

p('', '## Errors by cause', '');
const causes = new Map();
agents.forEach((a, i) => {
  for (const e of a.t.errors) {
    const hook = e.text.match(/hooks\/([\w-]+\.sh)/)?.[1];
    const tool = a.t.tools.get(e.id);
    const cause = hook ? `blocked by ${hook}` : `${tool?.name ?? 'tool'} failed`;
    add(causes, cause, { n: i + 1, agent: a.meta.agentType, line: e.line, what: tool?.input.command ?? tool?.input.file_path ?? '', text: e.text });
  }
});
if (causes.size === 0) p('None.');
for (const [cause, list] of [...causes].sort((a, b) => b[1].length - a[1].length)) {
  p(`### ${cause}: ${list.length}`, '');
  for (const e of list) {
    p(`- #${e.n} ${e.agent}, line ${e.line}: \`${short(e.what).replace(/`/g, "'")}\`${cause.startsWith('blocked') ? '' : ` → ${short(e.text)}`}`);
  }
  p('');
}

const reads = new Map();
agents.forEach((a, i) => {
  for (const tool of a.t.tools.values()) {
    for (const f of filesRead(tool)) add(reads, f, { n: i + 1, chars: tool.name === 'Read' ? (a.t.results.get(tool.id)?.chars ?? 0) : 0 });
  }
});
const repeated = [...reads]
  .map(([f, list]) => ({ f, by: [...new Set(list.map((x) => x.n))], count: list.length, chars: list.reduce((n, x) => n + x.chars, 0) }))
  .filter((r) => r.by.length > 1 || r.count > 3)
  .sort((a, b) => b.by.length - a.by.length || b.count - a.count);
p('## Files read more than once', '', 'By more than one agent, or over 3 times by one. Tokens (characters / 4) cover the Read tool only; Bash reads are counted, not sized.', '', '| File | Agents | Reads | ~Tokens |', '|---|---|---|---|');
repeated.slice(0, 20).forEach((r) => p(`| ${cell(r.f)} | ${r.by.map((n) => `#${n}`).join(' ')} | ${r.count} | ${k(r.chars / 4)} |`));
if (repeated.length > 20) p('', `${repeated.length - 20} more not shown.`);

p('', '## Transcripts', '');
sessions.forEach((s) => p(`- main ${s.id}: ${s.file}`));
agents.forEach((a, i) => p(`- #${i + 1} ${a.meta.agentType}: ${a.log}`));
p('', 'Not measured: tokens spent by Codex, which run outside Claude Code.');
console.log(out.join('\n'));
