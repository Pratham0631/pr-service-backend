import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { AiProviderError, type AiReviewer } from '../src/ai/types.js';
import { GithubApiError } from '../src/github/errors.js';
import type { GithubClient } from '../src/github/types.js';
import { reportSchema } from '../src/report/schema.js';
import { signGithubBody } from '../src/webhook/verify.js';
import { captureLogger, file, testConfig } from './helpers.js';

const SECRET = 'webhook-integration-secret';

const samplePayload = {
  action: 'opened',
  pull_request: { number: 42, head: { sha: 'abc123' } },
  repository: { name: 'demo-repo', full_name: 'example-org/demo-repo', owner: { login: 'example-org' } },
};

function stubGithub(overrides: Partial<GithubClient> = {}): GithubClient {
  return {
    getPullRequest: vi.fn(async () => ({
      number: 42,
      title: 'Add endpoint',
      headSha: 'abc123def456',
      baseRef: 'main',
      htmlUrl: 'https://github.com/example-org/demo-repo/pull/42',
    })),
    listPullRequestFiles: vi.fn(async () => ({
      files: [file('src/auth.ts', ['const token = "ghp_abcdefghijklmnopqrstuvwxyz0123456789";', 'eval(req.body.code);'])],
      skippedEntries: 0,
      truncated: false,
    })),
    ...overrides,
  };
}

const noopAi: AiReviewer = {
  async review() {
    return { findings: [] };
  },
};

function postSigned(app: ReturnType<typeof createApp>, rawBody: Buffer, headers: Record<string, string> = {}) {
  const sig = signGithubBody(rawBody, SECRET);
  return request(app)
    .post('/webhook')
    .set('Content-Type', 'application/json')
    .set('X-GitHub-Event', 'pull_request')
    .set('X-Hub-Signature-256', sig)
    .set(headers)
    .send(rawBody.toString('utf8'));
}

describe('HTTP service and webhook integration', () => {
  it('exposes /health and /rules', async () => {
    const app = createApp({ config: testConfig({ webhookSecret: SECRET }), github: stubGithub(), ai: noopAi, logger: captureLogger().logger });
    const health = await request(app).get('/health');
    expect(health.status).toBe(200);
    expect(health.body).toEqual({ status: 'ok' });

    const rules = await request(app).get('/rules');
    expect(rules.status).toBe(200);
    expect(Array.isArray(rules.body.rules)).toBe(true);
    expect(rules.body.rules.length).toBeGreaterThan(10);
  });

  it('rejects invalid signatures, oversized bodies, malformed JSON, and malformed events', async () => {
    const github = stubGithub();
    const app = createApp({
      config: testConfig({ webhookSecret: SECRET, maxBodyBytes: 128 }),
      github,
      ai: noopAi,
      logger: captureLogger().logger,
    });

    const badSig = await request(app)
      .post('/webhook')
      .set('Content-Type', 'application/json')
      .set('X-GitHub-Event', 'pull_request')
      .set('X-Hub-Signature-256', 'sha256=deadbeef')
      .send(Buffer.from('{}'));
    expect(badSig.status).toBe(401);

    const tooLarge = await postSigned(app, Buffer.from(JSON.stringify({ pad: 'a'.repeat(256) })));
    expect(tooLarge.status).toBe(413);

    const badJson = await postSigned(app, Buffer.from('{not-json'));
    expect(badJson.status).toBe(400);
    expect(badJson.body.error).toBe('malformed_json');

    const badEvent = await postSigned(app, Buffer.from(JSON.stringify({ action: 'opened' })));
    expect(badEvent.status).toBe(400);
    expect(badEvent.body.error).toBe('malformed_event');
    expect(github.getPullRequest).not.toHaveBeenCalled();
  });

  it('handles ping, unsupported events, unsupported actions, and duplicate deliveries', async () => {
    const github = stubGithub();
    const app = createApp({ config: testConfig({ webhookSecret: SECRET }), github, ai: noopAi, logger: captureLogger().logger });

    const ping = await postSigned(app, Buffer.from('{}'), { 'X-GitHub-Event': 'ping' });
    expect(ping.status).toBe(200);
    expect(ping.body.event).toBe('ping');

    const unsupportedEvent = await postSigned(app, Buffer.from('{}'), { 'X-GitHub-Event': 'issues' });
    expect(unsupportedEvent.status).toBe(200);
    expect(unsupportedEvent.body).toEqual({ ignored: true, reason: 'unsupported_event' });

    const closed = await postSigned(app, Buffer.from(JSON.stringify({ ...samplePayload, action: 'closed' })));
    expect(closed.status).toBe(200);
    expect(closed.body).toEqual({ ignored: true, reason: 'unsupported_action', action: 'closed' });

    const body = Buffer.from(JSON.stringify(samplePayload));
    const first = await postSigned(app, body, { 'X-GitHub-Delivery': 'deliv-1' });
    expect(first.status).toBe(200);
    expect(reportSchema.safeParse(first.body.report).success).toBe(true);

    const second = await postSigned(app, body, { 'X-GitHub-Delivery': 'deliv-1' });
    expect(second.status).toBe(200);
    expect(second.body).toEqual({ duplicate: true });
    expect(github.getPullRequest).toHaveBeenCalledTimes(1);
  });

  it('returns 502 on GitHub API failures without leaking credentials', async () => {
    const secretToken = 'ghp_abcdefghijklmnopqrstuvwxyz0123456789';
    const github = stubGithub({
      listPullRequestFiles: vi.fn(async () => {
        throw new GithubApiError(403, `Rate limit hit for ${secretToken}`, true);
      }),
    });
    const logs = captureLogger();
    const app = createApp({ config: testConfig({ webhookSecret: SECRET }), github, ai: noopAi, logger: logs.logger });

    const response = await postSigned(app, Buffer.from(JSON.stringify(samplePayload)));
    expect(response.status).toBe(502);
    expect(response.body).toEqual({ error: 'github_api_error', rateLimited: true });
    expect(JSON.stringify(response.body)).not.toContain(secretToken);
    expect(logs.lines.join('\n')).not.toContain(secretToken);
  });

  it('keeps static findings when AI fails or returns invalid output', async () => {
    const aiError: AiReviewer = {
      async review() {
        throw new AiProviderError('unavailable', 'no key');
      },
    };
    const app = createApp({
      config: testConfig({ webhookSecret: SECRET, aiEnabled: true }),
      github: stubGithub(),
      ai: aiError,
      logger: captureLogger().logger,
    });
    const res = await postSigned(app, Buffer.from(JSON.stringify(samplePayload)));
    expect(res.status).toBe(200);
    expect(res.body.report.ai.status).toBe('unavailable');
    expect(res.body.report.findings.length).toBeGreaterThan(0);
    expect(JSON.stringify(res.body.report)).not.toContain('ghp_abcdefghijklmnopqrstuvwxyz0123456789');
  });
});
