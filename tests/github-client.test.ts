import { describe, expect, it, vi } from 'vitest';
import { GithubApiError } from '../src/github/errors.js';
import { createHttpGithubClient } from '../src/github/http-client.js';
import { nextLink, parsePullRequestFiles } from '../src/github/parse.js';

const TOKEN = 'ghp_1234567890abcdefghijklmnopqrstuvwxyz';

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers });
}

describe('GitHub client', () => {
  it('paginates changed files and sends the token only as a Bearer header', async () => {
    const fetchImpl = vi.fn(async (url: URL | RequestInfo, _init?: RequestInit) => {
      if (String(url).endsWith('/pulls/7')) {
        return jsonResponse({ number: 7, title: 'Change', head: { sha: 'abc' }, base: { ref: 'main' } });
      }
      if (String(url).includes('&page=1')) {
        return jsonResponse(
          [{ filename: 'src/a.ts', status: 'modified', additions: 1, deletions: 0, patch: '@@ -1 +1 @@\n+const a = 1;\n' }],
          200,
          {
            link: '<https://api.github.com/repos/acme/app/pulls/7/files?per_page=100&page=2>; rel="next"',
          },
        );
      }
      return jsonResponse([
        { filename: 'src/b.ts', status: 'added', additions: 1, deletions: 0 },
        { filename: 12 },
      ]);
    });

    const client = createHttpGithubClient({
      token: TOKEN,
      baseUrl: 'https://api.github.com',
      timeoutMs: 1000,
      maxPages: 5,
      perPage: 100,
      fetchImpl,
    });

    const pull = await client.getPullRequest('acme', 'app', 7);
    const result = await client.listPullRequestFiles('acme', 'app', 7);
    expect(pull.headSha).toBe('abc');
    expect(result.files.map((file) => file.filename)).toEqual(['src/a.ts', 'src/b.ts']);
    expect(result.files[1]?.patch).toBeNull();
    expect(result.skippedEntries).toBe(1);
    expect(result.truncated).toBe(false);

    const firstCall = fetchImpl.mock.calls[0];
    expect(String(firstCall?.[0])).not.toContain(TOKEN);
    expect(JSON.stringify(firstCall?.[1])).toContain(`Bearer ${TOKEN}`);
  });

  it('marks file listing as truncated when maxPages is reached', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse([{ filename: 'src/a.ts', status: 'added', additions: 1, deletions: 0 }], 200, {
        link: '<https://api.github.com/repos/acme/app/pulls/7/files?per_page=1&page=2>; rel="next"',
      }),
    );
    const client = createHttpGithubClient({
      token: '',
      baseUrl: 'https://api.github.com',
      timeoutMs: 1000,
      maxPages: 1,
      perPage: 1,
      fetchImpl,
    });
    const result = await client.listPullRequestFiles('acme', 'app', 7);
    expect(result.truncated).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('rejects cross-origin pagination links to prevent credential leaks', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse([{ filename: 'src/a.ts', status: 'added', additions: 1, deletions: 0 }], 200, {
        link: '<https://evil.example/steal-token>; rel="next"',
      }),
    );
    const client = createHttpGithubClient({
      token: TOKEN,
      baseUrl: 'https://api.github.com',
      timeoutMs: 1000,
      maxPages: 5,
      fetchImpl,
    });
    await expect(client.listPullRequestFiles('acme', 'app', 7)).rejects.toMatchObject({
      statusCode: 502,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('stops on rate limits and redacts tokens echoed by the API', async () => {
    const client = createHttpGithubClient({
      token: TOKEN,
      baseUrl: 'https://api.github.com',
      timeoutMs: 1000,
      maxPages: 2,
      fetchImpl: async () =>
        jsonResponse({ message: `API rate limit exceeded for ${TOKEN}` }, 403, { 'x-ratelimit-remaining': '0' }),
    });

    await expect(client.getPullRequest('acme', 'app', 7)).rejects.toMatchObject({
      statusCode: 403,
      rateLimited: true,
    });
    try {
      await client.getPullRequest('acme', 'app', 7);
      expect.fail('expected error');
    } catch (error) {
      expect(error).toBeInstanceOf(GithubApiError);
      expect((error as Error).message).not.toContain(TOKEN);
      expect((error as Error).message).not.toContain('ghp_');
    }
  });

  it('maps timeouts and invalid JSON without crashing', async () => {
    const timeoutClient = createHttpGithubClient({
      token: TOKEN,
      baseUrl: 'https://api.github.com',
      timeoutMs: 1000,
      maxPages: 1,
      fetchImpl: async () => {
        const error = new Error('The operation was aborted');
        error.name = 'AbortError';
        throw error;
      },
    });
    await expect(timeoutClient.getPullRequest('acme', 'app', 1)).rejects.toMatchObject({ statusCode: 408 });

    const invalidClient = createHttpGithubClient({
      token: '',
      baseUrl: 'https://api.github.com',
      timeoutMs: 1000,
      maxPages: 1,
      fetchImpl: async () => new Response('not-json', { status: 200 }),
    });
    await expect(invalidClient.listPullRequestFiles('acme', 'app', 1)).rejects.toMatchObject({
      statusCode: 502,
    });
  });

  it('rejects repository path segments that could escape the API path', async () => {
    const fetchImpl = vi.fn();
    const client = createHttpGithubClient({
      token: TOKEN,
      baseUrl: 'https://api.github.com',
      timeoutMs: 1000,
      maxPages: 1,
      fetchImpl,
    });
    await expect(client.getPullRequest('../acme', 'app', 1)).rejects.toBeInstanceOf(GithubApiError);
    await expect(client.getPullRequest('..', 'app', 1)).rejects.toBeInstanceOf(GithubApiError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('parses the next link, enforces same origin, and skips malformed or unsafe file entries', () => {
    expect(
      nextLink(
        '<https://example.test/files?page=2>; rel="next", <https://example.test/files?page=3>; rel="last"',
        'https://example.test',
      ),
    ).toBe('https://example.test/files?page=2');
    expect(nextLink('<https://other.test/files?page=2>; rel="next"', 'https://example.test')).toBeNull();
    expect(nextLink(null)).toBeNull();
    const parsed = parsePullRequestFiles([
      { filename: 'src/a.ts', status: 'added', previous_filename: '../bad.ts' },
      { filename: 'src/b.ts', status: 'added', previous_filename: null },
      { no: 'filename' },
      { filename: '../escape.ts', status: 'added' },
      { filename: 'dir\\..\\escape.ts', status: 'added' },
    ]);
    expect(parsed.skippedEntries).toBe(3);
    expect(parsed.files).toHaveLength(2);
    expect(parsed.files[0]?.patch).toBeNull();
    expect(parsed.files[0]?.previousFilename).toBeNull();
    expect(parsed.files[1]?.previousFilename).toBeNull();
  });
});
