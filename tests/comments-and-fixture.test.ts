import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { COMMENT_MARKER, renderReviewComment, upsertReviewComment } from '../src/github/comments.js';
import { createFixtureGithubClient } from '../src/github/fixture-client.js';
import { buildReport } from '../src/report/build.js';
import { reviewPullRequest } from '../src/review/service.js';
import { captureLogger, file, testConfig } from './helpers.js';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

function makeFixtureRoot(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'pr-review-fixture-'));
  tempDirs.push(root);
  const pullsDir = path.join(root, 'acme', 'demo', 'pulls');
  mkdirSync(path.join(pullsDir, '12'), { recursive: true });
  writeFileSync(
    path.join(pullsDir, '12.json'),
    JSON.stringify({ number: 12, title: 'Fixture PR', head: { sha: 'deadbeef' }, base: { ref: 'main' } }),
  );
  writeFileSync(
    path.join(pullsDir, '12', 'files.json'),
    JSON.stringify([
      {
        filename: 'src/app.ts',
        status: 'added',
        additions: 1,
        deletions: 0,
        patch: file('src/app.ts', ['eval(input);']).patch,
      },
    ]),
  );
  return root;
}

describe('comments and fixture client', () => {
  it('creates and then updates a single marker comment', async () => {
    const client = createFixtureGithubClient(makeFixtureRoot());
    const report = buildReport({
      repository: 'acme/demo',
      pullRequest: 12,
      headSha: 'deadbeef',
      maxFindings: 20,
      filesAnalyzed: 1,
      filesSkipped: [],
      limitations: [],
      ai: { enabled: false, status: 'skipped', findingCount: 0, droppedCount: 0 },
      comments: { enabled: true, status: 'skipped' },
      findings: [
        {
          source: 'static',
          ruleId: 'security.eval',
          severity: 'high',
          category: 'security',
          title: 'Dynamic code execution',
          file: 'src/app.ts',
          line: 1,
          patchLine: 2,
          evidence: 'eval(input);',
          explanation: 'Unsafe eval.',
          suggestedFix: 'Remove eval.',
        },
      ],
    });

    const rendered = renderReviewComment(report);
    expect(rendered).toContain(COMMENT_MARKER);
    expect(rendered).toContain('security.eval');

    const created = await upsertReviewComment(client, 'acme', 'demo', 12, report);
    expect(created.status).toBe('created');
    const updated = await upsertReviewComment(client, 'acme', 'demo', 12, report);
    expect(updated.status).toBe('updated');
    const all = await client.listIssueComments?.('acme', 'demo', 12);
    expect(all).toHaveLength(1);
  });

  it('runs a full review against the fixture client including comment upsert and AI dedupe', async () => {
    const client = createFixtureGithubClient(makeFixtureRoot());
    const report = await reviewPullRequest(
      { owner: 'acme', repo: 'demo', pullNumber: 12 },
      {
        config: testConfig({ aiEnabled: true, postPrComments: true }),
        github: client,
        ai: {
          async review() {
            return {
              findings: [
                {
                  severity: 'high',
                  category: 'security',
                  title: 'Duplicate eval finding',
                  file: 'src/app.ts',
                  line: 1,
                  evidence: 'eval(input);',
                  explanation: 'Same line and category as static rule.',
                  suggestedFix: 'Remove eval.',
                },
                {
                  severity: 'low',
                  category: 'quality',
                  title: 'Distinct AI note',
                  file: 'src/app.ts',
                  line: 1,
                  evidence: 'eval(input);',
                  explanation: 'Different category is retained.',
                  suggestedFix: 'Refactor.',
                },
              ],
            };
          },
        },
        logger: captureLogger().logger,
      },
    );

    expect(report.comments.status).toBe('created');
    expect(report.ai).toEqual({ enabled: true, status: 'ok', findingCount: 1, droppedCount: 0 });
    expect(report.findings.some((item) => item.source === 'ai' && item.title === 'Distinct AI note')).toBe(true);
  });

  it('returns 404 GithubApiError for missing fixtures and rejects traversal segments', async () => {
    const client = createFixtureGithubClient(makeFixtureRoot());
    await expect(client.getPullRequest('acme', 'demo', 999)).rejects.toMatchObject({ statusCode: 404 });
    await expect(client.getPullRequest('..', 'demo', 12)).rejects.toMatchObject({ statusCode: 400 });
  });
});
