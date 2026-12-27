import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createOpenAiReviewer } from './ai/openai.js';
import { loadConfig } from './config.js';
import { createFixtureGithubClient } from './github/fixture-client.js';
import { createLogger } from './logger.js';
import { reviewPullRequest } from './review/service.js';

type FixtureArgs = {
  root: string;
  owner: string;
  repo: string;
  pullNumber: number;
  out: string | null;
};

function readArgs(argv: string[]): FixtureArgs {
  const fixtureIndex = argv.indexOf('--fixture');
  if (fixtureIndex === -1) {
    throw new Error('Usage: npm run analyze -- --fixture <root> <owner> <repo> <pull> [--out file.json]');
  }
  const root = argv[fixtureIndex + 1];
  const owner = argv[fixtureIndex + 2];
  const repo = argv[fixtureIndex + 3];
  const pull = argv[fixtureIndex + 4];
  if (!root || !owner || !repo || !pull) {
    throw new Error('Usage: npm run analyze -- --fixture <root> <owner> <repo> <pull> [--out file.json]');
  }
  const pullNumber = Number(pull);
  if (!Number.isInteger(pullNumber) || pullNumber <= 0) {
    throw new Error('Pull request number must be a positive integer');
  }
  const outIndex = argv.indexOf('--out');
  const out = outIndex === -1 ? null : (argv[outIndex + 1] ?? null);
  return { root, owner, repo, pullNumber, out };
}

async function main(): Promise<void> {
  const args = readArgs(process.argv.slice(2));
  const config = loadConfig({
    ...process.env,
    WEBHOOK_SECRET: process.env.WEBHOOK_SECRET || 'local-cli-unused',
    POST_PR_COMMENTS: 'false',
  });
  const report = await reviewPullRequest(
    { owner: args.owner, repo: args.repo, pullNumber: args.pullNumber },
    {
      config,
      github: createFixtureGithubClient(args.root),
      ai: createOpenAiReviewer({
        baseUrl: config.aiBaseUrl,
        apiKey: config.aiApiKey,
        model: config.aiModel,
        timeoutMs: config.aiTimeoutMs,
      }),
      logger: createLogger('error'),
    },
  );
  const json = JSON.stringify(report, null, 2);
  if (args.out) {
    await mkdir(path.dirname(args.out), { recursive: true });
    await writeFile(args.out, `${json}\n`, 'utf8');
  }
  process.stdout.write(`${json}\n`);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'analysis failed';
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
