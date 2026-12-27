import { redactSecrets } from '../redact.js';
import { GithubApiError } from './errors.js';
import { assertRepoSegment, nextLink, parseIssueComments, parsePullRequest, parsePullRequestFiles } from './parse.js';
import type { FileListResult, GithubClient, IssueComment, PullRequestMetadata } from './types.js';

export interface HttpGithubClientOptions {
  baseUrl: string;
  token: string;
  timeoutMs: number;
  maxPages: number;
  perPage?: number;
  fetchImpl?: typeof fetch;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH';
  body?: string;
}

function trimBase(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '');
}

function isAbort(error: unknown): boolean {
  return error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError');
}

export function createHttpGithubClient(options: HttpGithubClientOptions): GithubClient {
  const fetchImpl = options.fetchImpl ?? fetch;
  const baseUrl = trimBase(options.baseUrl);
  const expectedOrigin = new URL(baseUrl).origin;
  const perPage = Math.max(1, Math.min(100, options.perPage ?? 100));

  async function request(url: string, requestOptions: RequestOptions = {}): Promise<{ status: number; headers: Headers; text: string }> {
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'pr-review-service',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    if (options.token) headers.Authorization = `Bearer ${options.token}`;
    if (requestOptions.body) headers['Content-Type'] = 'application/json';

    try {
      const response = await fetchImpl(url, {
        method: requestOptions.method ?? 'GET',
        headers,
        body: requestOptions.body,
        signal: AbortSignal.timeout(options.timeoutMs),
      });
      const text = await response.text();
      return { status: response.status, headers: response.headers, text };
    } catch (error) {
      if (isAbort(error)) {
        throw new GithubApiError(408, 'GitHub API request timed out');
      }
      const detail = error instanceof Error ? redactSecrets(error.message).slice(0, 200) : 'unknown error';
      throw new GithubApiError(503, `GitHub API request failed: ${detail}`);
    }
  }

  function parseJson(text: string): unknown {
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new GithubApiError(502, 'GitHub API returned invalid JSON');
    }
  }

  function errorMessage(status: number, text: string, headers: Headers): GithubApiError {
    let detail = '';
    try {
      const parsed = JSON.parse(text) as { message?: unknown };
      if (typeof parsed.message === 'string') detail = redactSecrets(parsed.message).slice(0, 300);
    } catch {
      detail = '';
    }
    const remaining = headers.get('x-ratelimit-remaining');
    const rateLimited = status === 429 || (status === 403 && (remaining === '0' || /rate limit/i.test(detail)));
    const suffix = detail ? `: ${detail}` : '';
    return new GithubApiError(status, `GitHub API request failed with status ${status}${suffix}`, rateLimited);
  }

  async function requestJson(url: string, requestOptions: RequestOptions = {}): Promise<{ status: number; headers: Headers; body: unknown }> {
    const response = await request(url, requestOptions);
    if (response.status < 200 || response.status >= 300) {
      throw errorMessage(response.status, response.text, response.headers);
    }
    return { status: response.status, headers: response.headers, body: parseJson(response.text) };
  }

  return {
    async getPullRequest(owner: string, repo: string, pullNumber: number): Promise<PullRequestMetadata> {
      assertRepoSegment(owner, 'owner');
      assertRepoSegment(repo, 'repo');
      const response = await requestJson(`${baseUrl}/repos/${owner}/${repo}/pulls/${pullNumber}`);
      return parsePullRequest(response.body);
    },

    async listPullRequestFiles(owner: string, repo: string, pullNumber: number): Promise<FileListResult> {
      assertRepoSegment(owner, 'owner');
      assertRepoSegment(repo, 'repo');
      const files = [];
      let skippedEntries = 0;
      let url: string | null = `${baseUrl}/repos/${owner}/${repo}/pulls/${pullNumber}/files?per_page=${perPage}&page=1`;
      let pages = 0;
      let truncated = false;

      while (url) {
        pages += 1;
        const response = await requestJson(url);
        const parsed = parsePullRequestFiles(response.body);
        files.push(...parsed.files);
        skippedEntries += parsed.skippedEntries;
        const linkHeader = response.headers.get('link');
        const rawNext = nextLink(linkHeader);
        const upcoming = nextLink(linkHeader, expectedOrigin);
        if (rawNext && !upcoming) {
          throw new GithubApiError(502, 'GitHub API returned an invalid pagination link');
        }
        if (upcoming && pages >= options.maxPages) {
          truncated = true;
          break;
        }
        url = upcoming;
      }

      return { files, skippedEntries, truncated };
    },

    async listIssueComments(owner: string, repo: string, issueNumber: number): Promise<IssueComment[]> {
      assertRepoSegment(owner, 'owner');
      assertRepoSegment(repo, 'repo');
      const response = await requestJson(
        `${baseUrl}/repos/${owner}/${repo}/issues/${issueNumber}/comments?per_page=100`,
      );
      return parseIssueComments(response.body);
    },

    async createIssueComment(owner: string, repo: string, issueNumber: number, body: string): Promise<void> {
      assertRepoSegment(owner, 'owner');
      assertRepoSegment(repo, 'repo');
      await requestJson(`${baseUrl}/repos/${owner}/${repo}/issues/${issueNumber}/comments`, {
        method: 'POST',
        body: JSON.stringify({ body }),
      });
    },

    async updateIssueComment(owner: string, repo: string, commentId: number, body: string): Promise<void> {
      assertRepoSegment(owner, 'owner');
      assertRepoSegment(repo, 'repo');
      await requestJson(`${baseUrl}/repos/${owner}/${repo}/issues/comments/${commentId}`, {
        method: 'PATCH',
        body: JSON.stringify({ body }),
      });
    },
  };
}
