import { readFileSync } from 'node:fs';
import path from 'node:path';
import { GithubApiError } from './errors.js';
import { assertRepoSegment, parsePullRequest, parsePullRequestFiles } from './parse.js';
import type { FileListResult, GithubClient, IssueComment, PullRequestMetadata } from './types.js';

export function createFixtureGithubClient(root: string): GithubClient {
  const comments = new Map<string, IssueComment[]>();
  let nextId = 1;

  function readJson(filePath: string): unknown {
    try {
      return JSON.parse(readFileSync(filePath, 'utf8')) as unknown;
    } catch (error) {
      const missing = error instanceof Error && 'code' in error && error.code === 'ENOENT';
      if (missing) throw new GithubApiError(404, 'GitHub fixture was not found');
      throw new GithubApiError(502, 'GitHub fixture was malformed');
    }
  }

  function pullDir(owner: string, repo: string, pullNumber: number): string {
    assertRepoSegment(owner, 'owner');
    assertRepoSegment(repo, 'repo');
    return path.join(root, owner, repo, 'pulls');
  }

  return {
    async getPullRequest(owner: string, repo: string, pullNumber: number): Promise<PullRequestMetadata> {
      const payload = readJson(path.join(pullDir(owner, repo, pullNumber), `${pullNumber}.json`));
      return parsePullRequest(payload);
    },

    async listPullRequestFiles(owner: string, repo: string, pullNumber: number): Promise<FileListResult> {
      const payload = readJson(path.join(pullDir(owner, repo, pullNumber), String(pullNumber), 'files.json'));
      const parsed = parsePullRequestFiles(payload);
      return { files: parsed.files, skippedEntries: parsed.skippedEntries, truncated: false };
    },

    async listIssueComments(owner: string, repo: string, issueNumber: number): Promise<IssueComment[]> {
      assertRepoSegment(owner, 'owner');
      assertRepoSegment(repo, 'repo');
      return [...(comments.get(`${owner}/${repo}#${issueNumber}`) ?? [])];
    },

    async createIssueComment(owner: string, repo: string, issueNumber: number, body: string): Promise<void> {
      assertRepoSegment(owner, 'owner');
      assertRepoSegment(repo, 'repo');
      const key = `${owner}/${repo}#${issueNumber}`;
      const existing = comments.get(key) ?? [];
      existing.push({ id: nextId, body });
      nextId += 1;
      comments.set(key, existing);
    },

    async updateIssueComment(owner: string, repo: string, commentId: number, body: string): Promise<void> {
      assertRepoSegment(owner, 'owner');
      assertRepoSegment(repo, 'repo');
      for (const list of comments.values()) {
        const comment = list.find((item) => item.id === commentId);
        if (comment) {
          comment.body = body;
          return;
        }
      }
      throw new GithubApiError(404, 'GitHub fixture comment was not found');
    },
  };
}
