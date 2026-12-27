import { describe, expect, it, vi } from 'vitest';
import { createOpenAiReviewer, renderAiPrompt } from '../src/ai/openai.js';
import { AiProviderError, buildAiInput } from '../src/ai/types.js';
import { sanitizeAiFindings } from '../src/ai/validate.js';
import { prepareFiles } from '../src/analysis/prepare.js';
import { file } from './helpers.js';

const analyzed = prepareFiles(
  [
    file('src/api/users.ts', ['db.query("SELECT * FROM users WHERE id = " + req.params.id);']),
    {
      filename: 'src/api/deleted.ts',
      status: 'modified',
      additions: 1,
      deletions: 1,
      patch: '@@ -1,2 +1,2 @@\n-const removedSecretLine = "old";\n+const safeValue = "new";\n',
      previousFilename: null,
    },
  ],
  { maxFiles: 5, maxPatchChars: 2000 },
).files;

describe('AI finding validation', () => {
  it('keeps a finding only when its evidence is in an added line of that file', () => {
    const evidence = 'db.query("SELECT * FROM users WHERE id = " + req.params.id);';
    const result = sanitizeAiFindings(
      {
        findings: [
          {
            severity: 'high',
            category: 'security',
            title: 'SQL built from the request',
            file: 'src/api/users.ts',
            line: 99,
            evidence,
            explanation: 'The id is concatenated into SQL.',
            suggestedFix: 'Bind the id as a parameter.',
          },
          {
            severity: 'high',
            category: 'security',
            title: 'Invented issue',
            file: 'src/api/users.ts',
            line: 1,
            evidence: 'DROP TABLE users',
            explanation: 'This code is not in the diff.',
            suggestedFix: 'Ignore.',
          },
          {
            severity: 'high',
            category: 'security',
            title: 'Wrong file',
            file: 'src/other.ts',
            line: 1,
            evidence,
            explanation: 'The file was not changed.',
            suggestedFix: 'Ignore.',
          },
          {
            severity: 'medium',
            category: 'security',
            title: 'Deleted line quoted',
            file: 'src/api/deleted.ts',
            line: 1,
            evidence: 'const removedSecretLine = "old";',
            explanation: 'Only existed before the change.',
            suggestedFix: 'Ignore.',
          },
        ],
      },
      analyzed,
    );

    expect(result.invalid).toBe(false);
    expect(result.dropped).toBe(3);
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]).toMatchObject({
      source: 'ai',
      ruleId: 'ai.review',
      line: 1,
      patchLine: 2,
      file: 'src/api/users.ts',
    });
  });

  it('accepts fenced JSON strings and flags malformed payloads as invalid', () => {
    const fenced = sanitizeAiFindings('```json\n{"findings":[]}\n```', analyzed);
    expect(fenced).toEqual({ invalid: false, findings: [], dropped: 0 });
    expect(sanitizeAiFindings('not json', analyzed).invalid).toBe(true);
    expect(sanitizeAiFindings({ comment: 'looks fine' }, analyzed).invalid).toBe(true);
  });

  it('bounds the AI input and rendered prompt', () => {
    const input = buildAiInput('example-org/demo-repo', 1, analyzed);
    expect(input.files).toHaveLength(2);
    const prompt = renderAiPrompt(input, 60);
    expect(prompt.length).toBeLessThanOrEqual(60);
    expect(prompt).not.toContain('ghp_');
  });

  it('caps accepted AI findings at 20 per review', () => {
    const line = 'db.query("SELECT * FROM users WHERE id = " + req.params.id);';
    const many = Array.from({ length: 25 }, (_, i) => ({
      severity: 'medium',
      category: 'security',
      title: `Issue ${i}`,
      file: 'src/api/users.ts',
      line: 1,
      evidence: line,
      explanation: 'Example.',
      suggestedFix: 'Fix it.',
    }));
    const result = sanitizeAiFindings({ findings: many }, analyzed);
    expect(result.findings).toHaveLength(20);
    expect(result.dropped).toBe(5);
  });
});

