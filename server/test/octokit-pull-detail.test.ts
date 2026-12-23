import { describe, it, expect } from 'vitest';
import { OctokitGitHubClient } from '../src/adapters/github/octokit.js';
import { HeadMovedError } from '../src/platform/errors.js';

const repo = { owner: 'acme', name: 'api' };

/** `heads[i]` is what the i-th read of the PR returns; the last one repeats. */
function client(heads: string[], lastCommit: () => string) {
  const calls = { get: 0, listFiles: 0, listCommits: 0 };
  const gh = new OctokitGitHubClient('token');
  (gh as unknown as { octokit: unknown }).octokit = {
    rest: {
      pulls: {
        get: async () => {
          const sha = heads[Math.min(calls.get++, heads.length - 1)];
          return {
            data: {
              number: 1,
              title: 't',
              user: { login: 'a' },
              head: { ref: 'b', sha },
              base: { ref: 'main' },
              additions: 1,
              deletions: 0,
              changed_files: 1,
              state: 'open',
              body: '',
            },
          };
        },
        listFiles: async () => {
          calls.listFiles++;
          return { data: [{ filename: 'a.ts', additions: 1, deletions: 0 }] };
        },
        listCommits: async () => {
          calls.listCommits++;
          return { data: [{ sha: lastCommit(), commit: { message: 'm' } }] };
        },
      },
    },
  };
  return { gh, calls };
}

describe('OctokitGitHubClient.getPullRequest: one head', () => {
  it('makes no extra request when the last commit is the head', async () => {
    const { gh, calls } = client(['h1'], () => 'h1');
    expect((await gh.getPullRequest(repo, 1)).head_sha).toBe('h1');
    expect(calls).toEqual({ get: 1, listFiles: 1, listCommits: 1 });
  });

  it('reads the PR once more when over 100 commits hide the head', async () => {
    const { gh, calls } = client(['h101'], () => 'h100');
    expect((await gh.getPullRequest(repo, 1)).head_sha).toBe('h101');
    expect(calls).toEqual({ get: 2, listFiles: 1, listCommits: 1 });
  });

  it('reads files and commits again after the head moved once', async () => {
    const { gh, calls } = client(['h1', 'h2'], () => 'h2');
    expect((await gh.getPullRequest(repo, 1)).head_sha).toBe('h2');
    expect(calls).toEqual({ get: 2, listFiles: 2, listCommits: 2 });
  });

  it('throws with the newest head after 3 rounds', async () => {
    const { gh, calls } = client(['h1', 'h2', 'h3', 'h4'], () => 'other');
    const error = await gh.getPullRequest(repo, 1).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HeadMovedError);
    expect((error as HeadMovedError).headSha).toBe('h4');
    expect(calls).toEqual({ get: 4, listFiles: 3, listCommits: 3 });
  });
});
