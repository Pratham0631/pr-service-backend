import { describe, expect, it } from 'vitest';
import { maskEvidence, redactSecrets } from '../src/redact.js';

describe('redaction', () => {
  const token = 'ghp_abcdefghijklmnopqrstuvwxyz0123456789';

  it('removes high-confidence tokens and bearer headers from log text', () => {
    const output = redactSecrets(`Authorization failed for ${token} and Bearer ${token}`);
    expect(output).not.toContain(token);
    expect(output).toContain('[REDACTED]');
  });

  it('removes OpenAI-style API keys from logs', () => {
    const key = 'sk-proj-1234567890abcdefghij';
    const output = redactSecrets(`provider key=${key}`);
    expect(output).not.toContain(key);
    expect(output).toContain('[REDACTED]');
  });

  it('masks quoted and unquoted secret assignments while preserving placeholders', () => {
    const quoted = maskEvidence('const apiKey = "SUPERSECRETVALUE999";');
    expect(quoted).not.toContain('SUPERSECRETVALUE999');
    expect(quoted).toContain('apiKey');

    const bare = maskEvidence('password=supersecretbarevalue123');
    expect(bare).not.toContain('supersecretbarevalue123');
    expect(bare).toContain('[REDACTED]');

    const placeholder = maskEvidence('const apiKey = "your-api-key-here";');
    expect(placeholder).toContain('your-api-key-here');
  });
});