describe('AI provider adapter', () => {
  it('parses structured JSON content and never leaks the API key in errors', async () => {
    const token = 'sk-test-provider-key-should-not-leak-12345';
    const fetchImpl = vi.fn(async (_input: URL | RequestInfo, _init?: RequestInit) => {
      return new Response(JSON.stringify({ choices: [{ message: { content: '{"findings":[]}' } }] }), { status: 200 });
    });
    const reviewer = createOpenAiReviewer({
      baseUrl: 'https://example.test/v1',
      apiKey: token,
      model: 'test-model',
      timeoutMs: 1000,
      fetchImpl,
    });
    const input = buildAiInput('example-org/demo-repo', 1, analyzed);
    await expect(reviewer.review(input)).resolves.toEqual({ findings: [] });
    const init = fetchImpl.mock.calls[0]?.[1];
    expect(JSON.stringify(init)).toContain(`Bearer ${token}`);

    const failing = createOpenAiReviewer({
      baseUrl: 'https://example.test/v1',
      apiKey: token,
      model: 'test-model',
      timeoutMs: 1000,
      fetchImpl: async () => new Response(JSON.stringify({ error: { message: `bad key ${token}` } }), { status: 500 }),
    });
    try {
      await failing.review(input);
      expect.fail('expected error');
    } catch (error) {
      expect(error).toBeInstanceOf(AiProviderError);
      expect((error as AiProviderError).kind).toBe('error');
      expect((error as Error).message).not.toContain(token);
    }

    const nonJsonContent = createOpenAiReviewer({
      baseUrl: 'https://example.test/v1',
      apiKey: token,
      model: 'test-model',
      timeoutMs: 1000,
      fetchImpl: async () =>
        new Response(JSON.stringify({ choices: [{ message: { content: `oops ${token}` } }] }), { status: 200 }),
    });
    try {
      await nonJsonContent.review(input);
      expect.fail('expected invalid error');
    } catch (error) {
      expect(error).toBeInstanceOf(AiProviderError);
      expect((error as AiProviderError).kind).toBe('invalid');
      expect((error as Error).message).not.toContain(token);
    }
  });

  it('retries once without response_format after HTTP 400', async () => {
    const bodies: unknown[] = [];
    const fetchImpl = vi.fn(async (_url: URL | RequestInfo, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      const status = bodies.length === 1 ? 400 : 200;
      return new Response(JSON.stringify({ choices: [{ message: { content: '{"findings":[]}' } }] }), { status });
    });
    const reviewer = createOpenAiReviewer({
      baseUrl: 'https://example.test/v1',
      apiKey: 'test-key',
      model: 'test-model',
      timeoutMs: 1000,
      fetchImpl,
    });
    await reviewer.review(buildAiInput('example-org/demo-repo', 1, analyzed));
    expect(bodies).toHaveLength(2);
    expect(JSON.stringify(bodies[1])).not.toContain('response_format');
  });

  it('reports unavailable when no API key is configured and handles timeouts', async () => {
    const input = buildAiInput('example-org/demo-repo', 1, analyzed);
    const unavailable = createOpenAiReviewer({
      baseUrl: 'https://example.test/v1',
      apiKey: '',
      model: 'test-model',
      timeoutMs: 1000,
      fetchImpl: async () => new Response('{}', { status: 200 }),
    });
    await expect(unavailable.review(input)).rejects.toMatchObject({ kind: 'unavailable' });

    const timedOut = createOpenAiReviewer({
      baseUrl: 'https://example.test/v1',
      apiKey: 'test-key',
      model: 'test-model',
      timeoutMs: 1000,
      fetchImpl: async () => {
        const error = new Error('timed out');
        error.name = 'TimeoutError';
        throw error;
      },
    });
    await expect(timedOut.review(input)).rejects.toMatchObject({ kind: 'error', message: 'AI provider request timed out' });
  });
});
