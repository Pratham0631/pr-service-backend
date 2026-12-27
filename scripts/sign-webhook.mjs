import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';

const file = process.argv[2] ?? 'examples/webhook-payload.json';
const secret = process.env.WEBHOOK_SECRET;
if (!secret) {
  process.stderr.write('Set WEBHOOK_SECRET to the same value the server uses.\n');
  process.exit(1);
}

const digest = createHmac('sha256', secret).update(readFileSync(file)).digest('hex');
process.stdout.write(`sha256=${digest}\n`);
