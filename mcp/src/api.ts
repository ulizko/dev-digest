export type Agent = { id: string; name: string; description: string; enabled: boolean };
export type Repo = { id: string; owner: string; name: string };
export type Pull = { id: string; number: number };
type PullMeta = { id?: string | null; number: number };
type PullDetail = { files: { patch?: string | null }[] };
export type Run = { run_id: string; status: string | null; error: string | null; ran_at: string | null };
export type Finding = {
  severity: 'CRITICAL' | 'WARNING' | 'SUGGESTION';
  title: string;
  file: string;
  start_line: number;
  end_line: number;
  rationale: string;
  suggestion?: string | null;
  dismissed_at: string | null;
};
export type Review = { run_id: string | null; verdict: string | null; score: number | null; findings: Finding[] };
export type Convention = {
  rule: string;
  evidence_path: string;
  evidence_location: { start_line: number; end_line: number; sha: string } | null;
  accepted: boolean;
};

export type Blast = {
  downstream: {
    symbol: string;
    file: string;
    callers: { name: string; file: string; line: number }[];
    endpoints_affected: string[];
    crons_affected: string[];
  }[];
  summary: string;
  degraded: boolean;
  reason: string | null;
};

const REQUEST_TIMEOUT_MS = 60_000;

const fullName = (r: Repo) => `${r.owner}/${r.name}`;
export const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

export function createApi(baseUrl: string, fetchImpl: typeof fetch = fetch) {
  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    let res: Response;
    try {
      res = await fetchImpl(new URL(path, baseUrl), { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    } catch (err) {
      if ((err as Error).name === 'TimeoutError') {
        throw new Error(`DevDigest API did not answer ${path} within ${REQUEST_TIMEOUT_MS / 1000}s. Check that it is healthy and retry.`);
      }
      throw new Error(`DevDigest API is not reachable at ${baseUrl}. Start it with ./scripts/dev.sh and retry.`);
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      const reason = clip(body?.error?.message ?? res.statusText, 300);
      throw new Error(`DevDigest API ${init?.method ?? 'GET'} ${path} failed with ${res.status}: ${reason}`);
    }
    return (await res.json()) as T;
  }

  const listAgents = () => request<Agent[]>('/agents');

  return {
    listAgents,
    getPull: (pullId: string) => request<PullDetail>(`/pulls/${pullId}`),
    listRuns: (pullId: string) => request<Run[]>(`/pulls/${pullId}/runs`),
    listReviews: (pullId: string) => request<Review[]>(`/pulls/${pullId}/reviews`),
    getBlast: (pullId: string) => request<Blast>(`/pulls/${pullId}/blast`),
    listConventions: (repoId: string) => request<Convention[]>(`/repos/${repoId}/conventions`),

    startReview: (pullId: string, agentId: string) =>
      request<{ runs: { run_id: string }[] }>(`/pulls/${pullId}/review`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ agentId }),
      }),

    async findRepo(input: string): Promise<Repo> {
      const repos = await request<Repo[]>('/repos');
      const wanted = input.trim().toLowerCase();
      const matches = repos.filter((r) =>
        wanted.includes('/') ? fullName(r).toLowerCase() === wanted : r.name.toLowerCase() === wanted,
      );
      if (matches.length === 1) return matches[0]!;
      if (matches.length > 1) {
        throw new Error(`Repo "${input}" is ambiguous, pass owner/name: ${matches.map(fullName).join(', ')}.`);
      }
      const known = repos.map(fullName).join(', ') || 'none';
      throw new Error(`Repo "${input}" is not imported in DevDigest. Imported repos: ${known}.`);
    },

    async findPull(repo: Repo, number: number): Promise<Pull> {
      const pulls = await request<PullMeta[]>(`/repos/${repo.id}/pulls`);
      const pull = pulls.find((p) => p.number === number);
      if (pull?.id) return { id: pull.id, number };
      const known = pulls.map((p) => `#${p.number}`).join(', ') || 'none';
      throw new Error(
        `PR #${number} is not in DevDigest for ${fullName(repo)}. Known PRs: ${known}. ` +
          'If it exists on GitHub, check the GitHub token in DevDigest Settings so the PR list can sync.',
      );
    },

    async findAgent(input: string): Promise<Agent> {
      const agents = await listAgents();
      const byId = agents.find((a) => a.id === input);
      const matches = byId ? [byId] : agents.filter((a) => a.name.toLowerCase() === input.trim().toLowerCase());
      if (matches.length === 0) {
        throw new Error(`No agent "${input}". Call list_agents; available: ${agents.map((a) => a.name).join(', ')}.`);
      }
      if (matches.length > 1) {
        throw new Error(`Several agents are named "${input}", pass the id instead: ${matches.map((a) => a.id).join(', ')}.`);
      }
      const agent = matches[0]!;
      if (!agent.enabled) {
        throw new Error(`Agent "${agent.name}" is disabled. Enable it on the Agents page in DevDigest, or pick an enabled agent from list_agents.`);
      }
      return agent;
    },
  };
}

export type Api = ReturnType<typeof createApi>;
