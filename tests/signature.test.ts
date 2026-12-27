import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { signGithubBody, verifyGithubSignature } from '../src/webhook/verify.js';

describe('webhook signatures', () => {
  const secret = 'test-secret';
  const body = Buffer.from('{"action":"opened"}');

  it('accepts a sha256 hmac of the raw body', () => {
    const header = signGithubBody(body, secret);
    const independent = `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
    expect(header).toBe(independent);
    expect(verifyGithubSignature(body, header, secret)).toBe(true);
    expect(verifyGithubSignature(body, header.toUpperCase(), secret)).toBe(true);
  });

  it('rejects missing, tampered, and wrong-length signatures', () => {
    const header = signGithubBody(body, secret);
    expect(verifyGithubSignature(body, undefined, secret)).toBe(false);
    expect(verifyGithubSignature(body, header, '')).toBe(false);
    expect(verifyGithubSignature(body, `${header}aa`, secret)).toBe(false);
    expect(verifyGithubSignature(Buffer.from('{"action":"closed"}'), header, secret)).toBe(false);
    const chars = header.split('');
    const index = header.length - 1;
    const current = chars[index];
    if (!current) throw new Error('empty signature');
    chars[index] = current === 'a' ? 'b' : 'a';
    expect(verifyGithubSignature(body, chars.join(''), secret)).toBe(false);
  });
});
