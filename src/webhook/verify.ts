import { createHmac, timingSafeEqual } from 'node:crypto';

export function signGithubBody(rawBody: Buffer, secret: string): string {
  return `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`;
}

/**
 * Verify X-Hub-Signature-256 against the raw request bytes.
 * Fail closed when the header or secret is missing. Length mismatches return
 * false before timingSafeEqual, which throws if the buffers differ in length.
 */
export function verifyGithubSignature(rawBody: Buffer, header: string | undefined, secret: string): boolean {
  if (!header || !secret) return false;
  const expected = signGithubBody(rawBody, secret);
  const actualBuffer = Buffer.from(header.trim().toLowerCase());
  const expectedBuffer = Buffer.from(expected.toLowerCase());
  if (actualBuffer.length !== expectedBuffer.length) return false;
  return timingSafeEqual(actualBuffer, expectedBuffer);
}
