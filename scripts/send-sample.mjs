import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';

loadDotEnv();

const secret = process.env.WEBHOOK_SECRET ?? 'replace-with-a-long-random-string';
const port = process.env.PORT ?? '3000';
const body = readFileSync(new URL('../examples/webhook-payload.json', import.meta.url));
const signature = createHmac('sha256', secret).update(body).digest('hex');

const response = await fetch(`http://127.0.0.1:${port}/webhook`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'User-Agent': 'pr-review-sample',
    'X-GitHub-Event': 'pull_request',
    'X-GitHub-Delivery': `demo-${Date.now()}`,
    'X-Hub-Signature-256': `sha256=${signature}`,
  },
  body,
});

const text = await response.text();
process.stdout.write(`${response.status}\n${text}\n`);
if (!response.ok) {
  process.exitCode = 1;
}

function loadDotEnv() {
  try {
    const text = readFileSync('.env', 'utf8');
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) {
        continue;
      }
      const separator = trimmed.indexOf('=');
      if (separator === -1) {
        continue;
      }
      const key = trimmed.slice(0, separator).trim();
      const value = trimmed.slice(separator + 1).trim().replace(/^['"]|['"]$/g, '');
      if (key && process.env[key] === undefined) {
        process.env[key] = value;
      }
    }
  } catch {
    // The sample can still run with variables already exported.
  }
}
